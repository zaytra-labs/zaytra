import {
  AccountError,
  accountOperation,
  insufficientScope,
  ACCOUNT_OPERATIONS,
} from "../../../../auth/accountCommands.js";
import type { AccountScope } from "../../../../auth/applicationOAuthPolicy.js";
import type { ActiveApplicationTokenValidationResult } from "../../../../services/ApplicationTokenValidationService.js";
import { executeAccount } from "../account.js";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { authPayloadContext } from "../../../../services/ApplicationAuthKeyring.js";
import { sessionCookie } from "../../../../auth/providerSession.js";
import { isIP } from "node:net";
import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AuthRealmRuntime } from "../../../../auth/AuthRealmFactory.js";
import {
  HEADLESS_BASE_PATH,
  HEADLESS_EMAIL_VERIFICATION_LINK_PATH,
  HEADLESS_PASSWORD_RESET_LINK_PATH,
} from "../../../../auth/applicationAuthRouteManifest.js";
import {
  APPLICATION_EMAIL_VERIFICATION_TOKEN_TTL_SECONDS,
  APPLICATION_PASSWORD_RESET_TOKEN_TTL_SECONDS,
  isFreshApplicationSession,
} from "../../../../auth/applicationAuthSessionPolicy.js";
import {
  parseApplicationAuthProviderName,
  type ApplicationAuthProviderName,
} from "../../../../auth/applicationSocialProviders.js";
import type { Kernel } from "../../../../kernel/Kernel.js";
import type { ApplicationHeadlessSession } from "../../../../repositories/ApplicationAuthorizationContextRepository.js";
import {
  identifyAuthClient,
  rejectAuthAttempt,
} from "../../../../services/ApplicationAuthAuditService.js";
import type {
  ApplicationAuthAuditAction,
  ApplicationAuthAuditMethod,
  ApplicationAuthAuditReasonCategory,
} from "../../../../services/ApplicationAuthAuditService.js";
import {
  AuthOperations,
  readBetterAuthRedirect,
  type AuthOperationContext,
} from "../../../../auth/AuthOperations.js";
import { OTP } from "../../../../auth/authMethods.js";
export { readBetterAuthRedirect };
import { ApplicationAuthRateLimitError } from "../../../../services/ApplicationAuthRateLimiter.js";
import {
  ApplicationOAuthClientAuthenticator,
  type AuthenticatedApplicationOAuthClient,
} from "../../../../services/ApplicationOAuthClientAuthenticator.js";
import {
  ApplicationAuthRequestError,
  parseJsonBody,
  parseRawSearchParams,
  sendApplicationAuthFetchResponse,
  validateApplicationAuthRequestBody,
  type RawApplicationAuthRequest,
} from "../rawRequestBridge.js";
import {
  beginSocialRedirect,
  linkDenial,
  listConnections,
  socialProviderEnabled,
  unlinkConnection,
} from "../../../../auth/socialOperations.js";
import {
  ACCOUNT_LINK_RETURN_TTL_SECONDS,
  accountLinkReturnCookie,
} from "./accountLinkReturnCookie.js";
import {
  isApplicationAuthRouteAllowed,
  parseHeadlessTransactionPath,
  type HeadlessTransactionStep,
} from "../routeManifest.js";
import {
  ApplicationAuthorizationContextService,
  ApplicationHeadlessTransactionExpiredError,
  HEADLESS_TRANSACTION_TTL_SECONDS,
  type ActiveApplicationAuthorizationContext,
} from "./ApplicationAuthorizationContextService.js";

const END_USER_IP_HEADER = "zaytra-end-user-ip";
const END_USER_AGENT_HEADER = "zaytra-end-user-agent";
const OTP_RESEND_AFTER_SECONDS = 60;
const SOCIAL_LAUNCH_TTL_SECONDS = 60;
const SOCIAL_ERROR_TTL_SECONDS = 10 * 60;
const ACCOUNT_LINK_LAUNCH_TTL_SECONDS = 60;
/**
 * Signed client application links outlive the email token they carry: an expired
 * token still reaches the client application page as `error=invalid_token`.
 */
const CLIENT_LINK_GRACE_SECONDS = 7 * 24 * 60 * 60;
const END_USER_ACCESS_TOKEN_HEADER = "zaytra-end-user-access-token";
/** Client application page URIs are stored and redirected to with this limit. */
const CLIENT_PAGE_URI_MAX_LENGTH = 2048;

/** Emails whose link passes through a signed headless link to a client application page. */
type ClientLinkPurpose = "headless-password-reset" | "headless-email-verification";

/**
 * JSON error of the headless API. `transactionId` is set for failures that
 * happen after the step rotated its transaction, so the caller can retry.
 */
export class ApplicationHeadlessError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly oauthError: string,
    message: string,
    public readonly transactionId?: string,
    public readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "ApplicationHeadlessError";
  }
}

// These fields stay fixed across transaction ID rotation and retries.
function factorContext({ context }: ActiveApplicationAuthorizationContext) {
  return authPayloadContext(
    "two-factor",
    context.realmId,
    JSON.stringify([
      context.clientId,
      context.nonce,
      context.codeChallenge,
      context.startedAt.toISOString(),
    ]),
  );
}

interface EndUser {
  ip: string;
  userAgent: string | null;
}

interface HeadlessInput {
  request: FastifyRequest;
  reply: FastifyReply;
  raw: RawApplicationAuthRequest;
  normalizedPath: string;
  runtime: AuthRealmRuntime;
  publicBaseUrl: string;
}

interface AuthenticatedHeadlessInput extends HeadlessInput {
  client: AuthenticatedApplicationOAuthClient;
  endUser: EndUser;
}

type HeadlessStepResponse =
  | {
      status: "two_factor_setup_required";
      transaction_id: string;
      totpURI: string;
      backupCodes: string[];
    }
  | { status: "two_factor_required"; transaction_id: string }
  | { status: "completed"; code: string; state: string; iss: string }
  | {
      status: "otp_sent";
      channel: "email" | "phone";
      resend_after: number;
      expires_in: number;
      transaction_id: string;
    }
  | {
      status: "verification_required";
      channel: "email";
      method: "otp" | "link";
      transaction_id: string;
    }
  | { status: "sign_in_required"; transaction_id: string }
  | { status: "reset_link_sent"; transaction_id: string }
  | { status: "verification_sent"; transaction_id: string }
  | { status: "redirect"; url: string };

/** Public outcome codes of an account connection, returned to the client application page. */
type AccountConnectionError =
  | "access_denied"
  | "email_mismatch"
  | "account_conflict"
  | "reauthentication_required"
  | "linking_failed";

/** Signed-in user of an account connection request. */
interface HeadlessEndUserSession {
  grant: ActiveApplicationTokenValidationResult;
  userId: string;
  session: ApplicationHeadlessSession;
  fresh: boolean;
}

const transactionStartSchema = z
  .object({
    redirect_uri: z.string().min(1).max(2048),
    scope: z.string().min(1).max(2048),
    resource: z.string().min(1).max(2048).optional(),
    state: z.string().min(16).max(2048),
    nonce: z.string().min(16).max(2048),
    code_challenge: z.string().min(43).max(128),
    code_challenge_method: z.literal("S256"),
  })
  .strict();

const clientPageUriSchema = z.string().min(1).max(CLIENT_PAGE_URI_MAX_LENGTH);
const socialStartSchema = z
  .object({ provider: z.string().min(1).max(64), verify_uri: clientPageUriSchema.optional() })
  .strict();
const accountLinkSchema = z
  .object({ provider: z.string().min(1).max(64), return_uri: clientPageUriSchema })
  .strict();
const accountUnlinkSchema = z.object({ provider: z.string().min(1).max(64) }).strict();
const logoutSchema = z
  .object({
    refresh_token: z
      .string()
      .min(1)
      .max(16 * 1024)
      .optional(),
    id_token_hint: z
      .string()
      .min(1)
      .max(16 * 1024)
      .optional(),
  })
  .strict()
  .refine((value) => value.refresh_token !== undefined || value.id_token_hint !== undefined, {
    message: "refresh_token or id_token_hint is required",
  });

/**
 * Headless sign-in API for first-party confidential clients (`/headless/v1/*`).
 *
 * The caller is the client application server (BFF), authenticated with
 * `client_secret_basic` on every request. State lives in a server-side
 * transaction (an `application_authorization_context` row with
 * `channel = headless`) that rotates on every step. Sign-in ends with an
 * authorization code issued by Better Auth in-process; tokens are obtained on
 * the regular `/oauth2/token` endpoint. Better Auth session cookies never
 * leave IAM.
 */
