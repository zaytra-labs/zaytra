import { consoleLogger } from "@zaytra/service-runtime";
import {
  runtimeServerExtensions,
  installServerExtensions,
  type ServerExtensions,
} from "@zaytra/service-runtime";
type ServerPluginOptions = ServerExtensions<
  import("fastify").FastifyInstance,
  import("@apollo/server").ApolloServerPlugin<ServiceContext>
>;
import { ApolloServer } from "@apollo/server";
import { ApolloServerPluginInlineTraceDisabled } from "@apollo/server/plugin/disabled";
import { createHttpCallbackSubscriptionPlugin } from "@zaytra/graphql-subscription-transport";
import { buildSubgraphSchema } from "@apollo/subgraph";
import fastifyApollo, { fastifyApolloDrainPlugin } from "@as-integrations/fastify";
import fastify from "fastify";
import { loadSubgraphTypeDefs } from "@zaytra/graphql-admin-foundation";
import { join } from "path";
import { getServiceConfig, isDevelopment } from "@zaytra/service-config";
import { getServiceAssetsDir } from "@zaytra/service-config/platform";
import { REQUEST_TIMESTAMP_HEADER, resolveRequestTimestamp } from "@zaytra/request-context";
import { setContext, ServiceContext } from "../../context/index.js";
import { Loader } from "../../loaders/Loader.js";

const { global } = getServiceConfig("project");
import { Kernel } from "../../kernel/Kernel.js";
import { buildAdminContextMiddleware, ForbiddenError } from "./contextMiddleware.js";
import { resolvers } from "./resolvers/index.js";

export interface ServerConfig {
  port: number;
}

/**
 * Create and start GraphQL-only server
 * Uses admin context middleware that sets async local storage context
 * Kernel is obtained from singleton (must be initialized first)
 */
export async function startServer(
  serverConfig: ServerConfig,
  extensions: ServerPluginOptions = runtimeServerExtensions({
    service: "project",
    surface: "admin",
  }),
) {
  let kernel: Kernel | null = null;

  if (Kernel.isInitialized()) {
    kernel = Kernel.getInstance();
  } else {
    consoleLogger.warn({}, "[PROJECT] Kernel not initialized");
  }

  const app = fastify({
    disableRequestLogging: true,
    logger: isDevelopment(global)
      ? {
          level: global.log_level ?? "info",
          transport: {
            target: "pino-pretty",
            options: {
              colorize: true,
              translateTime: "SYS:HH:MM:ss.l",
              ignore: "pid,hostname,reqId,responseTime",
              messageFormat: "[PROJECT] {msg}",
              levelFirst: true,
            },
          },
        }
      : { level: global.log_level ?? "info" },
    ...(extensions?.logger ? { logger: extensions.logger } : {}),
  });
  await installServerExtensions(app, extensions.fastify);

  const schemaDirectory = join(getServiceAssetsDir("project"), "schema");
  const modules = loadSubgraphTypeDefs(schemaDirectory).map((typeDefs) => ({
    typeDefs,
    resolvers,
  }));

  // Create Apollo Server
  const apollo = new ApolloServer<ServiceContext>({
    introspection: true,
    schema: buildSubgraphSchema(modules),
    plugins: [
      ...(extensions.graphql ?? []),
      fastifyApolloDrainPlugin(app),
      createHttpCallbackSubscriptionPlugin(),
      ApolloServerPluginInlineTraceDisabled(),
    ],
    formatError: (formattedError, error) => {
      // Handle ForbiddenError from context middleware
      const originalError = error instanceof Error ? error : (error as any)?.originalError;
      if (originalError instanceof ForbiddenError) {
        return {
          ...formattedError,
          message: originalError.message,
          extensions: {
            ...formattedError.extensions,
            code: "FORBIDDEN",
          },
        };
      }
      return formattedError;
    },
  });

  await apollo.start();

  // GraphQL endpoint with scoped middleware
  await app.register(async (instance) => {
    // Admin context middleware with error handling
    // Scoped to this plugin only (not applied to health checks)
    instance.addHook("preHandler", buildAdminContextMiddleware());

    await instance.register(fastifyApollo(apollo), {
      path: "/graphql",
      context: async (request, _reply): Promise<ServiceContext> => {
        // For introspection, return minimal context
        const isIntrospection = request.headers["x-interpolation"] === "true";
        if (isIntrospection) {
          return new ServiceContext({
            requestId: request.id as string,
            requestTimestamp: resolveRequestTimestamp(request.headers[REQUEST_TIMESTAMP_HEADER]),
            kernel: kernel as Kernel,
            loaders: null as any,
          });
        }

        // Create fresh loaders per request for proper batching within request scope
        const loaders = new Loader(kernel!.repository, request.adminContext);

        const ctx = new ServiceContext({
          requestId: request.id as string,
          requestTimestamp: resolveRequestTimestamp(request.headers[REQUEST_TIMESTAMP_HEADER]),
          kernel: kernel!,
          projectName: request.projectName,
          user: request.user,
          adminContext: request.adminContext,
          loaders,
        });

        // Set context in AsyncLocalStorage for all resolvers
        setContext(ctx);

        return ctx;
      },
    });
  });

  // Health check endpoints
  app.get("/", async (_request, reply) => {
    return reply.send({
      status: "ok",
      service: "project",
      environment: global.environment,
    });
  });

  app.get("/healthz", async (_request, reply) => {
    return reply.send({
      status: "ok",
      service: "project",
    });
  });

  // Start server
  await app.listen({
    port: serverConfig.port,
    host: "0.0.0.0",
  });

  return app;
}
