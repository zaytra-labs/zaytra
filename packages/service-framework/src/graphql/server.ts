import { ApolloServer, type ApolloServerPlugin } from "@apollo/server";
import { ApolloServerPluginInlineTraceDisabled } from "@apollo/server/plugin/disabled";
import { buildSubgraphSchema } from "@apollo/subgraph";
import { fastifyApolloHandler, fastifyApolloDrainPlugin } from "@as-integrations/fastify";
import { loadSubgraphTypeDefs } from "@zaytra/graphql-admin-foundation";
import { createHttpCallbackSubscriptionPlugin } from "@zaytra/graphql-subscription-transport";
import {
  REQUEST_TIMESTAMP_HEADER,
  buildAdminContextMiddleware,
  resolveRequestTimestamp,
  type AdminContextClaims,
  type AdminContextVerifier,
  type ContextProject,
} from "@zaytra/request-context";
import { isDevelopment } from "@zaytra/service-config";
import {
  installServerExtensions,
  runtimeServerExtensions,
  type ServerExtensions,
} from "@zaytra/service-runtime";
import fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import type { ServiceContext } from "../context.js";
import type { ServiceRuntime, ServiceServer } from "../runtime.js";
import type { AdminGraphqlOptions, AdminGraphqlResolvers } from "./options.js";
import { bindGraphqlContext, createServiceResolverRegistry } from "./resolver.js";

declare module "fastify" {
  interface FastifyRequest {
    project?: ContextProject;
    adminContext?: AdminContextClaims;
  }
}

export interface AdminGraphqlServerOptions {
  readonly app?: FastifyInstance;
  readonly port: number;
  readonly schemaDirectory: string;
  readonly global: { environment: string; log_level?: string };
  readonly options?: AdminGraphqlOptions;
  readonly resolvers: AdminGraphqlResolvers;
  readonly extensions?: ServerExtensions<FastifyInstance, ApolloServerPlugin<ServiceContext>>;
  /** Tests only: a custom admin context verifier. */
  readonly verifier?: AdminContextVerifier;
  readonly host?: string;
}

/**
 * The service's Admin GraphQL: Fastify and an Apollo subgraph, the gateway admin context, the service context in
 * ALS, `GET /` and `GET /healthz`. The service sets only the differences from the defaults.
 */
export async function startAdminGraphqlServer(
  runtime: ServiceRuntime,
  server: AdminGraphqlServerOptions,
): Promise<ServiceServer & { readonly app: FastifyInstance }> {
  const options = server.options ?? {};
  const extensions =
    server.extensions ??
    runtimeServerExtensions<FastifyInstance, ApolloServerPlugin<ServiceContext>>({
      service: runtime.name,
      surface: "admin",
    });
  const prefix = options.logPrefix ?? `[${capitalize(runtime.name)}]`;
  const app: FastifyInstance =
    server.app ??
    fastify({
      disableRequestLogging: true,
      logger: isDevelopment(server.global as never)
        ? {
            level: server.global.log_level ?? "info",
            transport: {
              target: "pino-pretty",
              options: { colorize: true, messageFormat: `${prefix} {msg}` },
            },
          }
        : { level: server.global.log_level ?? "info" },
      ...(extensions.logger ? { logger: extensions.logger } : {}),
    });
  if (!server.app) {
    await installServerExtensions(app, extensions.fastify);
  }

  const modules = loadSubgraphTypeDefs(server.schemaDirectory).map((typeDefs) => ({
    typeDefs,
    resolvers: server.resolvers.resolvers,
  }));
  const apollo = new ApolloServer<ServiceContext>({
    introspection:
      options.introspection === "development"
        ? isDevelopment(server.global as never)
        : (options.introspection ?? true),
    // @ts-expect-error Apollo resolver typing does not model Type Resolver classes.
    schema: buildSubgraphSchema(modules),
    plugins: [
      ...(extensions.graphql ?? []),
      fastifyApolloDrainPlugin(app),
      createHttpCallbackSubscriptionPlugin(),
      ApolloServerPluginInlineTraceDisabled(),
    ],
    ...(options.formatError ? { formatError: options.formatError } : {}),
  });
  await apollo.start();

  const registry = server.resolvers.registry
    ? createServiceResolverRegistry(server.resolvers.registry)
    : undefined;
  const middleware = buildAdminContextMiddleware(undefined, {
    serviceName: options.serviceName ?? runtime.name.toUpperCase(),
    requireProject: options.requireProject ?? true,
    requireAuth: options.requireAuth ?? true,
    ...(server.verifier ? { verifier: server.verifier } : {}),
  });

  await app.register(async (instance) => {
    instance.addHook("preHandler", middleware);
    instance.route<{ Reply: string }>({
      method: ["GET", "POST", "OPTIONS"],
      url: "/graphql",
      handler: async (request, reply) => {
        const context = await requestContext(runtime, request, options);
        bindGraphqlContext(context, runtime, registry);
        const handler = fastifyApolloHandler(apollo, { context: async () => context });
        return runtime.contexts.run(context, async () => handler.call(instance, request, reply));
      },
    });
  });

  if (!server.app) {
    app.get("/", async () => ({
      status: "ok",
      service: runtime.name,
      environment: server.global.environment,
    }));
    app.get("/healthz", async (_request, reply) => {
      try {
        if (options.health && !(await options.health(runtime))) {
          return reply.status(503).send({ status: "unavailable", service: runtime.name });
        }
        return { status: "ok", service: runtime.name };
      } catch {
        return reply.status(503).send({ status: "unavailable", service: runtime.name });
      }
    });
  }

  try {
    await app.listen({ port: server.port, host: server.host ?? "0.0.0.0" });
  } catch (error) {
    await apollo.stop();
    await app.close();
    throw error;
  }
  return {
    app,
    close: async () => {
      await apollo.stop();
      await app.close();
    },
  };
}

async function requestContext(
  runtime: ServiceRuntime,
  request: FastifyRequest,
  options: AdminGraphqlOptions,
): Promise<ServiceContext> {
  const claims = request.adminContext;
  const project = request.project ?? undefined;
  const requestId =
    (options.requestId === "x-idempotency-key"
      ? readHeader(request.headers["x-idempotency-key"])
      : undefined) ?? String(request.id);
  const base = runtime.createContext("graphql", {
    requestId,
    requestTimestamp: resolveRequestTimestamp(request.headers[REQUEST_TIMESTAMP_HEADER]),
    scope: {
      organizationId: claims?.organizationId ?? project?.organizationId ?? undefined,
      projectId: project?.id,
    },
    ...(claims ? { user: claims.user, adminContext: claims } : {}),
    ...(project ? { project } : {}),
  });
  const hook = runtime.definition.options.context?.graphql;
  if (hook) {
    Object.assign(base, await hook(base, request));
  }
  return base;
}

function readHeader(value: string | string[] | undefined): string | undefined {
  const first = Array.isArray(value) ? value[0] : value;
  return first?.trim() || undefined;
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