export class ApplicationAuthHeadlessController {
  private readonly contexts: ApplicationAuthorizationContextService;
  private readonly authenticator: ApplicationOAuthClientAuthenticator;

  private readonly operations: AuthOperations;
  constructor(private readonly kernel: Kernel) {
    this.operations = new AuthOperations(kernel);
    this.contexts = new ApplicationAuthorizationContextService(
      kernel.repository.applicationAuthorizationContext,
      kernel.repository.applicationOAuthClient,
      kernel.applicationAuthSecrets,
    );
    this.authenticator = new ApplicationOAuthClientAuthenticator(
      kernel.repository.applicationOAuthClient,
    );
  }

  async handle(input: HeadlessInput): Promise<void> {
    if (input.request.method !== "GET" && input.request.method !== "POST") {
      throw notFound();
    }
    if (
      !isApplicationAuthRouteAllowed(
        input.runtime.routeManifest,
        input.request.method,
        input.normalizedPath,
      )
    ) {
      throw notFound();
    }
    validateApplicationAuthRequestBody({
      method: input.request.method,
      normalizedPath: input.normalizedPath,
      socialCallback: false,
      raw: input.raw,
      contentEncoding: input.request.headers["content-encoding"],
    });
    input.reply.header("x-request-id", String(input.request.id));

    // Browser navigations: the one-time ticket/reference is the credential.
    if (input.request.method === "GET" && BROWSER_NAVIGATION_PATHS.has(input.normalizedPath)) {
      await this.kernel.applicationAuthRateLimiter.assertSocialNavigation({
        realmId: input.runtime.realm.id,
        ip: input.request.ip,
        secret: this.rateLimitSecret(input.runtime),
      });
    }
    if (input.request.method === "GET" && input.normalizedPath === socialPath("launch")) {
      await this.socialLaunch(input);
      return;
    }
    if (input.request.method === "GET" && input.normalizedPath === socialPath("error")) {
      await this.socialError(input);
      return;
    }
    if (
      input.request.method === "GET" &&
      input.normalizedPath === HEADLESS_PASSWORD_RESET_LINK_PATH
    ) {
      await this.passwordResetLink(input);
      return;
    }
    if (
      input.request.method === "GET" &&
      input.normalizedPath === HEADLESS_EMAIL_VERIFICATION_LINK_PATH
    ) {
      await this.emailVerificationLink(input);
      return;
    }
    if (input.request.method === "GET" && input.normalizedPath === accountPath("launch")) {
      await this.accountConnectionLaunch(input);
      return;
    }
    if (input.request.method === "GET" && input.normalizedPath === accountPath("return")) {
      await this.accountConnectionReturn(input);
      return;
    }

    try {
      // Server-to-server API: browsers are not allowed to call it directly.
      if (input.request.headers.origin !== undefined) {
        throw new ApplicationHeadlessError(
          403,
          "access_denied",
          "Headless authentication is a server-to-server API",
        );
      }
      const client = await this.authenticateClient(input);
      identifyAuthClient(client.credentials.clientId);
      const endUser = readEndUser(input.request);
      await this.kernel.applicationAuthRateLimiter.assertHeadlessClient({
        realmId: input.runtime.realm.id,
        clientId: client.credentials.clientId,
        secret: this.rateLimitSecret(input.runtime),
      });
      await this.dispatch({ ...input, client, endUser });
    } catch (error) {
      await sendHeadlessError(input, error);
    }
  }

  private async dispatch(input: AuthenticatedHeadlessInput): Promise<void> {
    const { normalizedPath } = input;
    if (
      input.request.method === "GET" &&
      normalizedPath === `${HEADLESS_BASE_PATH}/configuration`
    ) {
      await this.configuration(input);
      return;
    }
    const prefix = `${HEADLESS_BASE_PATH}/account/`;
    const operation = normalizedPath.startsWith(prefix)
      ? accountOperation(normalizedPath.slice(prefix.length))
      : undefined;
    if (operation) {
      const { grant, session } = await this.authenticateEndUserSession(
        input,
        ACCOUNT_OPERATIONS[operation].scope,
      );
      const response = await executeAccount(
        this.kernel,
        input.runtime,
        String(input.request.id),
        { channel: "headless", grant },
        operation,
        operation === "sessions" ? {} : readJsonBody(input.raw),
        session,
        this.operationContext(input).headers,
      );
      await sendJson(input.reply, 200, response);
      return;
    }
    if (input.request.method === "GET" && normalizedPath === accountPath()) {
      await this.accountConnections(input);
      return;
    }
    if (input.request.method !== "POST") {
      throw notFound();
    }
    if (normalizedPath === `${HEADLESS_BASE_PATH}/password/reset`) {
      await this.passwordReset(input);
      return;
    }
    if (normalizedPath === accountPath("link")) {
      await this.accountConnectionLink(input);
      return;
    }
    if (normalizedPath === accountPath("unlink")) {
      await this.accountConnectionUnlink(input);
      return;
    }
    if (normalizedPath === `${HEADLESS_BASE_PATH}/transactions`) {
      await this.startTransaction(input);
      return;
    }
    if (normalizedPath === `${HEADLESS_BASE_PATH}/logout`) {
      await this.logout(input);
      return;
    }
    const step = parseHeadlessTransactionPath(normalizedPath);
    if (!step) {
      throw notFound();
    }
    const response = await this.runStep(input, step.step, step.transactionId);
    await sendJson(input.reply, 200, response);
  }

