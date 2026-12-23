import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { opsPlugin } from "../graphql-ops/server.js";
import { platformEmailPlugin } from "./platformEmail.js";
import {
  runtimeServerExtensions,
  installServerExtensions,
  type ServerExtensions,
} from "@zaytra/service-runtime";
import fastify, { type FastifyInstance } from "fastify";
import { isDevelopment, type GlobalConfig } from "@zaytra/service-config";
import { adminGraphqlPlugin } from "../graphql-admin/server.js";
import type { Kernel } from "../../kernel/Kernel.js";
import { adminContextHttpPlugin } from "./admin-context/index.js";
import { installAuditHealth, platformSecurityAudit } from "./application-auth/securityAudit.js";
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
  if (process.env.OPS_AUTH_CLIENT_SECRET) {
    await app.register(opsPlugin, {
      kernel: options.kernel,
      gatewayKey: requiredEnvironment("OPS_GATEWAY_TOKEN"),
    });
  }
  await app.register(async (setup) => {
    const audited = platformSecurityAudit(setup, options.kernel);
    setup.post(
      "/internal/operator-bootstrap",
      { bodyLimit: 2048 },
      audited("operator_bootstrap", async (req, reply) => {
        reply.header("cache-control", "no-store");
        const parsed = z
          .strictObject({
            userId: z.string().min(1).max(512),
            operatorId: z.string().trim().min(1).max(512),
            nonce: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
          })
          .safeParse(req.body);
        if (!parsed.success) {
          return reply.code(403).send();
        }
        const { userId, operatorId, nonce } = parsed.data;
        const digest = createHash("sha256")
          .update(JSON.stringify([userId, operatorId, nonce]))
          .digest("hex");
        const proof = await options.kernel.repository.txManager.getConnection().execute(sql`
          SELECT 1 FROM iam.operator_state WHERE singleton AND bootstrapped_at IS NULL
          AND bootstrap_digest=${digest} AND bootstrap_expires>clock_timestamp()`);
        if (!proof.rows.length) {
          return reply.code(403).send();
        }
        const assigned = await options.kernel.runOperatorSetup({ userId, operatorId, digest });
        return reply.code(assigned ? 204 : 403).send();
      }),
    );
  });
  await app.register(platformEmailPlugin, { kernel: options.kernel });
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
  installAuditHealth(app, options.kernel.applicationAuthAudit);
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
