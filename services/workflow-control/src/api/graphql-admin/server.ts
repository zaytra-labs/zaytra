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
import { createHttpCallbackSubscriptionPlugin } from "@zaytra/graphql-subscription-transport";
import type { ServiceBroker } from "@zaytra/service-runtime";
import { getServiceConfig, isDevelopment } from "@zaytra/service-config";
import { getServiceAssetsDir } from "@zaytra/service-config/platform";
import fastify from "fastify";
import { join } from "node:path";
import { loadSubgraphTypeDefs } from "@zaytra/graphql-admin-foundation";
import type { CommandRouter } from "../../control/commandRouter.js";
import { ServiceContext, setContext } from "../../context/index.js";
import { Loader } from "../../loaders/Loader.js";
import type { Repository } from "../../repositories/Repository.js";
import { buildAdminContextMiddleware } from "./contextMiddleware.js";
import { resolvers } from "./resolvers/index.js";

const { global } = getServiceConfig("workflow-control");

export async function startServer(
  config: {
    port: number;
    broker: ServiceBroker;
    repository: Repository;
    router: CommandRouter | null;
  },
  extensions: ServerPluginOptions = runtimeServerExtensions({
    service: "workflow-control",
    surface: "admin",
  }),
) {
  const app = fastify({
    disableRequestLogging: true,
    logger: isDevelopment(global)
      ? {
          level: global.log_level ?? "info",
          transport: {
            target: "pino-pretty",
            options: { colorize: true, messageFormat: "[WorkflowControl] {msg}" },
          },
        }
      : { level: global.log_level ?? "info" },
    ...(extensions?.logger ? { logger: extensions.logger } : {}),
  });
  await installServerExtensions(app, extensions.fastify);
  const schemaDirectory = join(getServiceAssetsDir("workflow-control"), "schema");
  const modules = loadSubgraphTypeDefs(schemaDirectory).map((typeDefs) => ({
    typeDefs,
    resolvers,
  }));
  const apollo = new ApolloServer<ServiceContext>({
    introspection: true,
    // @ts-expect-error Class-based resolver roots are Apollo-compatible at runtime.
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
    instance.addHook("preHandler", buildAdminContextMiddleware(config.broker));
    await instance.register(fastifyApollo(apollo), {
      path: "/graphql",
      context: async (request) => {
        const context = new ServiceContext({
          requestId: header(request.headers["x-idempotency-key"]) ?? String(request.id),
          broker: config.broker,
          repository: config.repository,
          router: config.router,
          loaders: new Loader(config.repository, config.router),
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
    service: "workflow-control",
    environment: global.environment,
  }));
  app.get("/healthz", async () => ({ status: "ok", service: "workflow-control" }));
  await app.listen({ port: config.port, host: "0.0.0.0" });
  return app;
}

function header(value: string | string[] | undefined): string | undefined {
  const first = Array.isArray(value) ? value[0] : value;
  return first?.trim() || undefined;
}