  private async runStep(
    input: AuthenticatedHeadlessInput,
    step: HeadlessTransactionStep,
    transactionId: string,
  ): Promise<HeadlessStepResponse> {
    const body = readJsonBody(input.raw);
    if (step === "social/start") {
      return this.socialStart(input, transactionId, parseBody(socialStartSchema, body));
    }
    let verifyUri: string | undefined;
    let resetUri: string | undefined;
    if (
      step === "password/sign-in" ||
      step === "password/sign-up" ||
      step === "email-verification/resend"
    ) {
      verifyUri = parseBody(clientPageUriSchema.optional(), body.verify_uri);
      delete body.verify_uri;
    }
    if (step === "password/forgot") {
      resetUri = parseBody(clientPageUriSchema, body.reset_uri);
      delete body.reset_uri;
    }
    let completed: HeadlessStepResponse | undefined;
    const execution = await this.operations.execute(
      this.operationContext(input),
      step,
      body,
      async ({ action, method }) => {
        const rotated = await this.rotate(input, transactionId, action, method);
        let callbackURL: string | undefined;
        if (resetUri) {
          callbackURL = await this.resetCallbackUrl(input, rotated, resetUri);
        } else if (step.startsWith("password/") || step === "email-verification/resend") {
          callbackURL = await this.emailVerificationCallbackUrl(input, rotated, verifyUri);
        }
        const factorCookie =
          step === "two-factor/verify" && rotated.context.twoFactorCookie
            ? this.kernel.applicationAuthKeyring.decrypt(
                rotated.context.twoFactorCookie,
                factorContext(rotated),
              )
            : undefined;
        // Allow the provider to authorize only a real challenge when MFA is mandatory.
        const authorizing =
          (action === "sign_in" || action === "sign_up") &&
          (!input.runtime.policy.requireMfa ||
            (step === "two-factor/verify" && !!factorCookie && !factorCookie.startsWith("setup:")));
        return {
          current: rotated,
          factorCookie,
          callbackURL,
          ...(authorizing
            ? { oauthQuery: await this.contexts.buildSignedOAuthQuery(input.runtime, rotated) }
            : {}),
          acceptRedirect: async (target) => {
            completed = await this.completeRedirect(input, rotated, target, action, method);
          },
        };
      },
    );
    if (execution.status === "disabled") {
      if (step === "password/sign-up") {
        throw new ApplicationHeadlessError(400, "signup_disabled", "Password sign-up is disabled");
      }
      throw notFound();
    }
    if (execution.status === "invalid_input") {
      throw new ApplicationAuthRequestError("Request body is invalid");
    }
    const { result, current } = execution;
    const transaction_id = current.opaqueId;
    switch (result.status) {
      case "transaction_expired":
        await this.kernel.repository.applicationAuthorizationContext.consume(
          input.runtime.realm,
          transaction_id,
        );
        throw new ApplicationHeadlessTransactionExpiredError();
      case "begin_enrollment":
      case "confirm_enrollment": {
        const { runtime } = input;
        if (runtime.realm.kind !== "platform" || !runtime.policy.requireMfa) {
          throw new ApplicationHeadlessTransactionExpiredError();
        }
        const session = await this.kernel.repository.applicationAuthorizationContext.findSession(
          runtime.realm,
          result.status === "begin_enrollment"
            ? { setupToken: result.sessionToken }
            : result.sessionId,
        );
        if (!session) {
          throw new ApplicationHeadlessTransactionExpiredError();
        }
        const subject = {
          channel: "headless" as const,
          enrollment: {
            userId: session.userId,
            sessionId: session.id,
            clientId: input.client.credentials.clientId,
          },
        };
        try {
          const outcome = await executeAccount(
            this.kernel,
            runtime,
            String(input.request.id),
            subject,
            result.status === "begin_enrollment" ? "two-factor/enable" : "two-factor/confirm",
            result.status === "begin_enrollment"
              ? { password: body.password }
              : { code: result.code },
            session,
            this.operationContext(input).headers,
          );
          if (!("status" in outcome)) {
            throw temporarilyUnavailable(current);
          }
          if (outcome.status === "setup" && result.status === "begin_enrollment") {
            const bound = await this.kernel.repository.applicationAuthorizationContext.bindFactor(
              runtime.realm,
              transaction_id,
              this.kernel.applicationAuthKeyring.encrypt(
                "setup:" + session.id,
                factorContext(current),
                current.context.secretKeyVersion,
              ),
            );
            if (!bound) {
              throw new ApplicationHeadlessTransactionExpiredError();
            }
            return {
              status: "two_factor_setup_required",
              transaction_id,
              totpURI: outcome.totpURI,
              backupCodes: outcome.backupCodes,
            };
          }
          if (outcome.status === "factor_enabled" && result.status === "confirm_enrollment") {
            // The plugin's rotated setup session has been retired. Start a new
            // password challenge, with no transfer of this session into OAuth.
            return { status: "sign_in_required", transaction_id };
          }
          throw temporarilyUnavailable(current);
        } catch (error) {
          if (error instanceof AccountError && error.code === "invalid_credentials") {
            throw await this.failAttempt(
              input,
              current,
              new ApplicationHeadlessError(
                400,
                "invalid_grant",
                "Credentials are invalid",
                transaction_id,
              ),
            );
          }
          if (error instanceof ApplicationAuthRateLimitError) {
            throw slowDown(current, error.retryAfterSeconds);
          }
          throw error;
        }
      }
      case "two_factor_required": {
        const bound = await this.kernel.repository.applicationAuthorizationContext.bindFactor(
          input.runtime.realm,
          transaction_id,
          this.kernel.applicationAuthKeyring.encrypt(
            result.cookie,
            factorContext(current),
            current.context.secretKeyVersion,
          ),
        );
        if (!bound) {
          throw new ApplicationHeadlessTransactionExpiredError();
        }
        return { status: result.status, transaction_id };
      }
      case "redirect":
        if (!completed) {
          throw temporarilyUnavailable(current);
        }
        return completed;
      case "otp_sent":
        return {
          status: "otp_sent",
          channel: step === "phone-otp/send" ? "phone" : "email",
          resend_after: OTP_RESEND_AFTER_SECONDS,
          expires_in: OTP.expiresIn,
          transaction_id,
        };
      case "verification_required":
        return {
          status: "verification_required",
          channel: "email",
          method: input.runtime.policy.emailVerificationMethod,
          transaction_id,
        };
      case "sign_in_required":
      case "reset_link_sent":
      case "verification_sent":
        return { status: result.status, transaction_id };
      case "rate_limited":
        throw slowDown(current, result.retryAfterSeconds);
      case "delivery_unavailable":
        throw deliveryUnavailable(current);
      case "user_exists":
        throw await this.failAttempt(
          input,
          current,
          new ApplicationHeadlessError(
            409,
            "user_exists",
            "Account already exists",
            transaction_id,
          ),
        );
      case "invalid_request":
        throw await this.failAttempt(
          input,
          current,
          new ApplicationHeadlessError(
            400,
            "invalid_request",
            "Account could not be created",
            transaction_id,
          ),
        );
      case "invalid_credentials":
        throw await this.failAttempt(
          input,
          current,
          new ApplicationHeadlessError(
            400,
            "invalid_grant",
            "Credentials are invalid",
            transaction_id,
          ),
        );
      default:
        throw temporarilyUnavailable(current);
    }
  }

  private async configuration(input: AuthenticatedHeadlessInput): Promise<void> {
    const { runtime } = input;
    const { policy } = runtime;
    const configuration = {
      methods: policy.methods,
      requireFirstName: policy.requireFirstName,
      emailVerificationRequired: policy.emailVerificationRequired,
      emailVerificationMethod: policy.emailVerificationMethod,
      defaultLocale: runtime.defaultLocale,
      revision: runtime.configurationRevision,
    };
    // Two realms can share a revision. Delivery capabilities can change without a policy edit.
    const digest = createHash("sha256")
      .update(JSON.stringify([runtime.realm.id, configuration]))
      .digest("base64url");
    const etag = `"${digest}"`;
    input.reply.header("etag", etag);
    if (input.request.headers["if-none-match"] === etag) {
      input.reply.code(304).header("cache-control", "no-store");
      await input.reply.send();
      return;
    }
    await sendJson(input.reply, 200, configuration);
  }

  private async startTransaction(input: AuthenticatedHeadlessInput): Promise<void> {
    const body = parseBody(transactionStartSchema, readJsonBody(input.raw));
    const created = await this.contexts.createHeadless(input.runtime, {
      clientId: input.client.credentials.clientId,
      redirectUri: body.redirect_uri,
      scope: body.scope,
      ...(body.resource !== undefined ? { resource: body.resource } : {}),
      state: body.state,
      nonce: body.nonce,
      codeChallenge: body.code_challenge,
      codeChallengeMethod: body.code_challenge_method,
    });
    await this.audit(input, "transaction_start", "success", "success");
    await sendJson(input.reply, 201, {
      transaction_id: created.opaqueId,
      expires_in: HEADLESS_TRANSACTION_TTL_SECONDS,
    });
  }

  private socialVerificationRequired(
    runtime: AuthRealmRuntime,
    provider: ApplicationAuthProviderName,
  ) {
    return (
      runtime.policy.emailVerificationEnabled &&
      runtime.policy.methods.social.some((entry) => entry.provider === provider && entry.signUp)
    );
  }
  private async socialStart(
    input: AuthenticatedHeadlessInput,
    transactionId: string,
    body: z.infer<typeof socialStartSchema>,
  ): Promise<HeadlessStepResponse> {
    const provider = this.requireSocialProvider(input.runtime, body.provider);
    await this.operations.limitSocial(this.operationContext(input), {
      action: "sign_in",
      provider,
    });
    const rotated = await this.rotate(input, transactionId, "sign_in", "social");
    const verifyUri = await this.verificationPageUri(
      input,
      rotated,
      body.verify_uri,
      this.socialVerificationRequired(input.runtime, provider),
    );
    const ticket = await this.kernel.repository.applicationAuthorizationContext.createSocialTicket(
      input.runtime.realm,
      {
        contextId: rotated.context.id,
        kind: "launch",
        provider,
        verifyUri,
        ttlSeconds: SOCIAL_LAUNCH_TTL_SECONDS,
      },
    );
    const url = new URL(`${input.runtime.issuer}${socialPath("launch")}`);
    url.searchParams.set("ticket", ticket);
    return { status: "redirect", url: url.toString() };
  }

  /**
   * Top-level browser navigation that starts the provider redirect. The
   * ticket and its transaction are consumed atomically; the provider state
   * cookie set by Better Auth is forwarded to the browser.
   */
  private async socialLaunch(input: HeadlessInput): Promise<void> {
    const ticket = singleQueryValue(input.raw, "ticket");
    const consumed =
      await this.kernel.repository.applicationAuthorizationContext.consumeSocialTicket(
        input.runtime.realm,
        ticket,
        "launch",
      );
    if (!consumed) {
      throw expiredBrowserTicket("Authentication transaction is expired or already used");
    }
    const active: ActiveApplicationAuthorizationContext = {
      opaqueId: "",
      context: consumed.context,
    };
    const provider = this.requireSocialProvider(input.runtime, consumed.ticket.provider);
    const { verifyUri } = consumed.ticket;
    if (!verifyUri && this.socialVerificationRequired(input.runtime, provider)) {
      throw new ApplicationAuthRequestError("Verification page is required");
    }
    const errorReference =
      await this.kernel.repository.applicationAuthorizationContext.createSocialTicket(
        input.runtime.realm,
        {
          contextId: consumed.context.id,
          kind: "error",
          provider,
          ttlSeconds: SOCIAL_ERROR_TTL_SECONDS,
        },
      );
    const errorCallback = new URL(`${input.runtime.issuer}${socialPath("error")}`);
    errorCallback.searchParams.set("ref", errorReference);
    const started = await beginSocialRedirect(
      input.runtime,
      browserNavigationHeaders(input),
      provider,
      {
        action: "sign_in",
        callbackURL: verifyUri
          ? this.verificationLink(input.runtime, consumed.context.clientId, verifyUri)
          : undefined,
        errorCallbackURL: errorCallback.toString(),
        oauthQuery: await this.contexts.buildSignedOAuthQuery(input.runtime, active),
      },
    );
    if (!started.ok) {
      await this.audit(input, "sign_in", "failure", started.reason, "social");
      await this.redirectWithError(input, active, "server_error");
      return;
    }
    const { response, location } = started;
    const headers = new Headers(response.headers);
    headers.set("location", location);
    headers.delete("content-length");
    headers.delete("content-type");
    headers.set("cache-control", "no-store");
    headers.set("referrer-policy", "no-referrer");
    await sendApplicationAuthFetchResponse(
      new Response(null, { status: 303, headers }),
      input.reply,
    );
  }

