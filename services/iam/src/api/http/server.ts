import {
  runtimeServerExtensions,
  installServerExtensions,
  type ServerExtensions,
} from "@zaytra/service-runtime";
import fastify, { type FastifyInstance } from "fastify";
import { isDevelopment } from "@zaytra/service-config";
import type { GlobalConfig } from "@zaytra/service-config";
import { adminGraphqlPlugin } from "../graphql-admin/server.js";
import type { Kernel } from "../../kernel/Kernel.js";
import { adminContextHttpPlugin } from "./admin-context/index.js";
import { applicationAuthHttpPlugin } from "./application-auth/applicationAuthHttpPlugin.js";
import type { IamHttpRuntimeConfiguration } from "./iamHttpConfiguration.js";

export interface IamHttpServerOptions {
  extensions?: ServerExtensions<
    FastifyInstance,
    import("@apollo/server").ApolloServerPlugin<import("../../context/index.js").ServiceContext>
  >;
  kernel: Kernel;
  global: GlobalConfig;
  http: IamHttpRuntimeConfiguration;
}

/** Create the single IAM listener and register transport siblings. */
export async function startIamHttpServer(options: IamHttpServerOptions): Promise<FastifyInstance> {
  const extensions =
    options.extensions ??
    runtimeServerExtensions<
      import("fastify").FastifyInstance,
      import("@apollo/server").ApolloServerPlugin<import("../../context/index.js").ServiceContext>
    >({ service: "iam", surface: "admin" });
  const app = fastify({
    disableRequestLogging: true,
    trustProxy: options.http.trustedProxyCidrs.length > 0 ? options.http.trustedProxyCidrs : false,
    logger: isDevelopment(options.global)
      ? {
          level: options.global.log_level ?? "info",
          transport: {
            target: "pino-pretty",
            options: {
              colorize: true,
              translateTime: "SYS:HH:MM:ss.l",
              ignore: "pid,hostname,reqId,responseTime",
              messageFormat: "[IAM] {msg}",
              levelFirst: true,
            },
          },
        }
      : { level: options.global.log_level ?? "info" },
    ...(extensions?.logger ? { logger: extensions.logger } : {}),
  });

  await installServerExtensions(app, extensions.fastify);
  await app.register(applicationAuthHttpPlugin, {
    kernel: options.kernel,
    publicBaseUrl: options.http.publicBaseUrl,
  });
  if (options.kernel.e2eApplicationAuthEmailDelivery) {
    app.get<{ Querystring: { applicationId?: string } }>(
      "/e2e/application-auth/email-deliveries",
      async (request, reply) => {
        const applicationId = request.query.applicationId;
        if (!applicationId) {
          return reply.code(400).send({ error: "applicationId is required" });
        }
        return reply.send({
          deliveries: options.kernel.e2eApplicationAuthEmailDelivery!.list(applicationId),
        });
      },
    );
  }
  await app.register(adminContextHttpPlugin, {
    kernel: options.kernel,
    serviceToken: requiredEnvironment("ADMIN_CONTEXT_RESOLVER_INTERNAL_TOKEN"),
  });
  await app.register(adminGraphqlPlugin, {
    kernel: options.kernel,
    rootApp: app,
    plugins: extensions.graphql,
  });

  app.get("/", async (_request, reply) =>
    reply.send({
      status: "ok",
      service: "iam",
      environment: options.global.environment,
    }),
  );
  app.get("/healthz", async (_request, reply) => reply.send({ status: "ok", service: "iam" }));
  await app.listen({ port: options.http.port, host: "0.0.0.0" });
  return app;
}

function requiredEnvironment(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}
