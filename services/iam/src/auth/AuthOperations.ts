import { realmCookiePrefix } from "./AuthScope.js";
import type { ApplicationAuthProviderName } from "./applicationSocialProviders.js";
import type { AuthRealmRuntime } from "./AuthRealmFactory.js";
import { authStepSchema, isAuthStepEnabled, type AuthStep } from "./authMethods.js";
import type { Repository } from "../repositories/Repository.js";
import type {
  ApplicationAuthAuditService,
  ApplicationAuthAuditAction,
  ApplicationAuthAuditChannel,
  ApplicationAuthAuditMethod,
  ApplicationAuthAuditReasonCategory,
} from "../services/ApplicationAuthAuditService.js";
import {
  ApplicationAuthRateLimitError,
  type ApplicationAuthRateLimiter,
} from "../services/ApplicationAuthRateLimiter.js";
import type { ApplicationAuthSecretService } from "../services/ApplicationAuthSecretService.js";

interface AuthServices {
  applicationAuthRateLimiter: ApplicationAuthRateLimiter;
  applicationAuthSecrets: ApplicationAuthSecretService;
  applicationAuthAudit: ApplicationAuthAuditService;
  repository: Pick<Repository, "applicationUser">;
}

export interface AuthOperationContext {
  runtime: AuthRealmRuntime;
  channel: ApplicationAuthAuditChannel;
  headers: Headers;
  ip: string;
  requestId: string;
  clientId?: string;
}

interface AuthTransition<T> {
  current: T;
  callbackURL?: string;
  oauthQuery?: string;
  factorCookie?: string | null;
  acceptRedirect?: (url: string, response: Response) => Promise<void>;
}

export type AuthStepResult =
  | { status: "begin_enrollment"; sessionToken: string }
  | { status: "confirm_enrollment"; sessionId: string; code: string }
  | { status: "two_factor_required"; cookie: string }
  | { status: "redirect"; target: string; response: Response }
  | {
      status:
        | "verification_required"
        | "sign_in_required"
        | "otp_sent"
        | "reset_link_sent"
        | "verification_sent"
        | "password_reset";
    }
  | {
      status:
        | "transaction_expired"
        | "invalid_credentials"
        | "user_exists"
        | "invalid_request"
        | "invalid_token"
        | "delivery_unavailable"
        | "temporarily_unavailable";
    }
  | { status: "rate_limited"; retryAfterSeconds: number };

interface AuditStep {
  provider?: ApplicationAuthProviderName;
  actorId?: string;
  action: ApplicationAuthAuditAction;
  method: ApplicationAuthAuditMethod;
}
export const steps = {
  "two-factor/verify": { action: "sign_in", method: "two_factor" },
  "password/sign-in": { action: "sign_in", method: "password" },
  "password/sign-up": { action: "sign_up", method: "password" },
  "phone-otp/send": { action: "otp_request", method: "phone_otp" },
  "phone-otp/verify": { action: "sign_in", method: "phone_otp" },
  "email-otp/send": { action: "otp_request", method: "email_otp" },
  "email-otp/verify": { action: "sign_in", method: "email_otp" },
  "password/forgot": { action: "password_reset_request", method: "password" },
  "password/reset": { action: "password_reset", method: "password" },
  "email-verification/resend": { action: "email_verification_resend", method: "password" },
} as const satisfies Record<AuthStep["kind"], AuditStep>;

export function callAuthProvider(
  runtime: AuthRealmRuntime,
  headers: Headers,
  path: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const requestHeaders = new Headers(headers);
  requestHeaders.set("content-type", "application/json; charset=utf-8");
  const request = new Request(`${runtime.issuer}${path}`, {
    method: "POST",
    headers: requestHeaders,
    body: JSON.stringify(body),
    redirect: "manual",
  });
  return runtime.auth.proofs.handle(path, request, () => runtime.auth.handler(request));
}

/** Channels bind a transaction after validation and limits, and validate their own allowed return targets. */
export class AuthOperations {
  constructor(private readonly services: AuthServices) {}

  async execute<T>(
    ctx: AuthOperationContext,
    kind: AuthStep["kind"],
    fields: Record<string, unknown>,
    begin: (step: AuditStep) => Promise<AuthTransition<T>>,
  ): Promise<
    | { status: "disabled" }
    | { status: "invalid_input" }
    | { status: "executed"; current: T; result: AuthStepResult }
  > {
    const { policy } = ctx.runtime;
    const audit = steps[kind];
    if (!isAuthStepEnabled(policy, kind)) {
      await this.record(
        ctx,
        audit,
        "failure",
        kind === "password/sign-up" ? "registration_disabled" : "provider_disabled",
      );
      return { status: "disabled" };
    }
    const parsed = authStepSchema(policy).safeParse({ ...fields, kind });
    if (!parsed.success || Object.hasOwn(fields, "kind")) {
      await this.record(ctx, audit, "failure", "invalid_request");
      return { status: "invalid_input" };
    }
    const step = parsed.data;
    try {
      await this.limit(ctx, step);
    } catch (error) {
      if (error instanceof ApplicationAuthRateLimitError) {
        await this.record(ctx, audit, "failure", "rate_limited");
      }
      throw error;
    }
    const transition = await begin(audit);
    const result = await this.perform(ctx, step, transition);
    return { status: "executed", current: transition.current, result };
  }

