import { createHmac, timingSafeEqual } from "node:crypto";
import { makeSignature } from "better-auth/crypto";
import { isIP } from "node:net";
import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { ApplicationAuthFactoryRuntime } from "../../../../auth/ApplicationAuthFactory.js";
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
  APPLICATION_AUTH_PROVIDER_NAMES,
  parseApplicationAuthProviderName,
  type ApplicationAuthProviderName,
} from "../../../../auth/applicationSocialProviders.js";
import type { Kernel } from "../../../../kernel/Kernel.js";
import type { ApplicationHeadlessSession } from "../../../../repositories/ApplicationAuthorizationContextRepository.js";
import type {
  ApplicationAuthAuditAction,
  ApplicationAuthAuditMethod,
  ApplicationAuthAuditReasonCategory,
} from "../../../../services/ApplicationAuthAuditService.js";
import { normalizeApplicationAuthEmailRecipient } from "../../../../services/ApplicationAuthEmailDeliveryPort.js";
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
import { mapBetterAuthAccountError } from "../betterAuthAccountErrors.js";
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
} from "../ui/ApplicationAuthorizationContextService.js";

const END_USER_IP_HEADER = "zaytra-end-user-ip";
const END_USER_AGENT_HEADER = "zaytra-end-user-agent";
const OTP_GENERIC_RESPONSE_FLOOR_MS = 250;
const OTP_RESEND_AFTER_SECONDS = 60;
const OTP_EXPIRES_IN_SECONDS = 5 * 60;
const OTP_CODE_LENGTH = 6;
const PASSWORD_MIN_LENGTH = 10;
const PASSWORD_MAX_LENGTH = 128;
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
  ) {
    super(message);
    this.name = "ApplicationHeadlessError";
  }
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
  runtime: ApplicationAuthFactoryRuntime;
  publicBaseUrl: string;
}

interface AuthenticatedHeadlessInput extends HeadlessInput {
  client: AuthenticatedApplicationOAuthClient;
  endUser: EndUser;
}

type HeadlessStepResponse =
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

const emailSchema = z.string().trim().email().max(320);
const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+[1-9][0-9]{6,14}$/u);
const otpSchema = z.string().regex(/^\d{6}$/u);
const passwordSchema = z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH);
const nameSchema = z.string().trim().min(1).max(80);

const clientPageUriSchema = z.string().min(1).max(CLIENT_PAGE_URI_MAX_LENGTH);
const passwordSignInSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    verify_uri: clientPageUriSchema.optional(),
  })
  .strict();
const passwordSignUpSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    firstName: nameSchema,
    lastName: nameSchema.optional(),
    verify_uri: clientPageUriSchema.optional(),
  })
  .strict();
const emailOtpSendSchema = z.object({ email: emailSchema }).strict();
const emailOtpVerifySchema = z.object({ email: emailSchema, otp: otpSchema }).strict();
const phoneOtpSendSchema = z.object({ phoneNumber: phoneSchema }).strict();
const phoneOtpVerifySchema = z.object({ phoneNumber: phoneSchema, code: otpSchema }).strict();
const socialStartSchema = z.object({ provider: z.string().min(1).max(64) }).strict();
const passwordForgotSchema = z
  .object({ email: emailSchema, reset_uri: clientPageUriSchema })
  .strict();
const passwordResetSchema = z
  .object({ token: z.string().min(16).max(2048), password: passwordSchema })
  .strict();
