import { fileCeiling } from "../../repositories/StorageCapacity.js";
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
import { buildSubgraphSchema } from "@apollo/subgraph";
import fastifyApollo, { fastifyApolloDrainPlugin } from "@as-integrations/fastify";
import fastify from "fastify";
import {
  assertRootResolvers,
  loadSubgraphTypeDefs,
  withTemporalScalars,
} from "@zaytra/graphql-admin-foundation";
import { join } from "path";
import { REQUEST_TIMESTAMP_HEADER, resolveRequestTimestamp } from "@zaytra/request-context";
import { getServiceConfig, isDevelopment } from "@zaytra/service-config";
import { getServiceAssetsDir } from "@zaytra/service-config/platform";
import { setContext, ServiceContext } from "../../context/index.js";

import { buildQueryProtectionOptions } from "../../infrastructure/graphql/queryProtection.js";
import { buildAdminContextMiddleware } from "./contextMiddleware.js";
import { processRequest } from "graphql-upload-minimal";

const { global } = getServiceConfig("media");

import { resolvers } from "./resolvers/index.js";
import { Kernel } from "../../kernel/Kernel.js";
import { Loader } from "../../loaders/Loader.js";

// Re-export for backward compatibility
export type { ServiceContext as GraphQLContext } from "../../context/index.js";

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
  extensions: ServerPluginOptions = runtimeServerExtensions({ service: "media", surface: "admin" }),
) {
  let kernel: Kernel | null = null;

  if (Kernel.isInitialized()) {
    kernel = Kernel.getInstance();
  } else {
    consoleLogger.warn({}, "[Media] Kernel not initialized");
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
              messageFormat: "[Media] {msg}",
              levelFirst: true,
            },
          },
        }
      : { level: global.log_level ?? "info" },
    ...(extensions?.logger ? { logger: extensions.logger } : {}),
  });
  await installServerExtensions(app, extensions.fastify);

  app.addContentTypeParser("multipart/form-data", (_request, _payload, done) => {
    done(null);
  });

  app.addHook("preValidation", async (request, reply) => {
    if (
      request.url === "/graphql" &&
      request.headers["content-type"]?.includes("multipart/form-data")
    ) {
      try {
        (request as typeof request & { body: unknown }).body = await processRequest(
          request.raw,
          reply.raw,
          // Busboy signals its limit at equality. Let the reader observe the first excess byte.
          { maxFileSize: fileCeiling() + 1, maxFiles: 20 },
        );
      } catch {
        return reply.status(400).send({ error: "Invalid multipart request" });
      }
    }
  });

  const schemaDirectory = join(getServiceAssetsDir("media"), "schema");
  const documents = loadSubgraphTypeDefs(schemaDirectory);
  assertRootResolvers(documents, resolvers);
  const sharedResolvers = withTemporalScalars(documents, resolvers);
  const modules = documents.map((typeDefs) => ({
    typeDefs,
    resolvers: sharedResolvers,
  }));

  // Create Apollo Server
  const apollo = new ApolloServer<ServiceContext>({
    ...buildQueryProtectionOptions(global),
    schema: buildSubgraphSchema(modules as Parameters<typeof buildSubgraphSchema>[0]),
    plugins: [
      ...(extensions.graphql ?? []),
      fastifyApolloDrainPlugin(app),
      ApolloServerPluginInlineTraceDisabled(),
    ],
  });

  await apollo.start();

  // GraphQL endpoint with scoped middleware
  await app.register(async (instance) => {
    // Admin context middleware - extracts project and user from headers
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
            kernel: kernel as Kernel,
            loaders: null as any,
          });
        }

        // Create loaders per request for proper batching
        const loaders = new Loader(kernel!.repository, {
          projectId: request.project?.id ?? "",
          // The pages of an organization select no project.
          organizationId: request.project?.organizationId ?? request.adminContext?.organizationId,
          userId: request.user?.id,
        });

        const ctx = new ServiceContext({
          requestId: request.id as string,
          requestTimestamp: resolveRequestTimestamp(request.headers[REQUEST_TIMESTAMP_HEADER]),
          kernel: kernel!,
          project: request.project,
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
      service: "media",
      environment: global.environment,
    });
  });

  app.get("/healthz", async (_request, reply) => {
    return reply.send({
      status: "ok",
      service: "media",
    });
  });

  // Start server
  await app.listen({
    port: serverConfig.port,
    host: "0.0.0.0",
  });

  return app;
}
