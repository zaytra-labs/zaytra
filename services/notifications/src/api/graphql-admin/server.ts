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
import { unwrapResolverError } from "@apollo/server/errors";
import { ApolloServerPluginInlineTraceDisabled } from "@apollo/server/plugin/disabled";
import { buildSubgraphSchema } from "@apollo/subgraph";
import fastifyApollo, { fastifyApolloDrainPlugin } from "@as-integrations/fastify";
import fastify from "fastify";
import { join } from "node:path";
import { GraphQLError } from "graphql";
import {
  assertRootResolvers,
  loadSubgraphTypeDefs,
  withTemporalScalars,
} from "@zaytra/graphql-admin-foundation";
import { getServiceConfig, isDevelopment } from "@zaytra/service-config";
import { getServiceAssetsDir } from "@zaytra/service-config/platform";
import { ResolverError } from "@zaytra/graphql-resolver";
import { setContext, ServiceContext } from "../../context/index.js";
import { Kernel } from "../../kernel/Kernel.js";
import { Loader } from "../../loaders/Loader.js";
import { normalizeAdminError } from "../../scripts/shared/adminScriptSupport.js";
import { buildAdminContextMiddleware } from "./contextMiddleware.js";
import { resolvers } from "./resolvers/index.js";

const { global } = getServiceConfig("notifications");

export async function startServer(
  config: { port: number },
  extensions: ServerPluginOptions = runtimeServerExtensions({
    service: "notifications",
    surface: "admin",
  }),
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
              messageFormat: "[Notifications] {msg}",
            },
          },
        }
      : { level: global.log_level ?? "info" },
    ...(extensions?.logger ? { logger: extensions.logger } : {}),
  });
  await installServerExtensions(app, extensions.fastify);
  const schemaDirectory = join(getServiceAssetsDir("notifications"), "schema");
  const documents = loadSubgraphTypeDefs(schemaDirectory);
  assertRootResolvers(documents, resolvers);
  const sharedResolvers = withTemporalScalars(documents, resolvers);
  const modules = documents.map((typeDefs) => ({
    typeDefs,
    resolvers: sharedResolvers,
  }));
  const apollo = new ApolloServer<ServiceContext>({
    introspection: true,
    schema: buildSubgraphSchema(modules as Parameters<typeof buildSubgraphSchema>[0]),
    plugins: [
      ...(extensions.graphql ?? []),
      fastifyApolloDrainPlugin(app),
      ApolloServerPluginInlineTraceDisabled(),
    ],
    formatError: (formattedError, error) => {
      const graphQLError = normalizeAdminGraphQLError(error);
      return {
        ...formattedError,
        message: graphQLError.message,
        extensions: {
          ...formattedError.extensions,
          ...graphQLError.extensions,
        },
      };
    },
  });
  await apollo.start();
  await app.register(async (instance) => {
    instance.addHook("preHandler", buildAdminContextMiddleware());
    await instance.register(fastifyApollo(apollo), {
      path: "/graphql",
      context: async (request) => {
        const context = new ServiceContext({
          requestId: readHeader(request.headers["x-idempotency-key"]) ?? String(request.id),
          kernel,
          loaders: new Loader(kernel.repository, kernel.renderer),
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
    service: "notifications",
    environment: global.environment,
  }));
  app.get("/healthz", async () => ({
    status: "ok",
    service: "notifications",
  }));
  await app.listen({ port: config.port, host: "0.0.0.0" });
  return app;
}

function normalizeAdminGraphQLError(error: unknown): GraphQLError {
  let current = unwrapResolverError(error);
  while (current instanceof ResolverError) {
    current = current.originalError;
  }
  if (current instanceof GraphQLError) {
    return current;
  }

  const normalized = normalizeAdminError(current);
  return new GraphQLError(normalized.message, {
    extensions: {
      code: normalized.code,
      ...(normalized.details === undefined ? {} : { details: normalized.details }),
    },
  });
}

function readHeader(value: string | string[] | undefined): string | undefined {
  const first = Array.isArray(value) ? value[0] : value;
  return first?.trim() || undefined;
}
