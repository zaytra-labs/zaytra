import { z } from "zod";
import { ApolloServer, type ApolloServerPlugin } from "@apollo/server";
import { ApolloServerPluginInlineTraceDisabled } from "@apollo/server/plugin/disabled";
import { buildSubgraphSchema } from "@apollo/subgraph";
import { fastifyApolloHandler, fastifyApolloDrainPlugin } from "@as-integrations/fastify";
import {
  assertRootResolvers,
  loadSubgraphTypeDefs,
  withTemporalScalars,
} from "@zaytra/graphql-admin-foundation";
import { ResolverError } from "@zaytra/graphql-resolver";
import {
  OPERATOR_CONTEXT_HEADER,
  requireOperatorContext,
  type OperatorContext,
  REQUEST_TIMESTAMP_HEADER,
  buildAdminContextMiddleware,
  resolveRequestTimestamp,
  type AdminContextClaims,
  type AdminContextVerifier,
  type ContextProject,
} from "@zaytra/request-context";
import { isDevelopment } from "@zaytra/service-config";
import {
  AuthorizationError,
  installServerExtensions,
  reviveWorkflowAuthorizationError,
  runtimeServerExtensions,
  type ServerExtensions,
} from "@zaytra/service-runtime";
import { graphql, getOperationAST, parse, type GraphQLFormattedError } from "graphql";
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

  const documents = loadSubgraphTypeDefs(server.schemaDirectory);
  assertRootResolvers(documents, server.resolvers.resolvers);
  const sharedResolvers = withTemporalScalars(documents, server.resolvers.resolvers);
  const modules = documents.map((typeDefs) => ({
    typeDefs,
    resolvers: sharedResolvers,
  }));
  const apollo = new ApolloServer<ServiceContext>({
    introspection:
      options.introspection === "development"
        ? isDevelopment(server.global as never)
        : (options.introspection ?? true),
    schema: buildSubgraphSchema(modules),
    plugins: [
      ...(extensions.graphql ?? []),
      fastifyApolloDrainPlugin(app),
      ApolloServerPluginInlineTraceDisabled(),
    ],
    formatError: (formattedError, error) => {
      const formatted = formatAuthorizationError(formattedError, error);
      return options.formatError ? options.formatError(formatted, error) : formatted;
    },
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

/**
 * A policy denial uses `FORBIDDEN` and missing authentication uses `UNAUTHENTICATED` instead of
 * an internal server error. The error can arrive revived from a workflow start, so it is matched by
 * name and shape as well as by class; an unrelated error that only shares the name is left alone.
 */
export function formatAuthorizationError(
  formattedError: GraphQLFormattedError,
  error: unknown,
): GraphQLFormattedError {
  let original =
    error && typeof error === "object" && "originalError" in error
      ? (error as { originalError?: unknown }).originalError
      : error;
  while (original instanceof ResolverError) {
    original = original.originalError;
  }
  const denial = reviveWorkflowAuthorizationError(original);
  if (!(denial instanceof AuthorizationError)) {
    return formattedError;
  }
  const code = denial.errors.some((issue) => issue.code === "UNAUTHENTICATED")
    ? "UNAUTHENTICATED"
    : "FORBIDDEN";
  const { stacktrace: _stacktrace, ...extensions } = formattedError.extensions ?? {};
  return {
    ...formattedError,
    message: denial.message,
    extensions: { ...extensions, code },
  };
}

/** A separate listener with no tenant middleware, project inference or Admin resolver registry. */
export async function startOpsGraphqlServer(
  runtime: ServiceRuntime,
  port: number,
  schemaDirectory: string,
) {
  const app = fastify({ logger: false, bodyLimit: 16384 });
  const docs = loadSubgraphTypeDefs(schemaDirectory);
  const resolvers = runtime.definition.graphql!.ops!.resolvers;
  assertRootResolvers(docs, resolvers);
  const schema = buildSubgraphSchema(
    docs.map((typeDefs) => ({ typeDefs, resolvers: resolvers as never })),
  );
  const grants = runtime.definition.options.graphql?.ops?.capabilities ?? {};
  for (const name of Object.keys(grants)) {
    if (!/^(Query|Mutation)\.[A-Za-z]\w*$/.test(name)) {
      throw new Error("Invalid Ops capability root " + name);
    }
  }
  const request = z.strictObject({
    operationName: z.string().min(1).max(128),
    query: z.string().min(1).max(8192),
    variables: z.record(z.string(), z.unknown()).optional(),
  });
  for (const root of [schema.getQueryType(), schema.getMutationType()]) {
    if (!root) {
      continue;
    }
    for (const field of Object.values(root.getFields())) {
      if (field.name.startsWith("_")) {
        continue;
      }
      const name = root.name + "." + field.name;
      if (!Object.hasOwn(grants, name) || !grants[name]?.trim()) {
        throw new Error("Missing Ops capability for " + name);
      }
    }
  }
  app.post("/internal/ops/graphql", async (req, reply) => {
    reply.header("cache-control", "no-store");
    const body = request.safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send();
    }
    const { query, variables, operationName } = body.data;
    let operation;
    try {
      const document = parse(query, { maxTokens: 1500 });
      if (document.definitions.length !== 1) {
        return reply.code(400).send();
      }
      operation = getOperationAST(document, operationName);
    } catch {
      return reply.code(400).send();
    }
    let claims;
    try {
      claims = await requireOperatorContext(
        req.headers[OPERATOR_CONTEXT_HEADER],
        runtime.name,
        req.body,
        (proof) => runtime.broker.call<OperatorContext | null>("iam.resolveOperatorContext", proof),
      );
    } catch (error) {
      return reply
        .code(error instanceof Error && error.message === "OPERATOR_ACCESS_DENIED" ? 403 : 503)
        .send();
    }
    const field = operation?.selectionSet.selections[0];
    if (
      !operation ||
      operation.selectionSet.selections.length !== 1 ||
      field?.kind !== "Field" ||
      !["query", "mutation"].includes(operation.operation)
    ) {
      return reply.code(400).send();
    }
    const name = (operation.operation === "query" ? "Query." : "Mutation.") + field.name.value;
    if (!Object.hasOwn(grants, name) || !claims.capabilities.includes(grants[name]!)) {
      return reply.code(403).send();
    }
    const ctx = runtime.createContext("graphql", {
      operatorContext: claims,
      scope: { instanceId: claims.instanceId },
    });
    bindGraphqlContext(ctx, runtime, undefined);
    const result = await runtime.contexts.run(ctx, () =>
      graphql({
        schema,
        source: query,
        variableValues: variables,
        operationName,
        contextValue: ctx,
      }),
    );
    return result.errors ? { errors: [{ message: "Operation rejected" }] } : result;
  });
  await app.listen({ port, host: "0.0.0.0" });
  return { app, close: () => app.close() };
}
