import { ApolloServer, type ApolloServerPlugin } from "@apollo/server";
import { ApolloServerPluginInlineTraceDisabled } from "@apollo/server/plugin/disabled";
import { buildSubgraphSchema } from "@apollo/subgraph";
import fastifyApollo, { fastifyApolloDrainPlugin } from "@as-integrations/fastify";
import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import { getServiceAssetsDir } from "@zaytra/service-config/platform";
import { join } from "node:path";
import {
  assertRootResolvers,
  loadSubgraphTypeDefs,
  withTemporalScalars,
} from "@zaytra/graphql-admin-foundation";
import { setContext, type ServiceContext } from "../../context/index.js";
import type { Kernel } from "../../kernel/Kernel.js";
import { Loader } from "../../loaders/Loader.js";
import { buildAdminContextMiddleware } from "./contextMiddleware.js";
import { resolvers } from "./resolvers/index.js";
import { REQUEST_TIMESTAMP_HEADER, resolveRequestTimestamp } from "@zaytra/request-context";

export interface AdminGraphqlPluginOptions {
  kernel: Kernel;
  rootApp: FastifyInstance;
  plugins?: readonly ApolloServerPlugin<ServiceContext>[];
}

/** Admin GraphQL is an encapsulated sibling of the public auth HTTP plugin. */
export const adminGraphqlPlugin: FastifyPluginAsync<AdminGraphqlPluginOptions> = async (
  instance,
  options,
) => {
  const schemaDirectory = join(getServiceAssetsDir("iam"), "schema");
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
      ...(options.plugins ?? []),
      fastifyApolloDrainPlugin(options.rootApp),
      ApolloServerPluginInlineTraceDisabled(),
    ],
  });
  await apollo.start();

  instance.addHook("preHandler", buildAdminContextMiddleware());
  await instance.register(fastifyApollo(apollo), {
    path: "/graphql",
    context: async (request, _reply): Promise<ServiceContext> => {
      const ctx: ServiceContext = {
        requestId: request.id as string,
        requestTimestamp: resolveRequestTimestamp(request.headers[REQUEST_TIMESTAMP_HEADER]),
        kernel: options.kernel,
        currentUser: request.currentUser,
        adminContext: request.adminContext,
        loaders: new Loader(options.kernel.repository, request.adminContext?.organizationId),
        requestHeaders: {
          userAgent: request.headers["user-agent"],
          // Fastify resolves this through the listener's explicit trustProxy policy.
          ipAddress: request.ip,
        },
      };
      setContext(ctx);
      return ctx;
    },
  });
};