  /**
   * Error callback of a headless social sign-in: returns the browser to the
   * transaction's redirect URI with a public error code.
   */
  private async socialError(input: HeadlessInput): Promise<void> {
    const query = parseRawSearchParams(input.raw.rawQuery);
    const reference = singleQueryValue(input.raw, "ref");
    const consumed =
      await this.kernel.repository.applicationAuthorizationContext.consumeSocialTicket(
        input.runtime.realm,
        reference,
        "error",
      );
    if (!consumed) {
      throw expiredBrowserTicket("Authentication transaction is expired or already used");
    }
    const errors = query.getAll("error");
    await this.audit(input, "social_return", "failure", "provider_error", "social");
    await this.redirectWithError(
      input,
      { opaqueId: "", context: consumed.context },
      mapSocialError(errors.length === 1 ? errors[0]! : null),
    );
  }

  private async redirectWithError(
    input: HeadlessInput,
    active: ActiveApplicationAuthorizationContext,
    error: "access_denied" | "account_not_linked" | "server_error",
  ): Promise<void> {
    const target = new URL(await this.contexts.resolveBoundRedirectUri(input.runtime, active));
    target.searchParams.set("error", error);
    target.searchParams.set("state", active.context.state);
    target.searchParams.set("iss", input.runtime.issuer);
    await redirectBrowser(input, target.toString());
  }

  private async resetCallbackUrl(
    input: AuthenticatedHeadlessInput,
    rotated: ActiveApplicationAuthorizationContext,
    uri: string,
  ): Promise<string> {
    const redirectUri = await this.contexts.resolveBoundRedirectUri(input.runtime, rotated);
    const resetUri = parseClientPageUri(uri, [new URL(redirectUri).origin]);
    if (!resetUri) {
      throw new ApplicationHeadlessError(
        400,
        "invalid_request",
        "Reset URI must belong to the transaction's redirect URI origin",
        rotated.opaqueId,
      );
    }
    return this.clientLinkUrl(
      input.runtime,
      input.client.credentials.clientId,
      "headless-password-reset",
      HEADLESS_PASSWORD_RESET_LINK_PATH,
      resetUri,
      APPLICATION_PASSWORD_RESET_TOKEN_TTL_SECONDS,
    );
  }

  /**
   * Validate the signed destination and its live recovery ticket separately.
   * The destination outlives the ticket so the client can explain an expired link.
   */
  private async passwordResetLink(input: HeadlessInput): Promise<void> {
    const query = parseRawSearchParams(input.raw.rawQuery);
    const refs = query.getAll("ref");
    const resetUri =
      refs.length === 1
        ? await this.verifyClientLinkRef(input.runtime, "headless-password-reset", refs[0]!)
        : null;
    if (!resetUri) {
      throw new ApplicationAuthRequestError(
        "Password reset link is invalid or expired",
        400,
        "invalid_request",
      );
    }
    const target = new URL(resetUri);
    target.searchParams.delete("token");
    target.searchParams.delete("error");
    const tokens = query.getAll("token");
    if (
      !query.has("error") &&
      tokens.length === 1 &&
      tokens[0] &&
      (await input.runtime.auth.proofs.isActiveResetLink(refs[0]!, tokens[0]))
    ) {
      target.searchParams.set("token", tokens[0]);
    } else {
      target.searchParams.set("error", "invalid_token");
      await this.audit(input, "reset_link", "failure", "invalid_request", "password");
    }
    await redirectBrowser(input, target.toString());
  }

  private async emailVerificationCallbackUrl(
    input: AuthenticatedHeadlessInput,
    rotated: ActiveApplicationAuthorizationContext,
    verifyUri: string | undefined,
  ): Promise<string | undefined> {
    const page = await this.verificationPageUri(
      input,
      rotated,
      verifyUri,
      input.runtime.policy.emailVerificationEnabled,
    );
    if (page) {
      return this.verificationLink(input.runtime, rotated.context.clientId, page);
    }
    return undefined;
  }

  private async verificationPageUri(
    input: AuthenticatedHeadlessInput,
    rotated: ActiveApplicationAuthorizationContext,
    verifyUri: string | undefined,
    required: boolean,
  ): Promise<string | undefined> {
    if (verifyUri === undefined) {
      if (required) {
        throw new ApplicationHeadlessError(
          400,
          "invalid_request",
          "verify_uri is required",
          rotated.opaqueId,
        );
      }
      return undefined;
    }
    const redirectUri = await this.contexts.resolveBoundRedirectUri(input.runtime, rotated);
    const clientPageUri = parseClientPageUri(verifyUri, [new URL(redirectUri).origin]);
    if (!clientPageUri) {
      throw new ApplicationHeadlessError(
        400,
        "invalid_request",
        "Verify URI must belong to the transaction's redirect URI origin",
        rotated.opaqueId,
      );
    }
    return clientPageUri;
  }

  private verificationLink(runtime: AuthRealmRuntime, clientId: string, page: string) {
    return this.clientLinkUrl(
      runtime,
      clientId,
      "headless-email-verification",
      HEADLESS_EMAIL_VERIFICATION_LINK_PATH,
      page,
      APPLICATION_EMAIL_VERIFICATION_TOKEN_TTL_SECONDS,
    );
  }

  /**
   * Browser navigation from the verification email, which leads here with the
   * token (see `auth.ts`). IAM verifies the token itself and forwards the
   * browser to the client application page with `email_verified=true` only when this
   * link verified the email; a used, expired or missing token gives
   * `error=invalid_token`.
   */
  private async emailVerificationLink(input: HeadlessInput): Promise<void> {
    const query = parseRawSearchParams(input.raw.rawQuery);
    const refs = query.getAll("ref");
    const verifyUri =
      refs.length === 1
        ? await this.verifyClientLinkRef(input.runtime, "headless-email-verification", refs[0]!)
        : null;
    if (!verifyUri) {
      throw new ApplicationAuthRequestError(
        "Email verification link is invalid or expired",
        400,
        "invalid_request",
      );
    }
    const target = new URL(verifyUri);
    target.searchParams.delete("email_verified");
    target.searchParams.delete("error");
    const tokens = query.getAll("token");
    if (tokens.length === 1 && tokens[0] && (await this.verifyEmailToken(input, tokens[0]))) {
      target.searchParams.set("email_verified", "true");
    } else {
      target.searchParams.set("error", "invalid_token");
      await this.audit(input, "email_verify", "failure", "invalid_request");
    }
    await redirectBrowser(input, target.toString());
  }

  /** Bind the one-use email proof to the signed client navigation. */
  private async verifyEmailToken(input: HeadlessInput, token: string): Promise<boolean> {
    try {
      const url = new URL(`${input.runtime.issuer}/verify-email`);
      url.searchParams.set("ref", parseRawSearchParams(input.raw.rawQuery).get("ref") ?? "");
      url.searchParams.set("token", token);
      const response = await input.runtime.auth.proofs.verifyEmail(url);
      return response.ok;
    } catch {
      return false;
    }
  }

