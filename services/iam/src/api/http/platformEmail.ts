import { platformSecurityAudit } from "./application-auth/securityAudit.js";
import {
  identifyAuthActor,
  rejectAuthAttempt,
} from "../../services/ApplicationAuthAuditService.js";
import type { AuthRealmRuntime } from "../../auth/AuthRealmFactory.js";
import { ApplicationAuthRateLimitError } from "../../services/ApplicationAuthRateLimiter.js";
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import type { Kernel } from "../../kernel/Kernel.js";
import { z } from "zod";

export const platformEmailPlugin: FastifyPluginAsync<{ kernel: Kernel }> = async (
  app,
  { kernel },
) => {
  const audited = platformSecurityAudit(app, kernel);
  async function limit(
    operation: "request" | "confirm",
    request: FastifyRequest,
    reply: FastifyReply,
    { realm, secretKeyVersion }: Pick<AuthRealmRuntime, "realm" | "secretKeyVersion">,
  ) {
    reply.header("Cache-Control", "no-store");
    try {
      const secret = kernel.applicationAuthSecrets.derivePurposeSecret(
        realm,
        secretKeyVersion,
        "rate-limit",
      );
      await kernel.applicationAuthRateLimiter.assertPlatformEmail({
        realmId: realm.id,
        ip: request.ip,
        secret,
        operation,
      });
      return true;
    } catch (error) {
      if (!(error instanceof ApplicationAuthRateLimitError)) {
        throw error;
      }
      reply
        .header("Retry-After", String(error.retryAfterSeconds))
        .code(error.statusCode)
        .send({ error: error.oauthError });
      return false;
    }
  }
  app.post(
    "/auth/platform/email/request",
    { bodyLimit: 1024 },
    audited("email_verification_resend", async (request, reply, runtime) => {
      if (!(await limit("request", request, reply, runtime))) {
        return reply;
      }
      if (!kernel.platformEmailVerification.available) {
        rejectAuthAttempt("delivery_unavailable");
        return reply.code(503).send({ error: "delivery_unavailable" });
      }
      const body = z.object({ email: z.string().max(254) }).safeParse(request.body);
      if (body.success) {
        await kernel.platformEmailVerification.request(body.data.email);
      }
      return reply.code(202).send({ accepted: true });
    }),
  );
  app.post(
    "/auth/platform/email/confirm",
    { bodyLimit: 1024 },
    audited("email_verify", async (request, reply, runtime) => {
      if (!(await limit("confirm", request, reply, runtime))) {
        return reply;
      }
      const body = z.object({ code: z.string().max(128) }).safeParse(request.body);
      const bearer = /^Bearer (\S+)$/i.exec(request.headers.authorization ?? "")?.[1];
      const verified = bearer
        ? await kernel.applicationTokenValidation.validateAdminAccessToken(bearer)
        : null;
      if (verified?.status === "unavailable") {
        return reply
          .header("Retry-After", "1")
          .code(503)
          .send({ error: "temporarily_unavailable" });
      }
      if (request.headers.authorization !== undefined && verified?.status !== "active") {
        return reply.code(401).send({ error: "invalid_token" });
      }
      if (verified?.status === "active") {
        identifyAuthActor(verified.realm.id, verified.userId);
        if (!verified.scopes.includes("account.credentials.write")) {
          rejectAuthAttempt("insufficient_scope");
          return reply.code(403).send({ error: "insufficient_scope" });
        }
      }
      const source =
        verified?.status === "active"
          ? { channel: "headless" as const, grant: verified }
          : undefined;
      if (
        !body.success ||
        !(await kernel.platformEmailVerification.confirm(body.data.code, source))
      ) {
        return reply.code(400).send({ error: "invalid_verification" });
      }
      return reply.send({ verified: true });
    }),
  );
};
