import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ApolloServer } from "@apollo/server";
import { ApolloServerPluginInlineTraceDisabled } from "@apollo/server/plugin/disabled";
import { buildSubgraphSchema } from "@apollo/subgraph";
import fastifyApollo, { fastifyApolloDrainPlugin } from "@as-integrations/fastify";
import { Injectable } from "@nestjs/common";
import type {
  AppExecutionContext,
  ZaytraApp,
  AppGraphQLHandlerDefinition,
  AppGraphQLModuleDefinition,
  AppHostContext,
} from "@zaytra/app-sdk";
import {
  assertRootResolvers,
  loadSubgraphTypeDefs,
  withTemporalScalars,
} from "@zaytra/graphql-admin-foundation";
import fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { GraphQLError } from "graphql";
import { buildAdminContextMiddleware, type AdminContextClaims } from "@zaytra/request-context";
import type { AppGraphQLSurface, HostedAppDefinition } from "./types.js";

/**
 * SDL directory next to the App bundle; the build copies `src/api/graphql-admin/schema/` into it.
 */
const APP_SCHEMA_DIRECTORY = "schema";

interface RuntimeGraphQLContext {
  readonly instance: ZaytraApp;
  readonly app?: Readonly<AppExecutionContext>;
  readonly host: AppHostContext;
  readonly adminContext?: AdminContextClaims;
  readonly requestId: string;
  readonly requestTimestamp: number;
}

// Bind only the exact frozen installation object selected by the gateway. A copy of
// the App-visible actor or user-supplied workflow options cannot recreate this authority.
const verifiedAccounts = new WeakMap<Readonly<AppExecutionContext>, AdminContextClaims>();

export function appAdminContext(
  app: Readonly<AppExecutionContext>,
): AdminContextClaims | undefined {
  return verifiedAccounts.get(app);
}

@Injectable()
export class AppGraphQLServerFactory {
  async create(
    hosted: HostedAppDefinition,
    surface: AppGraphQLSurface,
    host: AppHostContext,
    appInstance: ZaytraApp,
    extensions: {
      logger?: import("fastify").FastifyServerOptions["logger"];
      fastify?: readonly ((app: FastifyInstance) => void | Promise<unknown>)[];
      graphql?: readonly import("@apollo/server").ApolloServerPlugin<RuntimeGraphQLContext>[];
    } = {},
  ): Promise<FastifyInstance> {
    const module = hosted.definition.graphql?.[surface];
    if (!module) {
      throw new Error(
        `App "${hosted.definition.manifest.code}" does not provide ${surface} GraphQL`,
      );
    }

    const app = fastify({
      disableRequestLogging: true,
      ...(extensions.logger ? { logger: extensions.logger } : {}),
    });
    for (const plugin of new Set(extensions.fastify ?? [])) {
      await plugin(app);
    }
    // The App schema is assembled the same way as a service's: dist/schema/** together with the
    // shared SDL in __shared__/.
    const schemaDirectory = fileURLToPath(new URL(`./${APP_SCHEMA_DIRECTORY}/`, hosted.moduleUrl));
    if (!existsSync(schemaDirectory)) {
      throw new Error(
        `App "${hosted.definition.manifest.code}" provides ${surface} GraphQL but has no ${APP_SCHEMA_DIRECTORY}/ next to its bundle`,
      );
    }
    const documents = loadSubgraphTypeDefs(schemaDirectory);
    const resolvers = withTemporalScalars(documents, this.createResolvers(hosted, module));
    if (surface === "admin") {
      assertRootResolvers(documents, resolvers);
    }
    const apollo = new ApolloServer<RuntimeGraphQLContext>({
      introspection: true,
      schema: buildSubgraphSchema(documents.map((typeDefs) => ({ typeDefs, resolvers }))),
      plugins: [
        ...(extensions.graphql ?? []),
        fastifyApolloDrainPlugin(app),
        ApolloServerPluginInlineTraceDisabled(),
      ],
    });

    await apollo.start();

    const registerGraphQL = async (instance: FastifyInstance) => {
      await instance.register(fastifyApollo(apollo), {
        path: "/graphql",
        context: async (request) => this.createContext(hosted, host, request, surface, appInstance),
      });
    };
    if (surface === "admin") {
      await app.register(async (instance) => {
        instance.addHook(
          "preHandler",
          buildAdminContextMiddleware(undefined, {
            serviceName: `APP:${hosted.definition.manifest.code}`,
          }),
        );
        await registerGraphQL(instance);
      });
    } else {
      await registerGraphQL(app);
    }

    app.get("/healthz", async () => ({
      status: "ok",
      app: hosted.definition.manifest.code,
      surface,
    }));

    return app;
  }