  /** Sets a new password with the token of a reset link; the user then signs in again. */
  private async passwordReset(input: AuthenticatedHeadlessInput): Promise<void> {
    const execution = await this.operations.execute(
      this.operationContext(input),
      "password/reset",
      readJsonBody(input.raw),
      async () => ({ current: null }),
    );
    if (execution.status === "disabled") {
      throw notFound();
    }
    if (execution.status === "invalid_input") {
      throw new ApplicationAuthRequestError("Request body is invalid");
    }
    switch (execution.result.status) {
      case "password_reset":
        return sendJson(input.reply, 200, { status: "password_reset" });
      case "invalid_token":
        throw new ApplicationHeadlessError(
          400,
          "invalid_grant",
          "Reset token is invalid or expired",
        );
      case "invalid_request":
        throw new ApplicationHeadlessError(400, "invalid_request", "Password is invalid");
      case "rate_limited":
        throw new ApplicationAuthRateLimitError(
          429,
          execution.result.retryAfterSeconds,
          "slow_down",
        );
      default:
        throw new ApplicationHeadlessError(
          503,
          "temporarily_unavailable",
          "Password could not be reset",
        );
    }
  }

  /** Social accounts of the signed-in user, for the current realm. */
  private async accountConnections(input: AuthenticatedHeadlessInput): Promise<void> {
    const endUser = await this.authenticateEndUserSession(input, "account.connections.read");
    const providers = await this.listAccounts(input, endUser.session);
    await this.audit(input, "connections_read", "success", "success", "social", endUser.userId);
    await sendJson(input.reply, 200, {
      providers,
      reauthentication_required: !endUser.fresh,
    });
  }

  /**
   * Starts linking a provider to the signed-in user: answers a one-time launch
   * URL the browser opens; after the provider it returns to `return_uri`.
   */
  private async accountConnectionLink(input: AuthenticatedHeadlessInput): Promise<void> {
    const body = parseBody(accountLinkSchema, readJsonBody(input.raw));
    const endUser = await this.authenticateEndUserSession(input, "account.connections.write");
    const provider = this.requireSocialProvider(input.runtime, body.provider);
    const reason = linkDenial(
      input.runtime,
      provider,
      endUser.session.createdAt,
      endUser.session.emailVerified,
    );
    if (reason) {
      await this.accountAudit(input, "account_link", "failure", reason, provider, endUser.userId);
      if (reason === "session_not_fresh") {
        throw reauthenticationRequired();
      }
      if (reason === "provider_disabled") {
        throw notFound();
      }
      throw new ApplicationHeadlessError(
        403,
        "verification_required",
        "Email must be verified before a provider is linked",
      );
    }
    const returnUri = parseClientPageUri(
      body.return_uri,
      await this.clientRedirectOrigins(input.runtime, input.client.credentials.clientId),
    );
    if (!returnUri) {
      await this.accountAudit(
        input,
        "account_link",
        "failure",
        "invalid_request",
        provider,
        endUser.userId,
      );
      throw new ApplicationHeadlessError(
        400,
        "invalid_request",
        "Return URI must belong to a registered redirect URI origin",
      );
    }
    await this.operations.limitSocial(this.operationContext(input), {
      action: "account_link",
      provider,
      actorId: endUser.userId,
    });
    const ticket = await this.kernel.repository.applicationAuthorizationContext.createAccountTicket(
      input.runtime.realm,
      {
        sessionId: endUser.session.id,
        grantId: endUser.grant.tokenFamilyId,
        tokenExpiresAt: endUser.grant.expiresAt,
        userId: endUser.userId,
        clientId: input.client.credentials.clientId,
        kind: "launch",
        provider,
        returnUri,
        ttlSeconds: ACCOUNT_LINK_LAUNCH_TTL_SECONDS,
      },
    );
    const url = new URL(`${input.runtime.issuer}${accountPath("launch")}`);
    url.searchParams.set("ticket", ticket);
    await sendJson(input.reply, 200, { status: "redirect", url: url.toString() });
  }

  /**
   * Browser navigation that starts the provider redirect of an account link.
   * The ticket is consumed once; the session must still be live and fresh.
   * Better Auth's provider state cookie reaches the browser, its session
   * cookies never do.
   */
  private async accountConnectionLaunch(input: HeadlessInput): Promise<void> {
    const ticket =
      await this.kernel.repository.applicationAuthorizationContext.consumeAccountTicket(
        input.runtime.realm,
        singleQueryValue(input.raw, "ticket"),
        "launch",
      );
    if (!ticket) {
      throw expiredBrowserTicket("Account connection link is expired or already used");
    }
    const provider = parseApplicationAuthProviderName(ticket.provider);
    await this.requireAccountReturnUri(input, ticket, provider);
    const fail = async (
      error: AccountConnectionError,
      reason: ApplicationAuthAuditReasonCategory,
    ) => {
      await this.accountAudit(input, "account_link", "failure", reason, provider, ticket.userId);
      await redirectToAccountResult(input, ticket.returnUri, provider, error);
    };
    if (!socialProviderEnabled(input.runtime, provider)) {
      await fail("linking_failed", "provider_disabled");
      return;
    }
    const session = await this.kernel.repository.applicationAuthorizationContext.findSession(
      input.runtime.realm,
      ticket.sessionId,
    );
    if (!session || session.userId !== ticket.userId) {
      await fail("reauthentication_required", "session_missing");
      return;
    }
    if (!isFreshApplicationSession(session.createdAt)) {
      await fail("reauthentication_required", "session_not_fresh");
      return;
    }
    const reference =
      await this.kernel.repository.applicationAuthorizationContext.createAccountTicket(
        input.runtime.realm,
        {
          sessionId: ticket.sessionId,
          grantId: ticket.grantId,
          tokenExpiresAt: ticket.tokenExpiresAt,
          userId: ticket.userId,
          clientId: ticket.clientId,
          kind: "return",
          provider,
          returnUri: ticket.returnUri,
          ttlSeconds: ACCOUNT_LINK_RETURN_TTL_SECONDS,
        },
      );
    const callback = new URL(`${input.runtime.issuer}${accountPath("return")}`);
    callback.searchParams.set("ref", reference);
    const headers = browserNavigationHeaders(input);
    headers.set("cookie", await sessionCookie(input.runtime, session));
    const started = await beginSocialRedirect(input.runtime, headers, provider, {
      action: "account_link",
      callbackURL: callback.toString(),
      createdAt: session.createdAt,
      verified: session.emailVerified,
    });
    if (!started.ok) {
      await fail("linking_failed", started.reason);
      return;
    }
    const { response, location } = started;
    const redirect = new Headers({
      location,
      "cache-control": "no-store",
      pragma: "no-cache",
      "referrer-policy": "no-referrer",
    });
    for (const cookie of response.headers.getSetCookie()) {
      if (!isBetterAuthSessionCookie(cookie)) {
        redirect.append("set-cookie", cookie);
      }
    }
    redirect.append("set-cookie", accountLinkReturnCookie(input.runtime, reference));
    await sendApplicationAuthFetchResponse(
      new Response(null, { status: 303, headers: redirect }),
      input.reply,
    );
  }

  /** Provider callback of an account link: returns the browser to the client application page. */
  private async requireAccountReturnUri(
    input: HeadlessInput,
    ticket: { clientId: string; returnUri: string; userId: string },
    provider: ReturnType<typeof parseApplicationAuthProviderName>,
  ) {
    // The client may have been disabled or its redirect URIs changed since `link`.
    if (
      !parseClientPageUri(
        ticket.returnUri,
        await this.clientRedirectOrigins(input.runtime, ticket.clientId),
      )
    ) {
      await this.accountAudit(
        input,
        "account_link",
        "failure",
        "invalid_request",
        provider,
        ticket.userId,
      );
      throw new ApplicationAuthRequestError(
        "Account connection link is no longer valid",
        400,
        "invalid_request",
      );
    }
  }

  private async accountConnectionReturn(input: HeadlessInput): Promise<void> {
    input.reply.header("set-cookie", accountLinkReturnCookie(input.runtime, null));
    const ticket =
      await this.kernel.repository.applicationAuthorizationContext.consumeAccountTicket(
        input.runtime.realm,
        singleQueryValue(input.raw, "ref"),
        "return",
      );
    if (!ticket) {
      throw expiredBrowserTicket("Account connection link is expired or already used");
    }
    const provider = parseApplicationAuthProviderName(ticket.provider);
    await this.requireAccountReturnUri(input, ticket, provider);
    const errors = parseRawSearchParams(input.raw.rawQuery).getAll("error");
    if (errors.length > 0) {
      const error = mapAccountLinkError(errors.length === 1 ? errors[0]! : null);
      await this.accountAudit(
        input,
        "account_link",
        "failure",
        ACCOUNT_LINK_AUDIT_REASONS[error],
        provider,
        ticket.userId,
      );
      await redirectToAccountResult(input, ticket.returnUri, provider, error);
      return;
    }
    if (
      !(await this.kernel.repository.applicationAuthorizationContext.hasConnection(
        input.runtime.realm,
        ticket.userId,
        provider,
      ))
    ) {
      await this.accountAudit(
        input,
        "account_link",
        "failure",
        "linking_failed",
        provider,
        ticket.userId,
      );
      await redirectToAccountResult(input, ticket.returnUri, provider, "linking_failed");
      return;
    }
    await this.accountAudit(input, "account_link", "success", "success", provider, ticket.userId);
    await redirectToAccountResult(input, ticket.returnUri, provider, null);
  }