  private async perform<T>(
    ctx: AuthOperationContext,
    step: AuthStep,
    transition: AuthTransition<T>,
  ): Promise<AuthStepResult> {
    const audit: AuditStep =
      step.kind === "two-factor/verify" && step.method !== "totp"
        ? { action: "factor_recovery", method: "two_factor" }
        : steps[step.kind];
    const finish = async (
      result: AuthStepResult,
      reason: ApplicationAuthAuditReasonCategory = "success",
      success = reason === "success",
    ) => {
      await this.record(ctx, audit, success ? "success" : "failure", reason);
      return result;
    };
    if (await this.blocked(ctx, step)) {
      return finish({ status: "invalid_credentials" }, "user_blocked");
    }
    // The setup reference comes from the encrypted, rotated transaction.
    // Never pass a setup session to the login challenge endpoint or OAuth.
    if (step.kind === "two-factor/verify" && transition.factorCookie?.startsWith("setup:")) {
      if (!ctx.runtime.policy.requireMfa || ctx.runtime.realm.kind !== "platform") {
        return finish({ status: "transaction_expired" }, "transaction_expired");
      }
      if (step.method !== "totp") {
        return finish({ status: "invalid_credentials" }, "invalid_credentials");
      }
      return {
        status: "confirm_enrollment",
        sessionId: transition.factorCookie.slice(6),
        code: step.code,
      };
    }
    const { path, body } = providerRequest(step, transition);
    const started = Date.now();
    let response: Response;
    try {
      const headers = new Headers(ctx.headers);
      if (step.kind === "two-factor/verify") {
        if (!transition.factorCookie) {
          return finish({ status: "transaction_expired" }, "transaction_expired");
        }
        headers.set("cookie", transition.factorCookie);
      }
      response = await callAuthProvider(ctx.runtime, headers, path, body);
    } catch {
      response = new Response(null, { status: 503 });
    }
    if (
      audit.action === "otp_request" ||
      step.kind === "password/forgot" ||
      step.kind === "email-verification/resend"
    ) {
      const remaining = 250 - (Date.now() - started);
      if (remaining > 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, remaining));
      }
    }
    if (response.status === 429) {
      const seconds = Number(response.headers.get("retry-after"));
      const locked =
        step.kind === "two-factor/verify" &&
        (await readBetterAuthErrorCode(response)) === "ACCOUNT_TEMPORARILY_LOCKED";
      const fallback = locked ? 900 : 60;
      return finish(
        {
          status: "rate_limited",
          retryAfterSeconds:
            Number.isInteger(seconds) && seconds > 0 && seconds < 1_000_000 ? seconds : fallback,
        },
        "rate_limited",
      );
    }
    if (step.kind === "password/forgot" || step.kind === "email-verification/resend") {
      // Only a known account gets mail. Even a failed delivery must have the generic public outcome.
      return finish(
        { status: step.kind === "password/forgot" ? "reset_link_sent" : "verification_sent" },
        response.ok ? "success" : "delivery_unavailable",
      );
    }
    if (audit.action === "otp_request") {
      return response.ok
        ? finish({ status: "otp_sent" })
        : finish({ status: "delivery_unavailable" }, "delivery_unavailable");
    }
    if (response.status >= 500) {
      return finish({ status: "temporarily_unavailable" }, "unknown");
    }
    if (step.kind === "password/reset") {
      if (response.ok) {
        return finish({ status: "password_reset" });
      }
      const code = await readBetterAuthErrorCode(response);
      return finish(
        {
          status:
            code === "PASSWORD_TOO_SHORT" || code === "PASSWORD_TOO_LONG"
              ? "invalid_request"
              : "invalid_token",
        },
        "invalid_request",
      );
    }
    if (step.kind === "password/sign-in" && ctx.runtime.realm.kind === "platform" && response.ok) {
      const result = await response
        .clone()
        .json()
        .catch(() => null);
      if (result?.twoFactorRedirect === true) {
        const name = realmCookiePrefix(ctx.runtime.realm) + ".two_factor=";
        const cookie = response.headers
          .getSetCookie()
          .map((header) => header.split(";", 1)[0]!)
          .find((pair) => pair.startsWith(name) || pair.startsWith("__Secure-" + name));
        if (!cookie) {
          return finish({ status: "temporarily_unavailable" }, "unknown");
        }
        await this.record(
          ctx,
          { action: "factor_challenge", method: "password" },
          "success",
          "verification_required",
        );
        return { status: "two_factor_required", cookie };
      }
      if (ctx.runtime.policy.requireMfa) {
        if (typeof result?.token !== "string" || !result.token) {
          return finish({ status: "temporarily_unavailable" }, "unknown");
        }
        return { status: "begin_enrollment", sessionToken: result.token };
      }
    }
    const target = await readBetterAuthRedirect(response);
    if (target) {
      if (!transition.acceptRedirect) {
        return finish({ status: "temporarily_unavailable" }, "unknown");
      }
      try {
        await transition.acceptRedirect(target, response);
      } catch (error) {
        // The authorization was not accepted. Never reuse the browser's inbound
        // cookie here. Only close a session created by this provider response.
        const cookie = response.headers
          .getSetCookie()
          .map((value) => value.split(";", 1)[0]!.trim())
          .filter((pair) => pair.includes("="))
          .join("; ");
        if (cookie) {
          const headers = new Headers(ctx.headers);
          headers.set("cookie", cookie);
          const logout = await callAuthProvider(ctx.runtime, headers, "/sign-out", {});
          if (!logout.ok) {
            throw new Error("Unclaimed session could not be closed", { cause: error });
          }
        }
        throw error;
      }
      return finish({ status: "redirect", target, response });
    }
    const code = await readBetterAuthErrorCode(response);
    if (
      step.kind === "two-factor/verify" &&
      (code === "INVALID_TWO_FACTOR_COOKIE" || code === "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE")
    ) {
      return finish({ status: "transaction_expired" }, "transaction_expired");
    }
    if (step.kind === "password/sign-up") {
      if (response.ok) {
        return ctx.runtime.policy.emailVerificationRequired
          ? finish({ status: "verification_required" }, "verification_required", true)
          : finish({ status: "sign_in_required" });
      }
      if (response.status === 422 && code?.startsWith("USER_ALREADY_EXISTS")) {
        return finish({ status: "user_exists" }, "user_exists");
      }
      return finish({ status: "invalid_request" }, "invalid_request");
    }
    if (step.kind === "password/sign-in") {
      if (response.status === 403 && code === "EMAIL_NOT_VERIFIED") {
        return finish({ status: "verification_required" }, "verification_required");
      }
      await this.services.applicationAuthRateLimiter.recordPasswordSignInIdentityFailure({
        ...this.limitScope(ctx),
        normalizedEmail: step.email,
      });
    }
    return finish({ status: "invalid_credentials" }, "invalid_credentials");
  }

  private async blocked(ctx: AuthOperationContext, step: AuthStep): Promise<boolean> {
    const { realm } = ctx.runtime;
    if (
      realm.kind !== "application" ||
      (step.kind !== "email-otp/verify" && step.kind !== "phone-otp/verify")
    ) {
      return false;
    }
    const users = this.services.repository.applicationUser.forApplication(realm.applicationId);
    const user =
      step.kind === "email-otp/verify"
        ? await users.findByEmail(step.email)
        : await users.findByPhoneNumber(step.phoneNumber);
    return user?.status === "blocked";
  }

  async limitSocial(
    ctx: AuthOperationContext,
    event:
      | { action: "sign_in"; provider: ApplicationAuthProviderName }
      | { action: "account_link"; provider: ApplicationAuthProviderName; actorId: string },
  ) {
    try {
      await this.services.applicationAuthRateLimiter.assertSocialStart(this.limitScope(ctx));
    } catch (error) {
      if (error instanceof ApplicationAuthRateLimitError) {
        await this.record(ctx, { ...event, method: "social" }, "failure", "rate_limited");
      }
      throw error;
    }
  }

  private limitScope({ runtime, ip }: AuthOperationContext) {
    return {
      realmId: runtime.realm.id,
      ip,
      secret: this.services.applicationAuthSecrets.derivePurposeSecret(
        runtime.realm,
        runtime.secretKeyVersion,
        "rate-limit",
      ),
    };
  }

  private async limit(ctx: AuthOperationContext, step: AuthStep): Promise<void> {
    const limiter = this.services.applicationAuthRateLimiter;
    const scope = this.limitScope(ctx);
    switch (step.kind) {
      case "password/sign-in":
        await limiter.assertPasswordSignIn({ ...scope, normalizedEmail: step.email });
        return limiter.assertPasswordSignInIdentityAvailable({
          ...scope,
          normalizedEmail: step.email,
        });
      case "password/sign-up":
        await limiter.assertPasswordSignUp({ ...scope, normalizedEmail: step.email });
        return limiter.assertPasswordSignUpIdentity({ ...scope, normalizedEmail: step.email });
      case "email-otp/send":
        await limiter.assertEmailOtpRequest({ ...scope, normalizedEmail: step.email });
        return limiter.assertOtpRequestIdentity({
          ...scope,
          channel: "email",
          identity: step.email,
        });
      case "phone-otp/send":
        await limiter.assertPhoneOtpRequest({ ...scope, phoneNumber: step.phoneNumber });
        return limiter.assertOtpRequestIdentity({
          ...scope,
          channel: "phone",
          identity: step.phoneNumber,
        });
      case "email-otp/verify":
        return limiter.assertEmailOtpVerify({
          ...scope,
          verificationId: step.email,
        });
      case "phone-otp/verify":
        return limiter.assertPhoneOtpVerify({ ...scope, phoneNumber: step.phoneNumber });
      case "password/forgot":
        return limiter.assertPasswordReset({ ...scope, normalizedEmail: step.email });
      case "email-verification/resend":
        return limiter.assertEmailVerificationResend({ ...scope, normalizedEmail: step.email });
      // The provider caps attempts per challenge and per user. Headless also
      // limits the client and the number of failures on this transaction.
      case "two-factor/verify":
      case "password/reset":
        return;
    }
  }

  record(
    ctx: AuthOperationContext,
    step: AuditStep,
    outcome: "success" | "failure",
    reasonCategory: ApplicationAuthAuditReasonCategory,
  ) {
    return this.services.applicationAuthAudit.record({
      ...step,
      realm: ctx.runtime.realm,
      secretKeyVersion: ctx.runtime.secretKeyVersion,
      channel: ctx.channel,
      requestId: ctx.requestId,
      ...(ctx.clientId ? { clientId: ctx.clientId } : {}),
      outcome,
      reasonCategory,
    });
  }
}

