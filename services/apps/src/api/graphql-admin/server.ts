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
import { join } from "node:path";
import type { ServiceBroker } from "@zaytra/service-runtime";
import { REQUEST_TIMESTAMP_HEADER, resolveRequestTimestamp } from "@zaytra/request-context";
import { getServiceConfig, isDevelopment } from "@zaytra/service-config";
import { getServiceAssetsDir } from "@zaytra/service-config/platform";
import { ServiceContext, setContext } from "../../context/index.js";
import type { AppInstallationStore } from "../../control-plane/AppInstallationStore.js";
import type { AppInstallationSecretStore } from "../../control-plane/AppInstallationSecretStore.js";
import type { Repository } from "../../repositories/Repository.js";
import type { AppRuntimeRegistry } from "../../runtime/AppRuntimeRegistry.js";
import type { AdminExtensionCatalogEntry } from "../../admin-extensions/AdminExtensionCatalog.js";
import { Loader } from "../../loaders/Loader.js";
import { buildAdminContextMiddleware } from "./contextMiddleware.js";
import { resolvers } from "./resolvers/index.js";
import { loadSubgraphTypeDefs } from "@zaytra/graphql-admin-foundation";

const { global } = getServiceConfig("apps");

export interface ServerConfig {
  port: number;
  broker: ServiceBroker;
  repository: Repository;
  installations: AppInstallationStore;
  secrets: AppInstallationSecretStore;
  runtimes: AppRuntimeRegistry;
  adminExtensions: readonly AdminExtensionCatalogEntry[];
  isReady: () => boolean;
}

function getHeaderValue(value: string | string[] | undefined): string | undefined {
  const headerValue = Array.isArray(value) ? value[0] : value;
  const trimmed = headerValue?.trim();
  return trimmed || undefined;
}

/**
 * Create and start the Apps admin control-plane GraphQL server.
 */
export async function startServer(
  serverConfig: ServerConfig,
  extensions: ServerPluginOptions = runtimeServerExtensions({ service: "apps", surface: "admin" }),
) {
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
              messageFormat: "[Apps] {msg}",
              levelFirst: true,
            },
          },
        }
      : { level: global.log_level ?? "info" },
    ...(extensions?.logger ? { logger: extensions.logger } : {}),
  });
  await installServerExtensions(app, extensions.fastify);

  const schemaDirectory = join(getServiceAssetsDir("apps"), "schema");
  const modules = loadSubgraphTypeDefs(schemaDirectory).map((typeDefs) => ({
    typeDefs,
    resolvers,
  }));

  const apollo = new ApolloServer<ServiceContext>({
    introspection: true,
    // @ts-expect-error Class-based graphql-resolver roots are Apollo-compatible at runtime.
    schema: buildSubgraphSchema(modules),
    plugins: [
      ...(extensions.graphql ?? []),
      fastifyApolloDrainPlugin(app),
      createHttpCallbackSubscriptionPlugin(),
      ApolloServerPluginInlineTraceDisabled(),
    ],
  });

  await apollo.start();

  await app.register(async (instance) => {
    instance.addHook("preHandler", buildAdminContextMiddleware(serverConfig.broker));

    await instance.register(fastifyApollo(apollo), {
      path: "/graphql",
      context: async (request): Promise<ServiceContext> => {
        const requestId =
          getHeaderValue(request.headers["x-idempotency-key"]) ?? (request.id as string);
        const context = new ServiceContext({
          requestId,
          requestTimestamp: resolveRequestTimestamp(request.headers[REQUEST_TIMESTAMP_HEADER]),
          broker: serverConfig.broker,
          repository: serverConfig.repository,
          installations: serverConfig.installations,
          secrets: serverConfig.secrets,
          runtimes: serverConfig.runtimes,
          loaders: new Loader(serverConfig.repository),
          adminExtensions: serverConfig.adminExtensions,
          project: request.project,
          user: request.user,
          adminContext: request.adminContext,
        });

        setContext(context);
        return context;
      },
    });
  });

  app.get("/", async (_request, reply) =>
    reply.send({
      status: "ok",
      service: "apps",
      environment: global.environment,
    }),
  );

  app.get("/healthz", async (_request, reply) => {
    const ready = serverConfig.isReady();
    return reply.code(ready ? 200 : 503).send({
      status: ready ? "ok" : "starting",
      service: "apps",
    });
  });

  await app.listen({
    port: serverConfig.port,
    host: "0.0.0.0",
  });

  return app;
}