  /** Removes the single connection of a provider, unless it is the last way to sign in. */
  private async accountConnectionUnlink(input: AuthenticatedHeadlessInput): Promise<void> {
    const body = parseBody(accountUnlinkSchema, readJsonBody(input.raw));
    const endUser = await this.authenticateEndUserSession(input, "account.connections.write");
    // A disabled provider may still be unlinked; an unknown one is not served, as in `link`.
    let provider: ApplicationAuthProviderName;
    try {
      provider = parseApplicationAuthProviderName(body.provider);
    } catch {
      throw notFound();
    }
    const headers = await this.sessionHeaders(input, endUser.session);
    const reason = await unlinkConnection(
      input.runtime,
      headers,
      provider,
      endUser.session.createdAt,
    );
    await this.accountAudit(
      input,
      "account_unlink",
      reason === "success" ? "success" : "failure",
      reason,
      provider,
      endUser.userId,
    );
    switch (reason) {
      case "success":
        break;
      case "session_not_fresh":
        throw reauthenticationRequired();
      case "invalid_request":
        throw new ApplicationHeadlessError(400, "invalid_request", "Provider is not connected");
      case "account_conflict":
        throw new ApplicationHeadlessError(409, "account_conflict", "Provider is connected twice");
      case "last_login_method":
        throw new ApplicationHeadlessError(
          400,
          "last_login_method",
          "The last way to sign in cannot be removed",
        );
      case "unknown":
        throw new ApplicationHeadlessError(
          503,
          "temporarily_unavailable",
          "Account connection could not be removed",
        );
      default:
        throw new ApplicationHeadlessError(
          400,
          "linking_failed",
          "Account connection could not be removed",
        );
    }
    await sendJson(input.reply, 200, { status: "unlinked" });
  }

  /** Origins of an active client's registered redirect URIs; none for an inactive client. */
  private async clientRedirectOrigins(
    runtime: AuthRealmRuntime,
    clientId: string,
  ): Promise<string[]> {
    const client =
      await this.kernel.repository.applicationOAuthClient.findActiveAuthorizationClient(
        runtime.realm,
        clientId,
      );
    return (client?.redirectUris ?? []).map((uri) => new URL(uri).origin);
  }

  /**
   * The user behind `zaytra-end-user-access-token`: an active access token
   * issued to this client for the application's resource, and its live
   * Better Auth session.
   */
  private async authenticateEndUserSession(
    input: AuthenticatedHeadlessInput,
    scope: AccountScope,
  ): Promise<HeadlessEndUserSession> {
    const token = readSingleHeader(input.request.headers[END_USER_ACCESS_TOKEN_HEADER]);
    if (!token) {
      throw invalidEndUserToken();
    }
    const result = await this.kernel.applicationTokenValidation.validateAccessToken({
      token,
      realm: input.runtime.realm,
      expectedAudience: input.runtime.resource,
    });
    if (result.status === "unavailable") {
      throw new ApplicationHeadlessError(
        503,
        "temporarily_unavailable",
        "Token validation unavailable",
      );
    }
    if (result.status !== "active" || result.clientId !== input.client.credentials.clientId) {
      throw invalidEndUserToken();
    }
    if (!result.scopes.includes(scope) || !input.client.credentials.scopes.includes(scope)) {
      const operation = accountOperation(
        input.normalizedPath.slice(HEADLESS_BASE_PATH.length + "/account/".length),
      );
      let action: ApplicationAuthAuditAction;
      if (operation) {
        action = ACCOUNT_OPERATIONS[operation].action;
      } else if (input.request.method === "GET") {
        action = "connections_read";
      } else {
        action = input.normalizedPath.endsWith("/unlink") ? "account_unlink" : "account_link";
      }
      await this.audit(input, action, "failure", "insufficient_scope", undefined, result.userId);
      throw insufficientScope();
    }
    const session = await this.kernel.repository.applicationAuthorizationContext.findSession(
      input.runtime.realm,
      result.sessionId,
    );
    if (!session || session.userId !== result.userId) {
      throw invalidEndUserToken();
    }
    return {
      grant: result,
      userId: result.userId,
      session,
      fresh: isFreshApplicationSession(session.createdAt),
    };
  }

  private async listAccounts(
    input: AuthenticatedHeadlessInput,
    session: ApplicationHeadlessSession,
  ) {
    const accounts = await listConnections(
      input.runtime,
      await this.sessionHeaders(input, session),
    );
    if (!accounts) {
      throw new ApplicationHeadlessError(
        503,
        "temporarily_unavailable",
        "Account connections are unavailable",
      );
    }
    return accounts;
  }

  private async sessionHeaders(
    input: AuthenticatedHeadlessInput,
    session: ApplicationHeadlessSession,
  ) {
    return this.operationContext(input, {
      cookie: await sessionCookie(input.runtime, session),
    }).headers;
  }

  /**
   * Signed link Better Auth puts into a reset or verification email; it carries
   * the client application page and the key version it is signed with, and outlives the
   * email token by `CLIENT_LINK_GRACE_SECONDS`.
   */
  private clientLinkUrl(
    runtime: AuthRealmRuntime,
    clientId: string,
    purpose: ClientLinkPurpose,
    path: string,
    clientPageUri: string,
    ttlSeconds: number,
  ): string {
    const payload = Buffer.from(
      JSON.stringify({
        c: clientId,
        u: clientPageUri,
        v: runtime.secretKeyVersion,
        e: Math.floor(Date.now() / 1_000) + ttlSeconds + CLIENT_LINK_GRACE_SECONDS,
      }),
      "utf8",
    ).toString("base64url");
    const url = new URL(`${runtime.issuer}${path}`);
    const signature = this.clientLinkSignature(runtime, runtime.secretKeyVersion, purpose, payload);
    url.searchParams.set("ref", `${payload}.${signature}`);
    return url.toString();
  }

