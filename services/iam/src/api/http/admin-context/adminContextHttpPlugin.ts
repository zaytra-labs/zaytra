import {
  RecoveryDenied,
  recoveryOperation,
  recoverPayment,
} from "../../../services/lifecycle/paymentRecovery.js";
import { measureAuthorization, snapshotRbacCatalog } from "@zaytra/rbac";
import { hasAdminContextDependencies } from "@zaytra/request-context";
import { CacheSession, captureCacheEnvelope, DependencyScope, uncached } from "@zaytra/cache";
import { timingSafeEqual } from "node:crypto";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import type { Kernel } from "../../../kernel/Kernel.js";
import { ApplicationAuthRateLimitError } from "../../../services/ApplicationAuthRateLimiter.js";
import {
  AdminIdentityError,
  AdminContextResolver,
  TenantSuspended,
} from "./AdminContextResolver.js";

const requestSchema = z
  .object({
    accessToken: z.string().min(1).max(16_384),
    organizationId: z.string().trim().min(1).max(255).optional(),
    projectId: z.string().trim().min(1).max(255).optional(),
    projectName: z
      .string()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .max(63)
      .optional(),
    requestId: z.string().trim().min(1).max(255),
  })
  .strict();

export interface AdminContextHttpPluginOptions {
  readonly kernel: Kernel;
  readonly serviceToken: string;
}

export const adminContextHttpPlugin: FastifyPluginAsync<AdminContextHttpPluginOptions> = async (
  instance,
  options,
) => {
  if (Buffer.byteLength(options.serviceToken, "utf8") < 32) {
    throw new Error("ADMIN_CONTEXT_RESOLVER_INTERNAL_TOKEN must be at least 32 bytes");
  }
  const resolver = new AdminContextResolver(options.kernel);

  instance.post(
    "/internal/admin-context/owner-recovery",
    { bodyLimit: 24576 },
    async (request, reply) => {
      reply.header("cache-control", "no-store");
      if (!authorized(request.headers.authorization, options.serviceToken)) {
        return reply.code(401).send({ code: "UNAUTHORIZED" });
      }
      const parsed = z
        .strictObject({
          accessToken: z.string().min(1).max(16384),
          input: recoveryOperation,
        })
        .safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send();
      }
      try {
        const token = await options.kernel.applicationTokenValidation.validateAdminAccessToken(
          parsed.data.accessToken,
        );
        if (token.status === "unavailable") {
          return reply.code(503).send();
        }
        if (token.status === "invalid") {
          return reply.code(401).send({
            code: token.reasonCategory === "expired" ? "TOKEN_EXPIRED" : "TOKEN_INVALID",
          });
        }
        return reply.send(
          await recoverPayment(
            options.kernel,
            options.serviceToken,
            {
              kind: "account",
              mode: "TENANT",
              subject: token.userId,
              admittedAt: Date.now(),
              sessionId: token.sessionId,
              grant: {
                id: token.tokenFamilyId,
                scopes: token.scopes,
                expiresAt: token.expiresAt.getTime(),
                expirySource: token.expirySource,
              },
            },
            parsed.data.input,
          ),
        );
      } catch (error) {
        return reply.code(error instanceof RecoveryDenied ? 403 : 503).send();
      }
    },
  );

  instance.post(
    "/internal/admin-context/resolve",
    { bodyLimit: 32_768 },
    async (request, reply) => {
      reply.header("cache-control", "no-store");
      if (!authorized(request.headers.authorization, options.serviceToken)) {
        return reply.code(401).send({ code: "UNAUTHORIZED" });
      }
      const parsed = requestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ code: "INVALID_REQUEST" });
      }
      try {
        const catalog = snapshotRbacCatalog();
        const context = await CacheSession.run(() =>
          captureCacheEnvelope(async () => {
            const result = await measureAuthorization("resolve", () =>
              resolver.resolve(parsed.data, catalog),
            );
            if (
              result &&
              !hasAdminContextDependencies(result, DependencyScope.current()!.envelope().d)
            ) {
              uncached("missing-context-tag");
            }
            return result;
          }),
        );
        if (!context.result) {
          return reply.code(403).send({ code: "ADMIN_CONTEXT_SCOPE_INVALID" });
        }
        return reply.send({ ...context, catalogFingerprint: catalog.fingerprint });
      } catch (error) {
        if (error instanceof TenantSuspended) {
          return reply.code(403).send({ code: "TENANT_SUSPENDED" });
        }
        if (error instanceof AdminIdentityError) {
          if (error.code === "AUTH_UNAVAILABLE") {
            reply.header("retry-after", "1");
          }
          return reply
            .code(error.code === "AUTH_UNAVAILABLE" ? 503 : 401)
            .send({ code: error.code });
        }
        if (error instanceof ApplicationAuthRateLimitError) {
          return reply
            .code(error.statusCode)
            .header("retry-after", String(error.retryAfterSeconds))
            .send({ code: error.statusCode === 429 ? "RATE_LIMITED" : "AUTH_UNAVAILABLE" });
        }
        request.log.error({ requestId: parsed.data.requestId }, "Admin context resolution failed");
        return reply.header("retry-after", "1").code(503).send({ code: "AUTH_UNAVAILABLE" });
      }
    },
  );
};

function authorized(value: string | undefined, serviceToken: string): boolean {
  if (!value?.startsWith("Bearer ")) {
    return false;
  }
  const received = Buffer.from(value.slice(7), "utf8");
  const expected = Buffer.from(serviceToken, "utf8");
  return received.length === expected.length && timingSafeEqual(received, expected);
}
