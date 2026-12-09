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
import { getServiceConfig, buildS3Config, isDevelopment } from "@zaytra/service-config";
import { getServiceAssetsDir } from "@zaytra/service-config/platform";
import { setContext, ServiceContext } from "../../context/index.js";
import { getBucketName } from "../../infrastructure/s3/index.js";
import { buildQueryProtectionOptions } from "../../infrastructure/graphql/queryProtection.js";
import { buildAdminContextMiddleware } from "./contextMiddleware.js";
import { processRequest } from "graphql-upload-minimal";

const { service, global } = getServiceConfig("media");
const storageConfig = service.s3 ? buildS3Config(service.s3) : null;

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

  // Ensure bucket record exists in database (for default/system bucket)
  if (kernel) {
    const bucketName = getBucketName();
    try {
      const existingBucket = await kernel.repository.bucket.findByBucketName(bucketName);
      if (!existingBucket) {
        // Create a system-level bucket record
        // Using a fixed UUID for the system project
        const SYSTEM_PROJECT_ID = "00000000-0000-0000-0000-000000000000";
        await kernel.repository.bucket.create(SYSTEM_PROJECT_ID, {
          bucketName,
          region: storageConfig?.region ?? "us-east-1",
          status: "active",
          endpointUrl: storageConfig?.endpoint ?? "",
        });
      }
    } catch (error) {
      consoleLogger.error({ error }, `[Media] Failed to ensure bucket record exists:`);
    }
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
          { maxFileSize: 50 * 1024 * 1024, maxFiles: 20 },
        );
      } catch {
        return reply.status(400).send({ error: "Invalid multipart request" });
      }
    }
  });

  const schemaDirectory = join(getServiceAssetsDir("media"), "schema");
  const modules = loadSubgraphTypeDefs(schemaDirectory).map((typeDefs) => ({
    typeDefs,
    resolvers,
  }));

  // Create Apollo Server
  const apollo = new ApolloServer<ServiceContext>({
    ...buildQueryProtectionOptions(global),
    // @ts-expect-error - buildSubgraphSchema expects ServiceContext but we pass ServiceContextOptions
    schema: buildSubgraphSchema(modules),
    plugins: [
      ...(extensions.graphql ?? []),
      fastifyApolloDrainPlugin(app),
      createHttpCallbackSubscriptionPlugin(),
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
          organizationId: request.project?.organizationId,
          userId: request.user?.id,
        });

        const ctx = new ServiceContext({
          requestId: request.id as string,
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
