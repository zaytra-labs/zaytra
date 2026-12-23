import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import type { Kernel } from "../../../kernel/Kernel.js";
import type { AuthRealmRuntime } from "../../../auth/AuthRealmFactory.js";
import { ACCOUNT_OPERATIONS, accountOperation } from "../../../auth/accountCommands.js";
import { HEADLESS_BASE_PATH } from "../../../auth/applicationAuthRouteManifest.js";
import { steps } from "../../../auth/AuthOperations.js";
import type {
  ApplicationAuthAuditAction,
  ApplicationAuthAuditService,
  AuditAttempt,
  AuditDetails,
} from "../../../services/ApplicationAuthAuditService.js";
import { parseHeadlessTransactionPath } from "./routeManifest.js";

const headless = new Map<string, ApplicationAuthAuditAction>([
  ["/transactions", "transaction_start"],
  ["/logout", "logout"],
  ["/password/reset", "password_reset"],
  ["/password/reset-link", "reset_link"],
  ["/email-verification/link", "email_verify"],
  ["/social/launch", "social_launch"],
  ["/social/error", "social_return"],
  ["/account/connections", "connections_read"],
  ["/account/connections/link", "link_start"],
  ["/account/connections/launch", "link_launch"],
  ["/account/connections/return", "account_link"],
  ["/account/connections/unlink", "account_unlink"],
]);

const oauth = new Map<string, ApplicationAuthAuditAction>([
  ["/oauth2/token", "oauth_exchange"],
  ["/oauth2/revoke", "oauth_revoke"],
  ["/oauth2/introspect", "oauth_introspect"],
  ["/oauth2/userinfo", "oauth_userinfo"],
]);

/** Use only the operation name. A path can contain a bearer credential. */
export function auditIntent(path: string): AuditDetails | undefined {
  const protocol = oauth.get(path);
  if (protocol) {
    return { action: protocol, channel: "oauth" };
  }
  if (path.startsWith("/callback/")) {
    return { action: "provider_callback", channel: "callback", method: "social" };
  }
  if (!path.startsWith(HEADLESS_BASE_PATH + "/")) {
    return;
  }
  const channel = "headless";
  const step = parseHeadlessTransactionPath(path)?.step;
  if (step === "social/start") {
    return { channel, action: "social_start", method: "social" };
  }
  if (step) {
    return { channel, ...steps[step] };
  }
  const suffix = path.slice(HEADLESS_BASE_PATH.length);
  const prefix = "/account/";
  const account = suffix.startsWith(prefix) && accountOperation(suffix.slice(prefix.length));
  if (account) {
    return {
      channel,
      action: ACCOUNT_OPERATIONS[account].action,
      method: account.startsWith("two-factor/") ? "two_factor" : undefined,
    };
  }
  const action = headless.get(suffix);
  if (action) {
    return { action, channel };
  }
  if (suffix === "/configuration") {
    return;
  }
  throw new Error("Missing IAM audit policy for a headless operation");
}

/**
 * Fastify sends both normal replies and translated errors through onSend.
 * Keep the handle on the request side of that boundary, even if a parser,
 * exception handler or serializer resumes in a different async context.
 */
export function installSecurityAudit(
  instance: FastifyInstance,
  audit: ApplicationAuthAuditService,
) {
  const pending = new WeakMap<FastifyRequest, AuditAttempt>();
  const attempted = new WeakSet<FastifyRequest>();
  instance.addHook("onSend", async (request, reply, payload) => {
    const attempt = pending.get(request);
    if (!attempt) {
      const route = request.routeOptions.url;
      if (
        !attempted.has(request) &&
        reply.statusCode >= 400 &&
        request.method !== "OPTIONS" &&
        route &&
        route !== "/internal/ops/graphql"
      ) {
        let mode: "platform" | "ops" | "application" = "platform";
        if (route.startsWith("/auth/applications/")) {
          mode = "application";
        } else if (route.startsWith("/auth/ops/") || route.startsWith("/internal/ops/")) {
          mode = "ops";
        }
        // Invalid route, parser rejection or unavailable realm. Never infer a
        // tenant from parameters, nor replace a refusal with an audit error.
        await audit.reject(mode, reply.statusCode).catch(() => undefined);
      }
      return payload;
    }
    pending.delete(request);
    try {
      await attempt.finish(reply.statusCode);
      return payload;
    } catch {
      // Withhold credentials even when the provider already selected a 5xx status.
      for (const header of [
        "location",
        "set-cookie",
        "set-auth-token",
        "set-auth-jwt",
        "content-length",
        "content-encoding",
      ]) {
        reply.removeHeader(header);
      }
      reply.code(503).header("cache-control", "no-store").type("application/json");
      return JSON.stringify({ error: "temporarily_unavailable" });
    }
  });

  return async function run<T>(
    request: FastifyRequest,
    runtime: Pick<AuthRealmRuntime, "realm" | "secretKeyVersion">,
    intent: AuditDetails | undefined,
    dispatch: () => Promise<T>,
  ): Promise<T> {
    if (!intent) {
      return dispatch();
    }
    attempted.add(request);
    const attempt = await audit.begin(runtime.realm, runtime.secretKeyVersion, intent);
    pending.set(request, attempt);
    return attempt.run(dispatch);
  };
}

/** These platform endpoints live outside the provider's wildcard route. */
export function platformSecurityAudit(
  app: FastifyInstance,
  kernel: Pick<Kernel, "authRealms" | "applicationAuthAudit">,
) {
  const run = installSecurityAudit(app, kernel.applicationAuthAudit);
  return (
      action:
        | "operator_bootstrap"
        | "operator_admission"
        | "operator_invitation_accept"
        | "email_verify"
        | "email_verification_resend",
      handler: (
        request: FastifyRequest,
        reply: FastifyReply,
        runtime: Pick<AuthRealmRuntime, "realm" | "secretKeyVersion">,
      ) => Promise<unknown>,
    ) =>
    async (request: FastifyRequest, reply: FastifyReply) => {
      const operator = action === "operator_admission";
      let entered = false;
      try {
        const runtime = await kernel.authRealms.resolve({
          kind: "platform",
          mode: operator ? "OPERATOR" : undefined,
        });
        return await run(
          request,
          runtime,
          { action, channel: operator ? "ops" : "platform" },
          () => {
            entered = true;
            return handler(request, reply, runtime);
          },
        );
      } catch (error) {
        if (entered) {
          throw error;
        }
        reply.header("retry-after", "1");
        return reply
          .header("cache-control", "no-store")
          .code(503)
          .send({ error: "temporarily_unavailable" });
      }
    };
}

export function installAuditHealth(
  app: FastifyInstance,
  audit: Pick<ApplicationAuthAuditService, "assertReady">,
) {
  app.get("/healthz", async (_request, reply) => {
    try {
      await audit.assertReady();
      return reply.send({ status: "ok", service: "iam" });
    } catch {
      return reply.code(503).send({ status: "unavailable", service: "iam" });
    }
  });
}
