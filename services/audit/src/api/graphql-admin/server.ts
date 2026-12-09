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
import { loadSubgraphTypeDefs } from "@zaytra/graphql-admin-foundation";
import { getServiceConfig, isDevelopment } from "@zaytra/service-config";
import { getServiceAssetsDir } from "@zaytra/service-config/platform";
import { setContext, ServiceContext } from "../../context/index.js";
import { Kernel } from "../../kernel/Kernel.js";
import { Loader } from "../../loaders/Loader.js";
import { buildAdminContextMiddleware } from "./contextMiddleware.js";
import { resolvers } from "./resolvers/index.js";

const { global } = getServiceConfig("audit");

export async function startServer(
  config: { port: number },
  extensions: ServerPluginOptions = runtimeServerExtensions({ service: "audit", surface: "admin" }),
) {
  const kernel = Kernel.getInstance();
  const app = fastify({
    disableRequestLogging: true,
    logger: isDevelopment(global)
      ? {
          level: global.log_level ?? "info",
          transport: {
            target: "pino-pretty",
            options: {
              colorize: true,
              messageFormat: "[Audit] {msg}",
            },
          },
        }
      : { level: global.log_level ?? "info" },
    ...(extensions?.logger ? { logger: extensions.logger } : {}),
  });
  await installServerExtensions(app, extensions.fastify);
  const schemaDirectory = join(getServiceAssetsDir("audit"), "schema");
  const modules = loadSubgraphTypeDefs(schemaDirectory).map((typeDefs) => ({
    typeDefs,
    resolvers,
  }));
  const apollo = new ApolloServer<ServiceContext>({
    introspection: true,
    // @ts-expect-error Apollo resolver typing does not model Type Resolver classes.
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
    instance.addHook("preHandler", buildAdminContextMiddleware());
    await instance.register(fastifyApollo(apollo), {
      path: "/graphql",
      context: async (request) => {
        const loaders = new Loader(
          kernel.repository,
          request.project.organizationId,
          request.project.id,
        );
        const context = new ServiceContext({
          requestId: readHeader(request.headers["x-idempotency-key"]) ?? String(request.id),
          kernel,
          loaders,
          project: request.project,
          user: request.user,
          adminContext: request.adminContext,
        });
        setContext(context);
        return context;
      },
    });
  });

  app.get("/", async () => ({
    status: "ok",
    service: "audit",
    environment: global.environment,
  }));
  app.get("/healthz", async () => ({ status: "ok", service: "audit" }));
  await app.listen({ port: config.port, host: "0.0.0.0" });
  return app;
}

function readHeader(value: string | string[] | undefined): string | undefined {
  const first = Array.isArray(value) ? value[0] : value;
  return first?.trim() || undefined;
}