  private async verifyClientLinkRef(
    runtime: AuthRealmRuntime,
    purpose: ClientLinkPurpose,
    ref: string,
  ): Promise<string | null> {
    const [payload, signature, extra] = ref.split(".");
    if (!payload || !signature || extra !== undefined) {
      return null;
    }
    // A link signed before a key rotation stays valid while its key version is available.
    try {
      const value = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
        c?: unknown;
        u?: unknown;
        v?: unknown;
        e?: unknown;
      };
      if (
        typeof value.c !== "string" ||
        !value.c ||
        typeof value.u !== "string" ||
        typeof value.v !== "number" ||
        !Number.isSafeInteger(value.v) ||
        typeof value.e !== "number" ||
        value.e * 1_000 <= Date.now()
      ) {
        return null;
      }
      const expected = Buffer.from(
        this.clientLinkSignature(runtime, value.v, purpose, payload),
        "utf8",
      );
      const actual = Buffer.from(signature, "utf8");
      if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
        return null;
      }
      return parseClientPageUri(value.u, await this.clientRedirectOrigins(runtime, value.c));
    } catch {
      return null;
    }
  }

  private clientLinkSignature(
    runtime: AuthRealmRuntime,
    keyVersion: number,
    purpose: ClientLinkPurpose,
    payload: string,
  ): string {
    return createHmac(
      "sha256",
      this.kernel.applicationAuthSecrets.derivePurposeSecret(runtime.realm, keyVersion, purpose),
    )
      .update(`zaytra:iam:${purpose}:v1\0${runtime.realm.id}\0${payload}`, "utf8")
      .digest("base64url");
  }

  private async accountAudit(
    input: HeadlessInput & { client?: AuthenticatedApplicationOAuthClient },
    action: "account_link" | "account_unlink",
    outcome: "success" | "failure",
    reasonCategory: ApplicationAuthAuditReasonCategory,
    provider: ApplicationAuthProviderName,
    actorId: string,
  ): Promise<void> {
    await this.kernel.applicationAuthAudit.record({
      action,
      outcome,
      reasonCategory,
      provider,
      actorId,
      realm: input.runtime.realm,
      secretKeyVersion: input.runtime.secretKeyVersion,
      requestId: String(input.request.id),
      channel: "headless",
      ...(input.client ? { clientId: input.client.credentials.clientId } : {}),
    });
  }

  private async logout(input: AuthenticatedHeadlessInput): Promise<void> {
    const body = parseBody(logoutSchema, readJsonBody(input.raw));
    const result = await this.kernel.applicationTokenValidation.revokeClientSession({
      realm: input.runtime.realm,
      clientId: input.client.credentials.clientId,
      ...(body.refresh_token ? { refreshToken: body.refresh_token } : {}),
      ...(body.id_token_hint ? { idTokenHint: body.id_token_hint } : {}),
    });
    await this.audit(
      input,
      "logout",
      result.revoked ? "success" : "failure",
      result.revoked ? "success" : "session_missing",
      undefined,
      result.userId,
    );
    // Idempotent: an unknown or already revoked session is not an error for the caller.
    await sendJson(input.reply, 200, { status: "logged_out" });
  }

  private async authenticateClient(
    input: HeadlessInput,
  ): Promise<AuthenticatedApplicationOAuthClient> {
    const client = await this.authenticator.authenticateHeadless(
      input.runtime.realm,
      input.request.headers.authorization,
    );
    if (client) {
      return client;
    }
    await this.kernel.applicationAuthRateLimiter.assertClientAuthenticationFailure({
      realmId: input.runtime.realm.id,
      ip: input.request.ip,
      secret: this.rateLimitSecret(input.runtime),
    });
    rejectAuthAttempt("invalid_client");
    input.reply.header("www-authenticate", 'Basic realm="zaytra-application-auth"');
    throw new ApplicationHeadlessError(401, "invalid_client", "Client authentication failed");
  }

  private async rotate(
    input: AuthenticatedHeadlessInput,
    transactionId: string,
    action: ApplicationAuthAuditAction,
    method: ApplicationAuthAuditMethod,
  ): Promise<ActiveApplicationAuthorizationContext> {
    try {
      return await this.contexts.rotateHeadless(
        input.runtime,
        input.client.credentials.clientId,
        transactionId,
        method === "two_factor",
      );
    } catch (error) {
      if (error instanceof ApplicationHeadlessTransactionExpiredError) {
        await this.audit(input, action, "failure", "transaction_expired", method);
      }
      throw error;
    }
  }

  /** Only IAM can add a session cookie. Browser headers from a BFF are never forwarded. */
  private operationContext(
    input: AuthenticatedHeadlessInput,
    extraHeaders: Record<string, string> = {},
  ): AuthOperationContext {
    const headers = new Headers({
      ...extraHeaders,
      accept: "application/json",
      "content-type": "application/json; charset=utf-8",
      host: new URL(input.publicBaseUrl).host,
      origin: input.publicBaseUrl,
      "x-forwarded-for": input.endUser.ip,
      "x-request-id": String(input.request.id),
    });
    if (input.endUser.userAgent) {
      headers.set("user-agent", input.endUser.userAgent);
    }
    return {
      runtime: input.runtime,
      headers,
      requestId: String(input.request.id),
      clientId: input.client.credentials.clientId,
      ip: input.endUser.ip,
      channel: "headless",
    };
  }

  /**
   * Better Auth's oauth-provider after-hook turns a new session into an
   * authorization code in the same response. The redirect target must be the
   * transaction's registered redirect URI with its state and issuer and no
   * error. The Better Auth session cookie is dropped here.
   */
  private async completeRedirect(
    input: AuthenticatedHeadlessInput,
    rotated: ActiveApplicationAuthorizationContext,
    target: string,
    action: ApplicationAuthAuditAction,
    method: ApplicationAuthAuditMethod,
  ): Promise<HeadlessStepResponse> {
    const authorization = parseAuthorizationRedirect(target, {
      state: rotated.context.state,
      issuer: input.runtime.issuer,
    });
    try {
      await this.contexts.assertOAuthRedirectTarget(input.runtime, rotated, target);
    } catch {
      await this.audit(input, action, "failure", "unknown", method);
      throw new ApplicationHeadlessError(
        500,
        "server_error",
        "Authorization code could not be issued",
        rotated.opaqueId,
      );
    }
    if (!authorization) {
      await this.audit(input, action, "failure", "unknown", method);
      throw new ApplicationHeadlessError(
        500,
        "server_error",
        "Authorization code could not be issued",
        rotated.opaqueId,
      );
    }
    try {
      await this.contexts.consume(input.runtime, rotated);
    } catch {
      // The step already holds the only live id of this transaction, so this
      // means it expired during the Better Auth call. The issued code is
      // dropped and expires unused; the new session is signed out at once.
      input.request.log.error(
        { requestId: String(input.request.id) },
        "Headless transaction expired after an authorization code was issued",
      );
      await this.audit(input, action, "failure", "transaction_expired", method);
      throw new ApplicationHeadlessTransactionExpiredError();
    }
    return {
      status: "completed",
      code: authorization.code,
      state: authorization.state,
      iss: authorization.iss,
    };
  }

  /** Count the failure; an exhausted transaction turns the error into `transaction_expired`. */
  private async failAttempt(
    input: AuthenticatedHeadlessInput,
    rotated: ActiveApplicationAuthorizationContext,
    error: ApplicationHeadlessError,
  ): Promise<Error> {
    const exhausted = await this.contexts.recordHeadlessFailure(input.runtime, rotated);
    return exhausted ? new ApplicationHeadlessTransactionExpiredError() : error;
  }

  private requireSocialProvider(
    runtime: AuthRealmRuntime,
    value: string,
  ): ApplicationAuthProviderName {
    let provider: ApplicationAuthProviderName;
    try {
      provider = parseApplicationAuthProviderName(value);
    } catch {
      throw notFound();
    }
    if (!socialProviderEnabled(runtime, provider)) {
      throw notFound();
    }
    return provider;
  }

  private async audit(
    input: HeadlessInput & { client?: AuthenticatedApplicationOAuthClient },
    action: ApplicationAuthAuditAction,
    outcome: "success" | "failure",
    reasonCategory: ApplicationAuthAuditReasonCategory,
    method?: ApplicationAuthAuditMethod,
    actorId?: string,
  ): Promise<void> {
    await this.kernel.applicationAuthAudit.record({
      action,
      outcome,
      reasonCategory,
      ...(actorId ? { actorId } : {}),
      realm: input.runtime.realm,
      secretKeyVersion: input.runtime.secretKeyVersion,
      requestId: String(input.request.id),
      channel: "headless",
      ...(input.client ? { clientId: input.client.credentials.clientId } : {}),
      ...(method ? { method } : {}),
    });
  }

  private rateLimitSecret(runtime: AuthRealmRuntime): string {
    return this.kernel.applicationAuthSecrets.derivePurposeSecret(
      runtime.realm,
      runtime.secretKeyVersion,
      "rate-limit",
    );
  }
}

function socialPath(kind: "launch" | "error"): string {
  return `${HEADLESS_BASE_PATH}/social/${kind}`;
}

function accountPath(kind?: "link" | "unlink" | "launch" | "return"): string {
  return `${HEADLESS_BASE_PATH}/account/connections${kind ? `/${kind}` : ""}`;
}

/** Browser navigations of the headless API: no client authentication, limited by browser IP. */
const BROWSER_NAVIGATION_PATHS: ReadonlySet<string> = new Set([
  socialPath("launch"),
  socialPath("error"),
  HEADLESS_PASSWORD_RESET_LINK_PATH,
  HEADLESS_EMAIL_VERIFICATION_LINK_PATH,
  accountPath("launch"),
  accountPath("return"),
]);

const ACCOUNT_LINK_AUDIT_REASONS: Record<
  AccountConnectionError,
  ApplicationAuthAuditReasonCategory
> = {
  access_denied: "provider_error",
  email_mismatch: "email_mismatch",
  account_conflict: "account_conflict",
  reauthentication_required: "session_not_fresh",
  linking_failed: "linking_failed",
};

/** Public outcome of a provider's account link error. */
export function mapAccountLinkError(code: string | null): AccountConnectionError {
  switch (code) {
    case "access_denied":
      return "access_denied";
    case "email_doesn't_match":
      return "email_mismatch";
    case "account_already_linked_to_different_user":
      return "account_conflict";
    default:
      return "linking_failed";
  }
}

/** Better Auth session cookies stay inside IAM; other cookies (provider state) may pass. */
function isBetterAuthSessionCookie(setCookie: string): boolean {
  const name = setCookie.split("=", 1)[0]!.trim();
  return /\.(?:session_token|session_data|dont_remember|account_data)$/u.test(name);
}

/**
 * An absolute URL without credentials or fragment whose origin is one of
 * `origins`; anything else is not a client application page of this client.
 */