  private createResolvers(
    hosted: HostedAppDefinition,
    module: AppGraphQLModuleDefinition,
  ): Record<string, Record<string, any>> {
    const resolvers: Record<string, Record<string, any>> = {};

    for (const [path, handler] of Object.entries(module.handlers)) {
      const [typeName, fieldName, ...rest] = path.split(".");
      if (!typeName || !fieldName || rest.length > 0) {
        throw new Error(
          `App "${hosted.definition.manifest.code}" has invalid GraphQL handler path "${path}"`,
        );
      }
      resolvers[typeName] ??= {};
      if (fieldName === "__resolveReference") {
        resolvers[typeName][fieldName] = (reference: unknown, context: RuntimeGraphQLContext) =>
          this.executeHandler(hosted, handler, reference, {}, context);
        continue;
      }
      resolvers[typeName][fieldName] = (
        parent: unknown,
        args: Record<string, unknown>,
        context: RuntimeGraphQLContext,
      ) => this.executeHandler(hosted, handler, parent, args, context);
    }

    return resolvers;
  }

  private executeHandler(
    hosted: HostedAppDefinition,
    handler: AppGraphQLHandlerDefinition,
    parent: unknown,
    args: Record<string, unknown>,
    context: RuntimeGraphQLContext,
  ): Promise<unknown> | unknown {
    const app = context.app;
    if (!app) {
      throw new GraphQLError("Active App installation is required", {
        extensions: { code: "APP_INSTALLATION_REQUIRED" },
      });
    }
    const requestTimestamp =
      Number.isSafeInteger(context.requestTimestamp) && context.requestTimestamp >= 0
        ? context.requestTimestamp
        : Date.now();

    return context.host.executionContext.run(app, () => {
      if (handler.kind === "action") {
        return context.host.broker.call(
          `apps.${hosted.definition.manifest.code}.${handler.action}`,
          args,
        );
      }
      return handler.handler(parent, args, {
        app,
        host: context.host,
        instance: context.instance,
        adminContext: context.adminContext,
        requestId: context.requestId,
        requestTimestamp,
      });
    });
  }

  private async createContext(
    hosted: HostedAppDefinition,
    host: AppHostContext,
    request: FastifyRequest,
    surface: AppGraphQLSurface,
    instance: ZaytraApp,
  ): Promise<RuntimeGraphQLContext> {
    const requestId = String(request.id);
    const requestTimestamp = Date.now();
    const projectName = request.headers["x-project-name"];
    if (typeof projectName !== "string" || !projectName) {
      return { instance, host, requestId, requestTimestamp };
    }

    const app = await host.installations.resolveActive({
      appCode: hosted.definition.manifest.code,
      projectName,
    });
    const adminContext = (
      request as FastifyRequest & {
        readonly adminContext?: AdminContextClaims;
      }
    ).adminContext;
    if (!adminContext?.project) {
      return { instance, host, requestId, requestTimestamp };
    }
    const organizationId = request.headers["x-organization-id"];
    if (
      adminContext.project.id !== app.projectId ||
      adminContext.project.organizationId !== app.organizationId ||
      adminContext.organizationId !== app.organizationId ||
      (typeof organizationId === "string" && organizationId !== app.organizationId)
    ) {
      throw new GraphQLError("App installation organization mismatch", {
        extensions: { code: "APP_INSTALLATION_CONTEXT_MISMATCH" },
      });
    }
    const selected = Object.freeze({
      ...app,
      actor: Object.freeze({ type: "USER" as const, id: adminContext.user.id }),
    });
    verifiedAccounts.set(selected, adminContext);
    return {
      instance,
      app: selected,
      host,
      adminContext,
      requestId,
      requestTimestamp,
    };
  }
}