function providerRequest<T>(
  step: AuthStep,
  { callbackURL, oauthQuery }: AuthTransition<T>,
): { path: string; body: Record<string, unknown> } {
  const oauth = { oauth_query: oauthQuery };
  switch (step.kind) {
    case "two-factor/verify":
      return {
        path: step.method === "totp" ? "/two-factor/verify-totp" : "/two-factor/verify-backup-code",
        body: { ...oauth, code: step.code },
      };
    case "password/sign-in":
      return {
        path: "/sign-in/email",
        body: {
          ...oauth,
          email: step.email,
          password: step.password,
          rememberMe: true,
          callbackURL,
        },
      };
    case "password/sign-up": {
      const { email, password, firstName, lastName } = step;
      return {
        path: "/sign-up/email",
        body: {
          ...oauth,
          name: [firstName, lastName].filter(Boolean).join(" "),
          email,
          password,
          firstName,
          lastName,
          rememberMe: true,
          callbackURL,
        },
      };
    }
    case "email-otp/send":
      return {
        path: "/email-otp/send-verification-otp",
        body: { email: step.email, type: "sign-in" },
      };
    case "email-otp/verify":
      return { path: "/sign-in/email-otp", body: { ...oauth, email: step.email, otp: step.otp } };
    case "phone-otp/send":
      return { path: "/phone-number/send-otp", body: { phoneNumber: step.phoneNumber } };
    case "phone-otp/verify":
      return {
        path: "/phone-number/verify",
        body: { ...oauth, phoneNumber: step.phoneNumber, code: step.code },
      };
    case "password/forgot":
      return {
        path: "/request-password-reset",
        body: { email: step.email, redirectTo: callbackURL },
      };
    case "password/reset":
      return { path: "/reset-password", body: { token: step.token, newPassword: step.password } };
    case "email-verification/resend":
      return { path: "/send-verification-email", body: { email: step.email, callbackURL } };
  }
}

/** Read `Location` or the JSON `{ redirect: true, url }` form of a Better Auth redirect. */
export async function readBetterAuthRedirect(response: Response): Promise<string | null> {
  const location = response.headers.get("location");
  if (location && response.status >= 300 && response.status < 400) {
    return location;
  }
  if (!response.ok) {
    return null;
  }
  try {
    const value = (await response.clone().json()) as { redirect?: unknown; url?: unknown } | null;
    return value?.redirect === true && typeof value.url === "string" ? value.url : null;
  } catch {
    return null;
  }
}

export async function readBetterAuthErrorCode(response: Response): Promise<string | null> {
  try {
    const value = (await response.clone().json()) as { code?: unknown; error?: { code?: unknown } };
    if (typeof value.code === "string") {
      return value.code;
    }
    return typeof value.error?.code === "string" ? value.error.code : null;
  } catch {
    return null;
  }
}