export function parseClientPageUri(value: string, origins: readonly string[]): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    url.username ||
    url.password ||
    url.hash ||
    !origins.includes(url.origin)
  ) {
    return null;
  }
  // Normalization may percent-encode the input beyond the stored limit.
  const normalized = url.toString();
  return normalized.length <= CLIENT_PAGE_URI_MAX_LENGTH ? normalized : null;
}

async function redirectBrowser(input: HeadlessInput, location: string): Promise<void> {
  input.reply
    .code(303)
    .header("cache-control", "no-store")
    .header("pragma", "no-cache")
    .header("referrer-policy", "no-referrer")
    .header("location", location);
  await input.reply.send();
}

/** Back to the client application page with `connection=linked` or `connection_error=<code>`. */
async function redirectToAccountResult(
  input: HeadlessInput,
  returnUri: string,
  provider: ApplicationAuthProviderName,
  error: AccountConnectionError | null,
): Promise<void> {
  const target = new URL(returnUri);
  target.searchParams.set("provider", provider);
  if (error) {
    target.searchParams.set("connection_error", error);
  } else {
    target.searchParams.set("connection", "linked");
  }
  await redirectBrowser(input, target.toString());
}

export function readEndUser(request: FastifyRequest): EndUser {
  const ip = readSingleHeader(request.headers[END_USER_IP_HEADER]);
  if (!ip || isIP(ip.trim()) === 0) {
    throw new ApplicationHeadlessError(400, "invalid_request", "End-user IP is required");
  }
  const userAgent = readSingleHeader(request.headers[END_USER_AGENT_HEADER]);
  if (userAgent !== null && (userAgent.length > 512 || /[\0\r\n]/u.test(userAgent))) {
    throw new ApplicationHeadlessError(400, "invalid_request", "End-user agent is invalid");
  }
  return { ip: ip.trim(), userAgent: userAgent || null };
}

function readSingleHeader(value: string | string[] | undefined): string | null {
  if (value === undefined) {
    return null;
  }
  if (Array.isArray(value)) {
    throw new ApplicationHeadlessError(400, "invalid_request", "Duplicate HTTP header is invalid");
  }
  return value;
}

function readJsonBody(raw: RawApplicationAuthRequest): Record<string, unknown> {
  if (!raw.body || raw.body.length === 0) {
    throw new ApplicationAuthRequestError("JSON body is required");
  }
  return parseJsonBody(raw.body);
}

function parseBody<TSchema extends z.ZodTypeAny>(
  schema: TSchema,
  value: unknown,
): z.infer<TSchema> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new ApplicationAuthRequestError("Request body is invalid");
  }
  return result.data;
}

function singleQueryValue(raw: RawApplicationAuthRequest, name: string): string {
  const values = parseRawSearchParams(raw.rawQuery).getAll(name);
  const value = values[0];
  if (values.length !== 1 || !value || !/^[A-Za-z0-9_-]{43}$/u.test(value)) {
    throw new ApplicationAuthRequestError(`${name} is invalid`);
  }
  return value;
}

/**
 * Extract the authorization response from a redirect target. Returns null
 * unless it carries exactly one code, the expected state and issuer and no error.
 */
export function parseAuthorizationRedirect(
  target: string,
  expected: { state: string; issuer: string },
): { code: string; state: string; iss: string } | null {
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return null;
  }
  const params = url.searchParams;
  const codes = params.getAll("code");
  const states = params.getAll("state");
  const issuers = params.getAll("iss");
  if (
    params.has("error") ||
    codes.length !== 1 ||
    !codes[0] ||
    states.length !== 1 ||
    states[0] !== expected.state ||
    issuers.length !== 1 ||
    issuers[0] !== expected.issuer
  ) {
    return null;
  }
  return { code: codes[0], state: states[0], iss: issuers[0] };
}

/** Public error codes of the social error callback. */
export function mapSocialError(
  code: string | null,
): "access_denied" | "account_not_linked" | "server_error" {
  switch (code) {
    case "access_denied":
      return "access_denied";
    case "account_not_linked":
      return "account_not_linked";
    default:
      return "server_error";
  }
}

function browserNavigationHeaders(input: HeadlessInput): Headers {
  const headers = new Headers({
    accept: "text/html,application/xhtml+xml",
    "content-type": "application/json; charset=utf-8",
    host: new URL(input.publicBaseUrl).host,
    origin: input.publicBaseUrl,
    "sec-fetch-mode": "navigate",
    "sec-fetch-site": "same-origin",
    "x-forwarded-for": input.request.ip,
    "x-request-id": String(input.request.id),
  });
  if (input.request.headers["user-agent"]) {
    headers.set("user-agent", input.request.headers["user-agent"]);
  }
  return headers;
}

function deliveryUnavailable(
  rotated: ActiveApplicationAuthorizationContext,
): ApplicationHeadlessError {
  return new ApplicationHeadlessError(
    503,
    "delivery_unavailable",
    "Authentication message could not be accepted",
    rotated.opaqueId,
  );
}

function temporarilyUnavailable(
  rotated: ActiveApplicationAuthorizationContext,
): ApplicationHeadlessError {
  return new ApplicationHeadlessError(
    503,
    "temporarily_unavailable",
    "Authentication could not be completed",
    rotated.opaqueId,
  );
}

function slowDown(
  rotated: ActiveApplicationAuthorizationContext,
  retryAfterSeconds: number,
): ApplicationHeadlessError {
  return new ApplicationHeadlessError(
    429,
    "slow_down",
    "Authentication request rate limit exceeded",
    rotated.opaqueId,
    retryAfterSeconds,
  );
}

// Navigation errors go to the outer HTTP handler, outside sendHeadlessError.
function expiredBrowserTicket(message: string) {
  rejectAuthAttempt("transaction_expired");
  return new ApplicationAuthRequestError(message, 400, "transaction_expired");
}

function invalidEndUserToken(): ApplicationHeadlessError {
  return new ApplicationHeadlessError(401, "invalid_token", "End-user access token is invalid");
}

function reauthenticationRequired(): ApplicationHeadlessError {
  return new ApplicationHeadlessError(
    403,
    "reauthentication_required",
    "A recent sign-in is required",
  );
}

function notFound(): ApplicationHeadlessError {
  return new ApplicationHeadlessError(404, "not_found", "Application auth endpoint was not found");
}

async function sendJson(reply: FastifyReply, status: number, body: unknown): Promise<void> {
  reply
    .code(status)
    .header("cache-control", "no-store")
    .header("pragma", "no-cache")
    .type("application/json; charset=utf-8");
  await reply.send(JSON.stringify(body));
}

/** Map an error to the headless JSON error format; unknown errors propagate. */
async function sendHeadlessError(input: HeadlessInput, error: unknown): Promise<void> {
  let status: number;
  let code: string;
  let message: string;
  let transactionId: string | undefined;
  let retryAfter: number | undefined;
  if (error instanceof AccountError) {
    status = error.status;
    code = error.code;
    message = error.message;
    if (code === "insufficient_scope") {
      input.reply.header("www-authenticate", 'Bearer error="insufficient_scope"');
    }
  } else if (error instanceof ApplicationHeadlessError) {
    status = error.statusCode;
    code = error.oauthError;
    message = error.message;
    transactionId = error.transactionId;
    retryAfter = error.retryAfterSeconds;
  } else if (error instanceof ApplicationHeadlessTransactionExpiredError) {
    status = 400;
    code = "transaction_expired";
    message = error.message;
  } else if (error instanceof ApplicationAuthRateLimitError) {
    status = error.statusCode;
    code = error.oauthError;
    message = error.message;
    retryAfter = error.retryAfterSeconds;
  } else if (error instanceof ApplicationAuthRequestError) {
    status = error.statusCode;
    code = error.oauthError;
    message = error.message;
  } else {
    throw error;
  }
  if (code === "transaction_expired") {
    rejectAuthAttempt("transaction_expired");
  }
  if (status >= 500) {
    input.request.log.error(
      { requestId: String(input.request.id), path: input.request.routeOptions?.url, error: code },
      "Headless application auth request failed",
    );
  } else {
    input.request.log.warn(
      { requestId: String(input.request.id), path: input.request.routeOptions?.url, error: code },
      "Headless application auth request rejected",
    );
  }
  if (retryAfter !== undefined) {
    input.reply.header("retry-after", String(retryAfter));
  }
  await sendJson(input.reply, status, {
    error: code,
    error_description: message,
    ...(transactionId ? { transaction_id: transactionId } : {}),
    ...(retryAfter !== undefined ? { retry_after: retryAfter } : {}),
  });
}
