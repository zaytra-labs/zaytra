import { join } from "node:path";
import fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import type { ApolloServerPlugin } from "@apollo/server";
import { getServiceAssetsDir } from "@zaytra/service-config/platform";
import {
  installServerExtensions,
  runtimeServerExtensions,
  type ServerExtensions,
} from "@zaytra/service-runtime";
import { roleMatches, type RoleFilter, type ServiceDefinition } from "./definition.js";
import { startOpsGraphqlServer, startAdminGraphqlServer } from "./graphql/server.js";
import type { ServiceContext } from "./context.js";
import type { ServerStarter, ServiceRuntime, ServiceServer } from "./runtime.js";

export interface ServiceHttpOptions {
  readonly port: string | { readonly config: string };
  readonly roles: RoleFilter;
  readonly optional?: boolean;
  readonly host?: string;
  readonly trustProxy?: FastifyServerOptions["trustProxy"];
  readonly logger?: FastifyServerOptions["logger"];
  readonly surface?: "admin" | "internal" | "public";
  readonly health?: false | ((runtime: ServiceRuntime) => unknown | Promise<unknown>);
  readonly readiness?: false | ((runtime: ServiceRuntime) => boolean | Promise<boolean>);
  /** Plugins are registered sequentially, before the listener opens. */
  readonly plugins?: readonly ((app: FastifyInstance, runtime: ServiceRuntime) => Promise<void>)[];
  /** A custom server receives the settings and is responsible for its own routes and observability. */
  readonly server?: (input: {
    runtime: ServiceRuntime;
    port: number;
    host: string;
    extensions: ServerExtensions<FastifyInstance, ApolloServerPlugin<ServiceContext>>;
  }) => Promise<ServiceServer>;
}

export function resolveHttpPort(
  config: Record<string, any>,
  options: ServiceHttpOptions,
): number | undefined {
  const path = typeof options.port === "string" ? `ports.${options.port}` : options.port.config;
  const value = path
    .split(".")
    .reduce<unknown>(
      (current, key) =>
        current && typeof current === "object"
          ? (current as Record<string, unknown>)[key]
          : undefined,
      config,
    );
  if (value === undefined || value === null) {
    return options.optional ? undefined : 0;
  }
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 65535) {
    throw new Error(`Invalid HTTP port at ${path}`);
  }
  return value;
}

/** Ports of enabled listeners for early bootstrap conflict checking. Port 0 is chosen by the OS. */
export function serviceListenerPorts(
  definition: ServiceDefinition,
  config: Record<string, any>,
  roles: readonly string[],
): { name: string; port: number }[] {
  const ports: { name: string; port: number }[] = [];
  for (const [name, options] of Object.entries(definition.options.http ?? {})) {
    if (!roleMatches(options.roles, roles)) {
      continue;
    }
    const port = resolveHttpPort(config, options);
    if (port) {
      ports.push({ name, port });
    }
  }
  if (
    definition.graphql?.admin &&
    !definition.options.graphql?.admin?.mount &&
    roles.includes("api")
  ) {
    const port = resolveHttpPort(config, { port: "admin_graphql", roles: ["api"] });
    if (port) {
      ports.push({ name: "admin_graphql", port });
    }
  }
  if (definition.graphql?.ops && roles.includes("api")) {
    const port = resolveHttpPort(config, { port: "ops_graphql", roles: ["api"] });
    if (!port) {
      throw new Error("Missing ops_graphql port");
    }
    ports.push({ name: "ops_graphql", port });
  }
  return ports;
}

/** One starter per listener; admin GraphQL may use the same Fastify as HTTP. */
export function serviceServerStarters(
  definition: ServiceDefinition,
  input: {
    global: { environment: string; log_level?: string };
    schemaDirectory?: string;
    /** The original service section: a user Zod schema may strip infrastructure fields. */
    config?: Record<string, unknown>;
  },
): ServerStarter[] {
  const http = definition.options.http ?? {};
  const admin = definition.graphql?.admin;
  const adminOptions = definition.options.graphql?.admin;
  const mount = adminOptions?.mount;
  if (mount && (!http[mount] || http[mount].server)) {
    throw new Error(`Admin GraphQL mount "${mount}" requires a platform Fastify listener`);
  }
  const adminServer = (
    runtime: ServiceRuntime,
    port: number,
    app?: FastifyInstance,
    host?: string,
  ) =>
    startAdminGraphqlServer(runtime, {
      port,
      host,
      app,
      schemaDirectory: input.schemaDirectory ?? join(getServiceAssetsDir(runtime.name), "schema"),
      global: input.global,
      options: adminOptions,
      resolvers: admin!,
    });
  const starters: ServerStarter[] = Object.entries(http).map(
    ([name, options]) =>
      async (runtime) => {
        if (!roleMatches(options.roles, runtime.roles)) {
          return undefined;
        }
        const port = resolveHttpPort(input.config ?? runtime.config, options);
        if (port === undefined) {
          return undefined;
        }
        const extensions = runtimeServerExtensions<
          FastifyInstance,
          ApolloServerPlugin<ServiceContext>
        >({
          service: runtime.name,
          surface: options.surface ?? "internal",
        });
        const host = options.host ?? "0.0.0.0";
        if (options.server) {
          return options.server({ runtime, port, host, extensions });
        }
        const app = fastify({
          disableRequestLogging: true,
          logger: options.logger ?? extensions.logger ?? true,
          ...(options.trustProxy !== undefined ? { trustProxy: options.trustProxy } : {}),
        });
        try {
          await installServerExtensions(app, extensions.fastify);
          for (const plugin of options.plugins ?? []) {
            await plugin(app, runtime);
          }
          if (options.health !== false) {
            app.get("/healthz", async (_request, reply) => {
              try {
                if (
                  typeof options.health === "function" &&
                  (await options.health(runtime)) === false
                ) {
                  return reply.code(503).send({ status: "unavailable", service: runtime.name });
                }
                return { status: "ok", service: runtime.name };
              } catch {
                return reply.code(503).send({ status: "unavailable", service: runtime.name });
              }
            });
          }
          if (options.readiness) {
            app.get("/readyz", async (_request, reply) => {
              const ready =
                typeof options.readiness === "function" && (await options.readiness(runtime));
              return reply.code(ready ? 200 : 503).send({ ready });
            });
          }
          if (admin && mount === name && runtime.roles.includes("api")) {
            return await adminServer(runtime, port, app, host);
          }
          await app.listen({ port, host });
          return { close: () => app.close() };
        } catch (error) {
          await app.close();
          throw error;
        }
      },
  );
  if (admin && !mount) {
    starters.push(async (runtime) => {
      if (!runtime.roles.includes("api")) {
        return undefined;
      }
      const port = resolveHttpPort(input.config ?? runtime.config, {
        port: "admin_graphql",
        roles: ["api"],
      });
      return adminServer(runtime, port ?? 0);
    });
  }
  if (definition.graphql?.ops) {
    starters.push(async (runtime) => {
      if (!runtime.roles.includes("api")) {
        return undefined;
      }
      const port = resolveHttpPort(input.config ?? runtime.config, {
        port: "ops_graphql",
        roles: ["api"],
      });
      if (!port) {
        throw new Error("Missing ops_graphql port");
      }
      return startOpsGraphqlServer(
        runtime,
        port,
        join(getServiceAssetsDir(runtime.name), "schema-ops"),
      );
    });
  }
  return starters;
}