const emailVerificationResendSchema = z
  .object({ email: emailSchema, verify_uri: clientPageUriSchema.optional() })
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

  constructor(private readonly kernel: Kernel) {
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
        applicationId: input.runtime.applicationId,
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
      const endUser = readEndUser(input.request);
      await this.kernel.applicationAuthRateLimiter.assertHeadlessClient({
        applicationId: input.runtime.applicationId,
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
    switch (step) {
      case "password/sign-in":
        return this.passwordSignIn(input, transactionId, parseBody(passwordSignInSchema, body));
      case "password/sign-up":
        return this.passwordSignUp(input, transactionId, parseBody(passwordSignUpSchema, body));
      case "email-otp/send":
        return this.emailOtpSend(input, transactionId, parseBody(emailOtpSendSchema, body));
      case "email-otp/verify":
        return this.emailOtpVerify(input, transactionId, parseBody(emailOtpVerifySchema, body));
      case "phone-otp/send":
        return this.phoneOtpSend(input, transactionId, parseBody(phoneOtpSendSchema, body));
      case "phone-otp/verify":
        return this.phoneOtpVerify(input, transactionId, parseBody(phoneOtpVerifySchema, body));
      case "social/start":
        return this.socialStart(input, transactionId, parseBody(socialStartSchema, body));
      case "password/forgot":
        return this.passwordForgot(input, transactionId, parseBody(passwordForgotSchema, body));
      case "email-verification/resend":
        return this.emailVerificationResend(
          input,
          transactionId,
          parseBody(emailVerificationResendSchema, body),
        );
    }
  }

  private async configuration(input: AuthenticatedHeadlessInput): Promise<void> {
    const { runtime } = input;
    const revision = runtime.configurationRevision;
    const etag = `"${revision}"`;
    input.reply.header("etag", etag);
    if (input.request.headers["if-none-match"] === etag) {
      input.reply.code(304).header("cache-control", "no-store");
      await input.reply.send();
      return;
    }
    const policy = runtime.policy;
    await sendJson(input.reply, 200, {
      methods: {
        password: {
          signIn: policy.passwordSignInAllowed,
          signUp: policy.passwordSignUpAllowed,
          reset: policy.passwordResetAllowed,
          minLength: PASSWORD_MIN_LENGTH,
          maxLength: PASSWORD_MAX_LENGTH,
        },
        emailOtp: {
          signIn: policy.emailOtpSignInAllowed,
          signUp: policy.emailOtpSignUpAllowed,
          codeLength: OTP_CODE_LENGTH,
        },
        phoneOtp: {
          signIn: policy.phoneOtpSignInAllowed,
          signUp: policy.phoneOtpSignUpAllowed,
          codeLength: OTP_CODE_LENGTH,
        },
        social: runtime.routeManifest.allowedSocialProviders.map((provider) => ({
          provider,
          signUp:
            policy.socialProviders.find((candidate) => candidate.provider === provider)
              ?.signUpAllowed ?? false,
        })),
      },
      emailVerificationRequired: runtime.emailVerificationRequired,
      emailVerificationMethod: emailVerificationMethod(runtime),
      defaultLocale: runtime.defaultLocale,
      revision,
    });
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

  private async passwordSignIn(
    input: AuthenticatedHeadlessInput,
    transactionId: string,
    body: z.infer<typeof passwordSignInSchema>,
  ): Promise<HeadlessStepResponse> {
    // The route also exists when only password sign-up is enabled, and Better
    // Auth keeps `/sign-in/email` open whenever password auth is enabled at all.
    if (!input.runtime.policy.passwordSignInAllowed) {
      throw notFound();
    }
    const email = normalizeApplicationAuthEmailRecipient(body.email);
    await this.limit(input, "sign_in", "password", async (secret) => {
      await this.kernel.applicationAuthRateLimiter.assertPasswordSignIn({
        applicationId: input.runtime.applicationId,
        normalizedEmail: email,
        ip: input.endUser.ip,
        secret,
      });
      await this.kernel.applicationAuthRateLimiter.assertPasswordSignInIdentityAvailable({
        applicationId: input.runtime.applicationId,
        normalizedEmail: email,
        secret,
      });
    });
    const rotated = await this.rotate(input, transactionId, "sign_in", "password");
    const callbackURL = await this.emailVerificationCallbackUrl(input, rotated, body.verify_uri);
    const response = await this.callBetterAuthStep(input, rotated, "sign_in", "password", {
      path: "/sign-in/email",
      // Better Auth sends the verification email again to an unverified user.
      body: { email, password: body.password, rememberMe: true, callbackURL },
    });
    const completed = await this.completeIfRedirect(
      input,
      rotated,
      response,
      "sign_in",
      "password",
    );
    if (completed) {
      return completed;
    }
    if (
      response.status === 403 &&
      (await readBetterAuthErrorCode(response)) === "EMAIL_NOT_VERIFIED"
    ) {
      // Better Auth checks the password before email verification, so only a
      // caller who knows the password reaches this branch.
      await this.audit(input, "sign_in", "failure", "verification_required", "password");
      return verificationRequired(input.runtime, rotated);
    }
    await this.assertNotUnavailable(input, rotated, response, "sign_in", "password");
    await this.kernel.applicationAuthRateLimiter.recordPasswordSignInIdentityFailure({
      applicationId: input.runtime.applicationId,
      normalizedEmail: email,
      secret: this.rateLimitSecret(input.runtime),
    });
    throw await this.rejectCredentials(input, rotated, "sign_in", "password");
  }

  private async passwordSignUp(
    input: AuthenticatedHeadlessInput,
    transactionId: string,
    body: z.infer<typeof passwordSignUpSchema>,
  ): Promise<HeadlessStepResponse> {
    if (!input.runtime.policy.passwordSignUpAllowed) {
      throw new ApplicationHeadlessError(400, "signup_disabled", "Password sign-up is disabled");
    }
    const email = normalizeApplicationAuthEmailRecipient(body.email);
    await this.limit(input, "sign_up", "password", async (secret) => {
      await this.kernel.applicationAuthRateLimiter.assertPasswordSignUp({
        applicationId: input.runtime.applicationId,
        normalizedEmail: email,
        ip: input.endUser.ip,
        secret,
      });
      await this.kernel.applicationAuthRateLimiter.assertPasswordSignUpIdentity({
        applicationId: input.runtime.applicationId,
        normalizedEmail: email,
        secret,
      });
    });
    const rotated = await this.rotate(input, transactionId, "sign_up", "password");
    const callbackURL = await this.emailVerificationCallbackUrl(input, rotated, body.verify_uri);
    const firstName = body.firstName;
    const lastName = body.lastName;
    const response = await this.callBetterAuthStep(input, rotated, "sign_up", "password", {
      path: "/sign-up/email",
      body: {
        name: [firstName, lastName].filter(Boolean).join(" ").trim(),
        email,
        password: body.password,
        firstName,
        ...(lastName ? { lastName } : {}),
        rememberMe: true,
        callbackURL,
      },
    });
    const completed = await this.completeIfRedirect(
      input,
      rotated,
      response,
      "sign_up",
      "password",
    );
    if (completed) {
      return completed;
    }
    if (response.ok) {
      // No session: Better Auth hides duplicates in these modes (synthetic success).
      if (input.runtime.emailVerificationRequired) {
        await this.audit(input, "sign_up", "success", "verification_required", "password");
        return verificationRequired(input.runtime, rotated);
      }
      await this.audit(input, "sign_up", "success", "success", "password");
      return { status: "sign_in_required", transaction_id: rotated.opaqueId };
    }
    const code = await readBetterAuthErrorCode(response);
    if (response.status === 422 && code?.startsWith("USER_ALREADY_EXISTS")) {
      // Only reachable when verification is off and auto sign-in is on (decision v1).
      await this.audit(input, "sign_up", "failure", "user_exists", "password");
      throw await this.failAttempt(
        input,
        rotated,
        new ApplicationHeadlessError(
          409,
          "user_exists",
          "Account already exists",
          rotated.opaqueId,
        ),
      );
    }
    await this.assertNotUnavailable(input, rotated, response, "sign_up", "password");
    await this.audit(input, "sign_up", "failure", "invalid_request", "password");
    throw await this.failAttempt(
      input,
      rotated,
      new ApplicationHeadlessError(
        400,
        "invalid_request",
        "Account could not be created",
        rotated.opaqueId,
      ),
    );
  }

  private async emailOtpSend(
    input: AuthenticatedHeadlessInput,
    transactionId: string,
    body: z.infer<typeof emailOtpSendSchema>,
  ): Promise<HeadlessStepResponse> {
    const email = normalizeApplicationAuthEmailRecipient(body.email);
    await this.limit(input, "otp_request", "email_otp", async (secret) => {
      await this.kernel.applicationAuthRateLimiter.assertEmailOtpRequest({
        applicationId: input.runtime.applicationId,
        normalizedEmail: email,
        ip: input.endUser.ip,
        secret,
      });
      await this.kernel.applicationAuthRateLimiter.assertOtpRequestIdentity({
        applicationId: input.runtime.applicationId,
        channel: "email",
        identity: email,
        secret,
      });
    });
    return this.sendOtp(input, transactionId, "email", "/email-otp/send-verification-otp", {
      email,
      type: "sign-in",
    });
  }

  private async phoneOtpSend(
    input: AuthenticatedHeadlessInput,
    transactionId: string,
    body: z.infer<typeof phoneOtpSendSchema>,
  ): Promise<HeadlessStepResponse> {
    const phoneNumber = body.phoneNumber;
    await this.limit(input, "otp_request", "phone_otp", async (secret) => {
      await this.kernel.applicationAuthRateLimiter.assertPhoneOtpRequest({
        applicationId: input.runtime.applicationId,
        phoneNumber,
        ip: input.endUser.ip,
        secret,
      });
      await this.kernel.applicationAuthRateLimiter.assertOtpRequestIdentity({
        applicationId: input.runtime.applicationId,
        channel: "phone",
        identity: phoneNumber,
        secret,
      });
    });
    return this.sendOtp(input, transactionId, "phone", "/phone-number/send-otp", { phoneNumber });
  }

  /**
   * Send steps answer `otp_sent` with the same latency floor whether or not
   * the identity exists. They do not count towards the failed-attempt limit.
   */
  private async sendOtp(
    input: AuthenticatedHeadlessInput,
    transactionId: string,
    channel: "email" | "phone",
    path: string,
    body: Record<string, unknown>,
  ): Promise<HeadlessStepResponse> {
    const method: ApplicationAuthAuditMethod = channel === "email" ? "email_otp" : "phone_otp";
    const startedAt = Date.now();
    const rotated = await this.rotate(input, transactionId, "otp_request", method);
    let response: Response;
    try {
      response = await this.callBetterAuth(input, path, body);
    } catch {
      await waitForResponseFloor(startedAt);
      await this.audit(input, "otp_request", "failure", "delivery_unavailable", method);
      throw deliveryUnavailable(rotated);
    }
    await waitForResponseFloor(startedAt);
    if (!response.ok) {
      if (response.status === 429) {
        await this.audit(input, "otp_request", "failure", "rate_limited", method);
        throw new ApplicationHeadlessError(
          429,
          "slow_down",
          "Authentication request rate limit exceeded",
          rotated.opaqueId,
        );
      }
      await this.audit(input, "otp_request", "failure", "delivery_unavailable", method);
      throw deliveryUnavailable(rotated);
    }
    await this.audit(input, "otp_request", "success", "success", method);
    return {
      status: "otp_sent",
      channel,
      resend_after: OTP_RESEND_AFTER_SECONDS,
      expires_in: OTP_EXPIRES_IN_SECONDS,
      transaction_id: rotated.opaqueId,
    };
  }

  private async emailOtpVerify(
    input: AuthenticatedHeadlessInput,
    transactionId: string,
    body: z.infer<typeof emailOtpVerifySchema>,
  ): Promise<HeadlessStepResponse> {
    const email = normalizeApplicationAuthEmailRecipient(body.email);
    await this.limit(input, "sign_in", "email_otp", (secret) =>
      this.kernel.applicationAuthRateLimiter.assertEmailOtpVerify({
        applicationId: input.runtime.applicationId,
        verificationId: `sign-in-otp-${email}`,
        ip: input.endUser.ip,
        secret,
      }),
    );
    const rotated = await this.rotate(input, transactionId, "sign_in", "email_otp");
    const user = await this.kernel.repository.applicationUser
      .forApplication(input.runtime.applicationId)
      .findByEmail(email);
    if (user?.status === "blocked") {
      throw await this.rejectCredentials(input, rotated, "sign_in", "email_otp", "user_blocked");
    }
    const response = await this.callBetterAuthStep(input, rotated, "sign_in", "email_otp", {
      path: "/sign-in/email-otp",
      body: { email, otp: body.otp },
    });
    const completed = await this.completeIfRedirect(
      input,
      rotated,
      response,
      "sign_in",
      "email_otp",
    );
    if (completed) {
      return completed;
    }
    await this.assertNotUnavailable(input, rotated, response, "sign_in", "email_otp");
    throw await this.rejectCredentials(input, rotated, "sign_in", "email_otp");
  }

  private async phoneOtpVerify(
    input: AuthenticatedHeadlessInput,
    transactionId: string,
    body: z.infer<typeof phoneOtpVerifySchema>,
  ): Promise<HeadlessStepResponse> {
    const phoneNumber = body.phoneNumber;
    await this.limit(input, "sign_in", "phone_otp", (secret) =>
      this.kernel.applicationAuthRateLimiter.assertPhoneOtpVerify({
        applicationId: input.runtime.applicationId,
        phoneNumber,
        ip: input.endUser.ip,
        secret,
      }),
    );
    const rotated = await this.rotate(input, transactionId, "sign_in", "phone_otp");
    const user = await this.kernel.repository.applicationUser
      .forApplication(input.runtime.applicationId)
      .findByPhoneNumber(phoneNumber);
    if (user?.status === "blocked") {
      throw await this.rejectCredentials(input, rotated, "sign_in", "phone_otp", "user_blocked");
    }
    const response = await this.callBetterAuthStep(input, rotated, "sign_in", "phone_otp", {
      path: "/phone-number/verify",
      body: { phoneNumber, code: body.code },
    });
    const completed = await this.completeIfRedirect(
      input,
      rotated,
      response,
      "sign_in",
      "phone_otp",
    );
    if (completed) {
      return completed;
    }
    await this.assertNotUnavailable(input, rotated, response, "sign_in", "phone_otp");
    throw await this.rejectCredentials(input, rotated, "sign_in", "phone_otp");
  }

  private async socialStart(
    input: AuthenticatedHeadlessInput,
    transactionId: string,
    body: z.infer<typeof socialStartSchema>,
  ): Promise<HeadlessStepResponse> {
    const provider = this.requireSocialProvider(input.runtime, body.provider);
    await this.limit(input, "sign_in", "social", (secret) =>
      this.kernel.applicationAuthRateLimiter.assertSocialStart({
        applicationId: input.runtime.applicationId,
        ip: input.endUser.ip,
        secret,
      }),
    );
    const rotated = await this.rotate(input, transactionId, "sign_in", "social");
    const ticket = await this.kernel.repository.applicationAuthorizationContext.createSocialTicket(
      input.runtime.applicationId,
      {
        contextId: rotated.context.id,
        kind: "launch",
        provider,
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
        input.runtime.applicationId,
        ticket,
        "launch",
      );
    if (!consumed) {
      throw new ApplicationAuthRequestError(
        "Authentication transaction is expired or already used",
        400,
        "transaction_expired",
      );
    }
    const active: ActiveApplicationAuthorizationContext = {
      opaqueId: "",
      context: consumed.context,
    };
    const provider = this.requireSocialProvider(input.runtime, consumed.ticket.provider);
    const errorReference =
      await this.kernel.repository.applicationAuthorizationContext.createSocialTicket(
        input.runtime.applicationId,
        {
          contextId: consumed.context.id,
          kind: "error",
          provider,
          ttlSeconds: SOCIAL_ERROR_TTL_SECONDS,
        },
      );
    const errorCallback = new URL(`${input.runtime.issuer}${socialPath("error")}`);
    errorCallback.searchParams.set("ref", errorReference);
    let response: Response | null = null;
    try {
      response = await input.runtime.auth.handler(
        new Request(`${input.runtime.issuer}/sign-in/social`, {
          method: "POST",
          headers: browserNavigationHeaders(input),
          body: JSON.stringify({
            provider,
            errorCallbackURL: errorCallback.toString(),
            oauth_query: await this.contexts.buildSignedOAuthQuery(input.runtime, active),
          }),
          redirect: "manual",
        }),
      );
    } catch {
      response = null;
    }
    const location = response ? await readBetterAuthRedirect(response) : null;
    if (!response || !location) {
      await this.redirectWithError(input, active, "server_error");
      return;
    }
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
   * transaction's redirect URI with a public error code instead of the hosted
   * error page. Better Auth internal codes are never forwarded.
   */
  private async socialError(input: HeadlessInput): Promise<void> {
    const query = parseRawSearchParams(input.raw.rawQuery);
    const reference = singleQueryValue(input.raw, "ref");
    const consumed =
      await this.kernel.repository.applicationAuthorizationContext.consumeSocialTicket(
        input.runtime.applicationId,
        reference,
        "error",
      );
    if (!consumed) {
      throw new ApplicationAuthRequestError(
        "Authentication transaction is expired or already used",
        400,
        "transaction_expired",
      );
    }
    const errors = query.getAll("error");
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

  /**
   * Password reset request inside a transaction, like the hosted forgot-password
   * page. The email links to `password/reset-link`, which forwards the browser
   * to the client application page `reset_uri` with the reset token. The answer is the
   * same whether or not the email belongs to a user.
   */
  private async passwordForgot(
    input: AuthenticatedHeadlessInput,
    transactionId: string,
    body: z.infer<typeof passwordForgotSchema>,
  ): Promise<HeadlessStepResponse> {
    if (!input.runtime.policy.passwordResetAllowed) {
      throw notFound();
    }
    const email = normalizeApplicationAuthEmailRecipient(body.email);
    await this.kernel.applicationAuthRateLimiter.assertPasswordReset({
      applicationId: input.runtime.applicationId,
      normalizedEmail: email,
      ip: input.endUser.ip,
      secret: this.rateLimitSecret(input.runtime),
    });
    const rotated = await this.contexts.rotateHeadless(
      input.runtime,
      input.client.credentials.clientId,
      transactionId,
    );
    const redirectUri = await this.contexts.resolveBoundRedirectUri(input.runtime, rotated);
    const resetUri = parseClientPageUri(body.reset_uri, [new URL(redirectUri).origin]);
    if (!resetUri) {
      throw new ApplicationHeadlessError(
        400,
        "invalid_request",
        "Reset URI must belong to the transaction's redirect URI origin",
        rotated.opaqueId,
      );
    }
    const startedAt = Date.now();
    let response: Response;
    try {
      response = await this.callBetterAuth(input, "/request-password-reset", {
        email,
        redirectTo: this.clientLinkUrl(
          input.runtime,
          "headless-password-reset",
          HEADLESS_PASSWORD_RESET_LINK_PATH,
          resetUri,
          APPLICATION_PASSWORD_RESET_TOKEN_TTL_SECONDS,
        ),
      });
    } catch {
      response = new Response(null, { status: 503 });
    }
    await waitForResponseFloor(startedAt);
    if (response.status === 429) {
      throw slowDown(rotated);
    }
    // Better Auth sends only to an existing user, so a failed delivery is an
    // answer about the email: it is audited and the step answers as usual.
    if (!response.ok) {
      await this.audit(
        input,
        "password_reset_request",
        "failure",
        "delivery_unavailable",
        "password",
      );
    }
    return { status: "reset_link_sent", transaction_id: rotated.opaqueId };
  }

  /**
   * Browser navigation from the reset email: Better Auth checked the token and
   * appended it (or `error`) to this signed link, which forwards the browser to
   * the client application page the reset was requested for. The signed link outlives
   * the token, so an expired token still reaches the client application page.
   */
  private async passwordResetLink(input: HeadlessInput): Promise<void> {
    const query = parseRawSearchParams(input.raw.rawQuery);
    const refs = query.getAll("ref");
    const resetUri =
      refs.length === 1
        ? this.verifyClientLinkRef(input.runtime, "headless-password-reset", refs[0]!)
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
    if (query.getAll("error").length === 0 && tokens.length === 1 && tokens[0]) {
      target.searchParams.set("token", tokens[0]);
    } else {
      target.searchParams.set("error", "invalid_token");
    }
    await redirectBrowser(input, target.toString());
  }

  /**
   * Where the verification email leads after Better Auth checks its token: the
   * client application page `verify_uri` through a signed link, or the hosted
   * `/verified` page when the step names no client application page.
   */
  private async emailVerificationCallbackUrl(
    input: AuthenticatedHeadlessInput,
    rotated: ActiveApplicationAuthorizationContext,
    verifyUri: string | undefined,
  ): Promise<string> {
    if (verifyUri === undefined) {
      return `${input.runtime.issuer}/verified`;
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
    return this.clientLinkUrl(
      input.runtime,
      "headless-email-verification",
      HEADLESS_EMAIL_VERIFICATION_LINK_PATH,
      clientPageUri,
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
        ? this.verifyClientLinkRef(input.runtime, "headless-email-verification", refs[0]!)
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
    }
    await redirectBrowser(input, target.toString());
  }

  /**
   * Verifies the email of a verification token once. Better Auth's token is a
   * stateless JWT and Better Auth answers an already verified user with
   * success, so a user verified before counts as a used token.
   */
  private async verifyEmailToken(input: HeadlessInput, token: string): Promise<boolean> {
    const email = readVerificationTokenEmail(token);
    if (!email) {
      return false;
    }
    try {
      const context = await input.runtime.auth.$context;
      const found = await context.internalAdapter.findUserByEmail(email);
      if (!found || found.user.emailVerified) {
        return false;
      }
      const url = new URL(`${input.runtime.issuer}/verify-email`);
      url.searchParams.set("token", token);
      const response = await input.runtime.auth.handler(
        new Request(url, {
          method: "GET",
          headers: { accept: "application/json", "x-request-id": String(input.request.id) },
          redirect: "manual",
        }),
      );
      return response.ok;
    } catch {
      return false;
    }
  }

  /** Sets a new password with the token of a reset link; the user then signs in again. */
  private async passwordReset(input: AuthenticatedHeadlessInput): Promise<void> {
    if (!input.runtime.policy.passwordResetAllowed) {
      throw notFound();
    }
    const body = parseBody(passwordResetSchema, readJsonBody(input.raw));
    let response: Response;
    try {
      response = await this.callBetterAuth(input, "/reset-password", {
        token: body.token,
        newPassword: body.password,
      });
    } catch {
      throw new ApplicationHeadlessError(
        503,
        "temporarily_unavailable",
        "Password could not be reset",
      );
    }
    if (response.ok) {
      await sendJson(input.reply, 200, { status: "password_reset" });
      return;
    }
    if (response.status === 429) {
      throw new ApplicationHeadlessError(
        429,
        "slow_down",
        "Authentication request rate limit exceeded",
      );
    }
    if (response.status >= 500) {
      throw new ApplicationHeadlessError(
        503,
        "temporarily_unavailable",
        "Password could not be reset",
      );
    }
    const code = (await readBetterAuthErrorCode(response))?.toUpperCase();
    if (code === "PASSWORD_TOO_SHORT" || code === "PASSWORD_TOO_LONG") {
      throw new ApplicationHeadlessError(400, "invalid_request", "Password is invalid");
    }
    throw new ApplicationHeadlessError(400, "invalid_grant", "Reset token is invalid or expired");
  }

  /**
   * Sends the email verification link again, like the hosted verification
   * page. The answer does not say whether the email exists or is verified.
   */
  private async emailVerificationResend(
    input: AuthenticatedHeadlessInput,
    transactionId: string,
    body: z.infer<typeof emailVerificationResendSchema>,
  ): Promise<HeadlessStepResponse> {
    if (!input.runtime.emailVerificationRequired) {
      throw notFound();
    }
    const email = normalizeApplicationAuthEmailRecipient(body.email);
    await this.kernel.applicationAuthRateLimiter.assertEmailVerificationResend({
      applicationId: input.runtime.applicationId,
      normalizedEmail: email,
      ip: input.endUser.ip,
      secret: this.rateLimitSecret(input.runtime),
    });
    const rotated = await this.contexts.rotateHeadless(
      input.runtime,
      input.client.credentials.clientId,
      transactionId,
    );
    const callbackURL = await this.emailVerificationCallbackUrl(input, rotated, body.verify_uri);
    const startedAt = Date.now();
    let response: Response;
    try {
      response = await this.callBetterAuth(input, "/send-verification-email", {
        email,
        callbackURL,
      });
    } catch {
      response = new Response(null, { status: 503 });
    }
    await waitForResponseFloor(startedAt);
    if (response.status === 429) {
      throw slowDown(rotated);
    }
    // Better Auth sends only to an existing unverified user, so a failed
    // delivery is an answer about the email: it is audited and the step
    // answers as usual.
    if (!response.ok) {
      await this.audit(
        input,
        "email_verification_resend",
        "failure",
        "delivery_unavailable",
        "password",
      );
    }
    return { status: "verification_sent", transaction_id: rotated.opaqueId };
  }

  /** Social accounts of the signed-in user, as the hosted `/account/connections` page shows them. */
  private async accountConnections(input: AuthenticatedHeadlessInput): Promise<void> {
    const endUser = await this.authenticateEndUserSession(input);
    const accounts = await this.listAccounts(input, endUser.session);
    const providers = APPLICATION_AUTH_PROVIDER_NAMES.flatMap((provider) => {
      const connected = accounts.filter((account) => account.providerId === provider).length;
      const enabled = input.runtime.routeManifest.allowedSocialProviders.includes(provider);
      if (connected === 0 && !enabled) {
        return [];
      }
      return [
        {
          provider,
          enabled,
          status: connected === 0 ? "not_connected" : connected === 1 ? "connected" : "conflict",
        },
      ];
    });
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
    const endUser = await this.authenticateEndUserSession(input);
    const provider = this.requireSocialProvider(input.runtime, body.provider);
    if (!endUser.fresh) {
      await this.accountAudit(
        input,
        "account_link",
        "failure",
        "session_not_fresh",
        provider,
        endUser.userId,
      );
      throw reauthenticationRequired();
    }
    // The launch URL is a bearer link that any browser can open. Without a verified email,
    // a stranger could register someone else's email, send its owner the launch URL and
    // link the owner's provider account (same email) to an account the stranger controls.
    const user = await this.kernel.repository.applicationUser
      .forApplication(input.runtime.applicationId)
      .find(endUser.userId);
    if (user?.emailVerified !== true) {
      await this.accountAudit(
        input,
        "account_link",
        "failure",
        "verification_required",
        provider,
        endUser.userId,
      );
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
    await this.kernel.applicationAuthRateLimiter.assertSocialStart({
      applicationId: input.runtime.applicationId,
      ip: input.endUser.ip,
      secret: this.rateLimitSecret(input.runtime),
    });
    const ticket = await this.kernel.repository.applicationAuthorizationContext.createAccountTicket(
      input.runtime.applicationId,
      {
        sessionId: endUser.session.id,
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
        input.runtime.applicationId,
        singleQueryValue(input.raw, "ticket"),
        "launch",
      );
    if (!ticket) {
      throw new ApplicationAuthRequestError(
        "Account connection link is expired or already used",
        400,
        "transaction_expired",
      );
    }
    const provider = parseApplicationAuthProviderName(ticket.provider);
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
    const fail = async (
      error: AccountConnectionError,
      reason: ApplicationAuthAuditReasonCategory,
    ) => {
      await this.accountAudit(input, "account_link", "failure", reason, provider, ticket.userId);
      await redirectToAccountResult(input, ticket.returnUri, provider, error);
    };
    if (!input.runtime.routeManifest.allowedSocialProviders.includes(provider)) {
      await fail("linking_failed", "provider_disabled");
      return;
    }
    const session = await this.kernel.repository.applicationAuthorizationContext.findSession(
      input.runtime.applicationId,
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
        input.runtime.applicationId,
        {
          sessionId: ticket.sessionId,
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
    headers.set("cookie", await this.sessionCookie(input.runtime, session));
    let response: Response | null = null;
    try {
      response = await input.runtime.auth.handler(
        new Request(sessionRequestUrl(input.runtime, "/link-social"), {
          method: "POST",
          headers,
          body: JSON.stringify({
            provider,
            callbackURL: callback.toString(),
            errorCallbackURL: callback.toString(),
          }),
          redirect: "manual",
        }),
      );
    } catch {
      response = null;
    }
    const location = response ? await readBetterAuthRedirect(response) : null;
    if (!response || !location) {
      await fail(
        "linking_failed",
        response ? mapBetterAuthAccountError(await readBetterAuthErrorCode(response)) : "unknown",
      );
      return;
    }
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
  private async accountConnectionReturn(input: HeadlessInput): Promise<void> {
    input.reply.header("set-cookie", accountLinkReturnCookie(input.runtime, null));
    const ticket =
      await this.kernel.repository.applicationAuthorizationContext.consumeAccountTicket(
        input.runtime.applicationId,
        singleQueryValue(input.raw, "ref"),
        "return",
      );
    if (!ticket) {
      throw new ApplicationAuthRequestError(
        "Account connection link is expired or already used",
        400,
        "transaction_expired",
      );
    }
    const provider = parseApplicationAuthProviderName(ticket.provider);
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
    // Success is what Better Auth stored, not the absence of an error.
    let linked: boolean;
    try {
      const context = await input.runtime.auth.$context;
      linked = (await context.internalAdapter.findAccounts(ticket.userId)).some(
        (account) => account.providerId === provider,
      );
    } catch {
      linked = false;
    }
    if (!linked) {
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
    const endUser = await this.authenticateEndUserSession(input);
    // A disabled provider may still be unlinked; an unknown one is not served, as in `link`.
    let provider: ApplicationAuthProviderName;
    try {
      provider = parseApplicationAuthProviderName(body.provider);
    } catch {
      throw notFound();
    }
    const audit = (outcome: "success" | "failure", reason: ApplicationAuthAuditReasonCategory) =>
      this.accountAudit(input, "account_unlink", outcome, reason, provider, endUser.userId);
    if (!endUser.fresh) {
      await audit("failure", "session_not_fresh");
      throw reauthenticationRequired();
    }
    const matches = (await this.listAccounts(input, endUser.session)).filter(
      (account) => account.providerId === provider,
    );
    if (matches.length !== 1) {
      await audit("failure", matches.length === 0 ? "invalid_request" : "account_conflict");
      throw matches.length === 0
        ? new ApplicationHeadlessError(400, "invalid_request", "Provider is not connected")
        : new ApplicationHeadlessError(409, "account_conflict", "Provider is connected twice");
    }
    let response: Response;
    try {
      response = await this.callBetterAuthAsSession(
        input,
        endUser.session,
        "POST",
        "/unlink-account",
        {
          providerId: provider,
        },
      );
    } catch {
      await audit("failure", "unknown");
      throw new ApplicationHeadlessError(
        503,
        "temporarily_unavailable",
        "Account connection could not be removed",
      );
    }
    if (!response.ok) {
      const reason = mapBetterAuthAccountError(await readBetterAuthErrorCode(response));
      await audit("failure", reason);
      if (reason === "last_login_method") {
        throw new ApplicationHeadlessError(
          400,
          "last_login_method",
          "The last way to sign in cannot be removed",
        );
      }
      if (reason === "session_not_fresh") {
        throw reauthenticationRequired();
      }
      throw response.status >= 500
        ? new ApplicationHeadlessError(
            503,
            "temporarily_unavailable",
            "Account connection could not be removed",
          )
        : new ApplicationHeadlessError(
            400,
            "linking_failed",
            "Account connection could not be removed",
          );
    }
    await audit("success", "success");
    await sendJson(input.reply, 200, { status: "unlinked" });
  }

  /** Origins of an active client's registered redirect URIs; none for an inactive client. */
  private async clientRedirectOrigins(
    runtime: ApplicationAuthFactoryRuntime,
    clientId: string,
  ): Promise<string[]> {
    const client = await this.kernel.repository.applicationOAuthClient.findActiveHostedUiClient(
      runtime.applicationId,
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
  ): Promise<HeadlessEndUserSession> {
    const token = readSingleHeader(input.request.headers[END_USER_ACCESS_TOKEN_HEADER]);
    if (!token) {
      throw invalidEndUserToken();
    }
    const result = await this.kernel.applicationTokenValidation.validateAccessToken({
      token,
      expectedApplicationId: input.runtime.applicationId,
      expectedAudience: input.runtime.resource,
    });
    if (!result.active || result.clientId !== input.client.credentials.clientId) {
      throw invalidEndUserToken();
    }
    const session = await this.kernel.repository.applicationAuthorizationContext.findSession(
      input.runtime.applicationId,
      result.sessionId,
    );
    if (!session || session.userId !== result.userId) {
      throw invalidEndUserToken();
    }
    return { userId: result.userId, session, fresh: isFreshApplicationSession(session.createdAt) };
  }

  private async listAccounts(
    input: AuthenticatedHeadlessInput,
    session: ApplicationHeadlessSession,
  ): Promise<{ providerId: string }[]> {
    let response: Response;
    try {
      response = await this.callBetterAuthAsSession(input, session, "GET", "/list-accounts");
    } catch {
      response = new Response(null, { status: 503 });
    }
    const value: unknown = response.ok ? await response.json().catch(() => null) : null;
    if (
      !Array.isArray(value) ||
      value.some(
        (account) =>
          !account ||
          typeof account !== "object" ||
          typeof (account as { providerId?: unknown }).providerId !== "string",
      )
    ) {
      throw new ApplicationHeadlessError(
        503,
        "temporarily_unavailable",
        "Account connections are unavailable",
      );
    }
    return (value as { providerId: string }[]).map(({ providerId }) => ({ providerId }));
  }

  /**
   * Better Auth call on behalf of a user session, with the session cookie
   * signed in-process. The cookie never leaves IAM.
   */
  private async callBetterAuthAsSession(
    input: AuthenticatedHeadlessInput,
    session: ApplicationHeadlessSession,
    method: "GET" | "POST",
    path: string,
    body?: Record<string, unknown>,
  ): Promise<Response> {
    const headers = new Headers({
      accept: "application/json",
      cookie: await this.sessionCookie(input.runtime, session),
      host: new URL(input.publicBaseUrl).host,
      origin: input.publicBaseUrl,
      "x-forwarded-for": input.endUser.ip,
      "x-request-id": String(input.request.id),
    });
    if (body !== undefined) {
      headers.set("content-type", "application/json; charset=utf-8");
    }
    if (input.endUser.userAgent) {
      headers.set("user-agent", input.endUser.userAgent);
    }
    return input.runtime.auth.handler(
      new Request(sessionRequestUrl(input.runtime, path), {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        redirect: "manual",
      }),
    );
  }

  /**
   * Better Auth session cookie under the realm's own name and secret, signed
   * with Better Auth's own cookie signature (HMAC-SHA256, base64).
   */
  private async sessionCookie(
    runtime: ApplicationAuthFactoryRuntime,
    session: ApplicationHeadlessSession,
  ): Promise<string> {
    const context = await runtime.auth.$context;
    const signature = await makeSignature(session.token, context.secret);
    return `${context.authCookies.sessionToken.name}=${encodeURIComponent(
      `${session.token}.${signature}`,
    )}`;
  }

  /**
   * Signed link Better Auth puts into a reset or verification email; it carries
   * the client application page and the key version it is signed with, and outlives the
   * email token by `CLIENT_LINK_GRACE_SECONDS`.
   */
  private clientLinkUrl(
    runtime: ApplicationAuthFactoryRuntime,
    purpose: ClientLinkPurpose,
    path: string,
    clientPageUri: string,
    ttlSeconds: number,
  ): string {
    const payload = Buffer.from(
      JSON.stringify({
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

  private verifyClientLinkRef(
    runtime: ApplicationAuthFactoryRuntime,
    purpose: ClientLinkPurpose,
    ref: string,
  ): string | null {
    const [payload, signature, extra] = ref.split(".");
    if (!payload || !signature || extra !== undefined) {
      return null;
    }
    // A link signed before a key rotation stays valid while its key version is available.
    try {
      const value = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
        u?: unknown;
        v?: unknown;
        e?: unknown;
      };
      if (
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
      return expected.length === actual.length && timingSafeEqual(expected, actual)
        ? value.u
        : null;
    } catch {
      return null;
    }
  }

  private clientLinkSignature(
    runtime: ApplicationAuthFactoryRuntime,
    keyVersion: number,
    purpose: ClientLinkPurpose,
    payload: string,
  ): string {
    return createHmac(
      "sha256",
      this.kernel.applicationAuthSecrets.derivePurposeSecret(
        runtime.applicationId,
        keyVersion,
        purpose,
      ),
    )
      .update(`zaytra:iam:${purpose}:v1\0${runtime.applicationId}\0${payload}`, "utf8")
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
      actorType: "application_user",
      actorId,
      organizationId: input.runtime.organizationId,
      applicationId: input.runtime.applicationId,
      secretKeyVersion: input.runtime.secretKeyVersion,
      requestId: String(input.request.id),
      channel: "headless",
      ...(input.client ? { clientId: input.client.credentials.clientId } : {}),
    });
  }

  private async logout(input: AuthenticatedHeadlessInput): Promise<void> {
    const body = parseBody(logoutSchema, readJsonBody(input.raw));
    const result = await this.kernel.applicationTokenValidation.revokeClientSession({
      applicationId: input.runtime.applicationId,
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
      input.runtime.applicationId,
      input.request.headers.authorization,
    );
    if (client) {
      return client;
    }
    await this.kernel.applicationAuthRateLimiter.assertClientAuthenticationFailure({
      applicationId: input.runtime.applicationId,
      ip: input.request.ip,
      secret: this.rateLimitSecret(input.runtime),
    });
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
      );
    } catch (error) {
      if (error instanceof ApplicationHeadlessTransactionExpiredError) {
        await this.audit(input, action, "failure", "transaction_expired", method);
      }
      throw error;
    }
  }

  private async limit(
    input: AuthenticatedHeadlessInput,
    action: ApplicationAuthAuditAction,
    method: ApplicationAuthAuditMethod,
    assert: (secret: string) => Promise<void>,
  ): Promise<void> {
    try {
      await assert(this.rateLimitSecret(input.runtime));
    } catch (error) {
      if (error instanceof ApplicationAuthRateLimitError) {
        await this.audit(input, action, "failure", "rate_limited", method);
      }
      throw error;
    }
  }

  private async callBetterAuthStep(
    input: AuthenticatedHeadlessInput,
    rotated: ActiveApplicationAuthorizationContext,
    action: ApplicationAuthAuditAction,
    method: ApplicationAuthAuditMethod,
    call: { path: string; body: Record<string, unknown> },
  ): Promise<Response> {
    try {
      return await this.callBetterAuth(input, call.path, {
        ...call.body,
        oauth_query: await this.contexts.buildSignedOAuthQuery(input.runtime, rotated),
      });
    } catch {
      await this.audit(input, action, "failure", "unknown", method);
      throw temporarilyUnavailable(rotated);
    }
  }

  /**
   * In-process Better Auth call without browser semantics: JSON accept, no
   * `sec-fetch-mode` and no cookies from the caller (only IAM's own session
   * cookie when a session is discarded). The end user's IP and user agent
   * become the session's metadata.
   */
  private callBetterAuth(
    input: AuthenticatedHeadlessInput,
    path: string,
    body: Record<string, unknown>,
    extraHeaders: Record<string, string> = {},
  ): Promise<Response> {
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
    return input.runtime.auth.handler(
      new Request(`${input.runtime.issuer}${path}`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        redirect: "manual",
      }),
    );
  }

  /**
   * Better Auth's oauth-provider after-hook turns a new session into an
   * authorization code in the same response. The redirect target must be the
   * transaction's registered redirect URI with its state and issuer and no
   * error. The Better Auth session cookie is dropped here.
   */
  private async completeIfRedirect(
    input: AuthenticatedHeadlessInput,
    rotated: ActiveApplicationAuthorizationContext,
    response: Response,
    action: ApplicationAuthAuditAction,
    method: ApplicationAuthAuditMethod,
  ): Promise<HeadlessStepResponse | null> {
    const target = await readBetterAuthRedirect(response);
    if (target === null) {
      return null;
    }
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
      await this.discardSession(input, response);
      await this.audit(input, action, "failure", "transaction_expired", method);
      throw new ApplicationHeadlessTransactionExpiredError();
    }
    await this.audit(input, action, "success", "success", method);
    return {
      status: "completed",
      code: authorization.code,
      state: authorization.state,
      iss: authorization.iss,
    };
  }

  /** Sign out the Better Auth session created by `response` (its cookies never leave IAM). */
  private async discardSession(
    input: AuthenticatedHeadlessInput,
    response: Response,
  ): Promise<void> {
    const cookie = response.headers
      .getSetCookie()
      .map((value) => value.split(";", 1)[0]!.trim())
      .filter((pair) => pair.includes("="))
      .join("; ");
    if (!cookie) {
      return;
    }
    try {
      await this.callBetterAuth(input, "/sign-out", {}, { cookie });
    } catch {
      input.request.log.error(
        { requestId: String(input.request.id) },
        "Headless session could not be signed out",
      );
    }
  }

  /**
   * Better Auth failures that are not about the credentials (its own rate
   * limit, server errors) must not look like a wrong password and must not
   * consume the transaction's attempts.
   */
  private async assertNotUnavailable(
    input: AuthenticatedHeadlessInput,
    rotated: ActiveApplicationAuthorizationContext,
    response: Response,
    action: ApplicationAuthAuditAction,
    method: ApplicationAuthAuditMethod,
  ): Promise<void> {
    if (response.status === 429) {
      await this.audit(input, action, "failure", "rate_limited", method);
      throw new ApplicationHeadlessError(
        429,
        "slow_down",
        "Authentication request rate limit exceeded",
        rotated.opaqueId,
      );
    }
    if (response.status >= 500) {
      await this.audit(input, action, "failure", "unknown", method);
      throw temporarilyUnavailable(rotated);
    }
  }

  private async rejectCredentials(
    input: AuthenticatedHeadlessInput,
    rotated: ActiveApplicationAuthorizationContext,
    action: ApplicationAuthAuditAction,
    method: ApplicationAuthAuditMethod,
    reason: ApplicationAuthAuditReasonCategory = "invalid_credentials",
  ): Promise<Error> {
    await this.audit(input, action, "failure", reason, method);
    return this.failAttempt(
      input,
      rotated,
      new ApplicationHeadlessError(
        400,
        "invalid_grant",
        "Credentials are invalid",
        rotated.opaqueId,
      ),
    );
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
    runtime: ApplicationAuthFactoryRuntime,
    value: string,
  ): ApplicationAuthProviderName {
    let provider: ApplicationAuthProviderName;
    try {
      provider = parseApplicationAuthProviderName(value);
    } catch {
      throw notFound();
    }
    if (!runtime.routeManifest.allowedSocialProviders.includes(provider)) {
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
      actorType: actorId ? "application_user" : "anonymous",
      ...(actorId ? { actorId } : {}),
      organizationId: input.runtime.organizationId,
      applicationId: input.runtime.applicationId,
      secretKeyVersion: input.runtime.secretKeyVersion,
      requestId: String(input.request.id),
      channel: "headless",
      ...(input.client ? { clientId: input.client.credentials.clientId } : {}),
      ...(method ? { method } : {}),
    });
  }

  private rateLimitSecret(runtime: ApplicationAuthFactoryRuntime): string {
    return this.kernel.applicationAuthSecrets.derivePurposeSecret(
      runtime.applicationId,
      runtime.secretKeyVersion,
      "rate-limit",
    );
  }
}

function socialPath(kind: "launch" | "error"): string {
  return `${HEADLESS_BASE_PATH}/social/${kind}`;
}

/**
 * Better Auth URL of a call made with a user's session. `disableRefresh` keeps
 * these internal calls from extending the session.
 */
function sessionRequestUrl(runtime: ApplicationAuthFactoryRuntime, path: string): string {
  return `${runtime.issuer}${path}?disableRefresh=true`;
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

function emailVerificationMethod(runtime: ApplicationAuthFactoryRuntime): "otp" | "link" {
  return runtime.policy.emailOtpSignInAllowed ? "otp" : "link";
}

function verificationRequired(
  runtime: ApplicationAuthFactoryRuntime,
  rotated: ActiveApplicationAuthorizationContext,
): HeadlessStepResponse {
  return {
    status: "verification_required",
    channel: "email",
    method: emailVerificationMethod(runtime),
    transaction_id: rotated.opaqueId,
  };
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

/**
 * Email of a Better Auth verification token, read without checking the
 * signature (Better Auth checks it). An email change token is not served.
 */
function readVerificationTokenEmail(token: string): string | null {
  const [, payload] = token.split(".");
  if (!payload) {
    return null;
  }
  try {
    const value = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      email?: unknown;
      updateTo?: unknown;
    };
    return typeof value.email === "string" && value.updateTo === undefined ? value.email : null;
  } catch {
    return null;
  }
}

function singleQueryValue(raw: RawApplicationAuthRequest, name: string): string {
  const values = parseRawSearchParams(raw.rawQuery).getAll(name);
  const value = values[0];
  if (values.length !== 1 || !value || !/^[A-Za-z0-9_-]{43}$/u.test(value)) {
    throw new ApplicationAuthRequestError(`${name} is invalid`);
  }
  return value;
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

async function readBetterAuthErrorCode(response: Response): Promise<string | null> {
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

async function waitForResponseFloor(startedAt: number): Promise<void> {
  const remaining = OTP_GENERIC_RESPONSE_FLOOR_MS - (Date.now() - startedAt);
  if (remaining <= 0) {
    return;
  }
  await new Promise<void>((resolve) => setTimeout(resolve, remaining));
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

function slowDown(rotated: ActiveApplicationAuthorizationContext): ApplicationHeadlessError {
  return new ApplicationHeadlessError(
    429,
    "slow_down",
    "Authentication request rate limit exceeded",
    rotated.opaqueId,
  );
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
  if (error instanceof ApplicationHeadlessError) {
    status = error.statusCode;
    code = error.oauthError;
    message = error.message;
    transactionId = error.transactionId;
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
  if (status >= 500) {
    input.request.log.error(
      { requestId: String(input.request.id), path: input.normalizedPath, error: code },
      "Headless application auth request failed",
    );
  } else {
    input.request.log.warn(
      { requestId: String(input.request.id), path: input.normalizedPath, error: code },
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
