import { z } from "zod";
import {
  ACCOUNT_ACTIONS,
  AuthError,
  REVERIFICATION_ERROR_PARAM,
  safeReturnUrl,
  type AccountAction,
  type AuthErrorCode,
  type AuthConfiguration,
  type Authorization,
  type LoginResult,
} from "../core/protocol.js";
import { resolveConfig, type ResolvedAuthConfig, type ZaytraAuthOptions } from "./config.js";
import {
  attempt,
  attemptPrefix,
  AuthCookies,
  emailCookie,
  login,
  passwordCookie,
  proof,
  randomField,
  sessionCookie,
  type Attempt,
} from "./cookies.js";
import { digest, HeadlessClient, random, StepError, verifyAccessToken } from "./iam.js";

const maxBody = 8192;
const text = z.string().max(2048);
const steps = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("password/sign-in"), email: text, password: text }).strict(),
  z
    .object({
      kind: z.literal("password/sign-up"),
      email: text,
      password: text,
      firstName: text.optional(),
      lastName: text.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.enum(["password/forgot", "email-verification/resend", "email-otp/send"]),
      email: text,
    })
    .strict(),
  z.object({ kind: z.literal("email-otp/verify"), email: text, otp: text }).strict(),
  z.object({ kind: z.literal("phone-otp/send"), phoneNumber: text }).strict(),
  z.object({ kind: z.literal("phone-otp/verify"), phoneNumber: text, code: text }).strict(),
  z.object({ kind: z.literal("social/start"), provider: z.string().max(64) }).strict(),
  z
    .object({
      kind: z.literal("two-factor/verify"),
      method: z.enum(["totp", "backup"]),
      code: z.string().trim().min(1).max(64),
    })
    .strict()
    .refine(({ method, code }) => method === "backup" || /^[0-9]{6}$/u.test(code)),
]);
const empty = z.object({}).strict();
/** A reverification signs an existing user in: it never creates an account. */
const REVERIFICATION_STEPS = new Set([
  "password/sign-in",
  "email-otp/send",
  "email-otp/verify",
  "phone-otp/send",
  "phone-otp/verify",
  "social/start",
  "two-factor/verify",
]);
/** Account actions after which IAM has ended every session of the user. */
const SIGN_OUT_ACTIONS = new Set<AccountAction>([
  "sessions/revoke-all",
  "two-factor/confirm",
  "two-factor/disable",
]);
/** Steps that can send a verification email and therefore need the verification page. */
const VERIFIED_STEPS = new Set([
  "password/sign-in",
  "password/sign-up",
  "social/start",
  "email-verification/resend",
]);
const provider = z.object({ provider: z.string().min(1).max(64) }).strict();
const accountInputs: Record<AccountAction, z.ZodType<Record<string, unknown>>> = {
  sessions: empty,
  "sessions/revoke": z.object({ sessionId: text }).strict(),
  "sessions/revoke-others": empty,
  "sessions/revoke-all": empty,
  "password/change": z.object({ currentPassword: text, newPassword: text }).strict(),
  "password/set": z.object({ newPassword: text }).strict(),
  "email/change": z.object({ currentPassword: text, newEmail: text }).strict(),
  "email/confirm": empty,
  "email/cancel": empty,
  "profile/update": z.object({ firstName: text, lastName: text.nullable() }).strict(),
  connections: empty,
  "connections/link": provider,
  "connections/unlink": provider,
  "two-factor/enable": z.object({ password: text }).strict(),
  "two-factor/confirm": z.object({ code: z.string().regex(/^[0-9]{6}$/u) }).strict(),
  "two-factor/disable": z.object({ password: text }).strict(),
};
const factorSetup = {
  totpURI: z.string().refine((value) => {
    if (!URL.canParse(value)) {
      return false;
    }
    const uri = new URL(value);
    return (
      uri.protocol === "otpauth:" &&
      uri.host === "totp" &&
      Boolean(uri.searchParams.get("secret")?.trim())
    );
  }),
  backupCodes: z.array(z.string()).min(1),
};
const sessionList = z.object({
  sessions: z.array(
    z.object({
      id: z.string(),
      createdAt: z.string(),
      updatedAt: z.string(),
      expiresAt: z.string(),
      ipAddress: z.string().nullable(),
      userAgent: z.string().nullable(),
      isCurrent: z.boolean(),
    }),
  ),
  reauthentication_required: z.boolean(),
  canChangePassword: z.boolean(),
  canSetPassword: z.boolean().optional(),
  canChangeEmail: z.boolean(),
  emailChangePending: z.boolean(),
  emailConfirmationRequired: z.boolean(),
  twoFactorEnabled: z.boolean().optional(),
  requireMfa: z.boolean().optional(),
});
const connectionList = z.object({
  providers: z.array(
    z.object({
      provider: z.string(),
      enabled: z.boolean(),
      status: z.enum(["connected", "not_connected", "conflict"]),
    }),
  ),
  reauthentication_required: z.boolean(),
});
const statuses = z.object({
  status: z.enum([
    "email_changed",
    "verification_required",
    "cancelled",
    "password_changed",
    "password_set",
    "profile_updated",
    "unlinked",
  ]),
});
const postPaths = new Set([
  "configuration",
  "operator-invitation",
  "start",
  "step",
  "refresh",
  "user",
  "logout",
  "discard",
  "reset",
  ...ACCOUNT_ACTIONS.map((action) => "account/" + action),
]);
const getPaths = new Set(["callback", "reset-link", "email-link", "verified"]);
/**
 * The operator console signs operators in and confirms an old sign-in: registration, recovery,
 * invitations and account changes stay in Admin. A platform second factor is completed here too, but
 * never enrolled.
 */
const OPS_POST_PATHS = new Set([
  "configuration",
  "start",
  "step",
  "refresh",
  "user",
  "logout",
  "discard",
]);
const OPS_GET_PATHS = new Set(["callback", "verified"]);
const OPS_STEPS = new Set([
  "password/sign-in",
  "two-factor/verify",
  "email-otp/send",
  "email-otp/verify",
  "social/start",
]);

function routable(config: ResolvedAuthConfig, method: string, path: string) {
  const ops = config.client === "ops";
  if (method === "GET") {
    return (ops ? OPS_GET_PATHS : getPaths).has(path);
  }
  return method === "POST" && (ops ? OPS_POST_PATHS : postPaths).has(path);
}

/** The methods a sign-in page may offer: the operator console has no sign-up or recovery. */
function offered(config: ResolvedAuthConfig, data: AuthConfiguration): AuthConfiguration {
  if (config.client !== "ops") {
    return data;
  }
  const { password, emailOtp, phoneOtp, social } = data.methods;
  return {
    ...data,
    methods: {
      password: { ...password, signUp: false, reset: false },
      emailOtp: { ...emailOtp, signUp: false },
      phoneOtp: { ...phoneOtp, signIn: false, signUp: false },
      social: social.map((method) => ({ ...method, signUp: false })),
    },
  };
}

function json(body: object, status = 200) {
  return Response.json(body, { status });
}
function redirect(url: string) {
  return new Response(null, { status: 303, headers: { location: url } });
}
function invalid(): never {
  throw new AuthError("INVALID_REQUEST");
}
function input<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  return result.success ? result.data : invalid();
}
function upstream<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new AuthError("AUTH_UNAVAILABLE", 503);
  }
  return result.data;
}

/**
 * Same-origin JSON only: the Origin check and the custom header together stop cross-site form
 * posts and simple requests, so the cookies cannot be used by another site.
 */
async function parsePost(request: Request, origin: string) {
  const site = request.headers.get("sec-fetch-site");
  if (
    request.headers.get("origin") !== origin ||
    (site !== null && site !== "same-origin") ||
    request.headers.get("x-zaytra-auth") !== "1"
  ) {
    throw new AuthError("FORBIDDEN", 403);
  }
  if (
    request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json"
  ) {
    throw new AuthError("INVALID_REQUEST", 415);
  }
  const reader = request.body?.getReader();
  if (!reader) {
    invalid();
  }
  const parts: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    size += value.byteLength;
    if (size > maxBody) {
      await reader.cancel();
      throw new AuthError("INVALID_REQUEST", 413);
    }
    parts.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString("utf8")) as unknown;
  } catch {
    return invalid();
  }
}

class Context {
  readonly iam: HeadlessClient;
  constructor(
    readonly config: ResolvedAuthConfig,
    readonly request: Request,
    readonly cookies: AuthCookies,
    readonly cache: ConfigurationCache,
  ) {
    this.iam = new HeadlessClient(config, request, cookies);
  }
  page(name: keyof ResolvedAuthConfig["pages"], query = "") {
    return this.config.origin + this.config.pages[name] + query;
  }
  route(name: string) {
    return this.config.origin + this.config.basePath + "/" + name;
  }
}

/** Configuration changes rarely; cache it briefly per handler. */
class ConfigurationCache {
  private value?: { data: AuthConfiguration; expires: number };
  private pending?: Promise<AuthConfiguration>;
  get(iam: HeadlessClient) {
    if (this.value && this.value.expires > Date.now()) {
      return Promise.resolve(this.value.data);
    }
    const shared = this.pending;
    if (shared) {
      // Requests of other browsers share a load only when it works: a failure, such as the rate
      // limit of one IP address, is not theirs, so each of them asks IAM itself.
      return shared.catch(() => this.load(iam));
    }
    const task = this.load(iam);
    this.pending = task;
    const clear = () => {
      if (this.pending === task) {
        this.pending = undefined;
      }
    };
    task.then(clear, clear);
    return task;
  }
  private load(iam: HeadlessClient) {
    return iam.configuration().then((data) => {
      this.value = { data, expires: Date.now() + 30000 };
      return data;
    });
  }
}

/**
 * Exchange the code of a finished attempt. A sign-in needs a browser without a login; a
 * reverification needs the login it started from, must sign in the same subject and then ends the
 * stale session it replaces.
 */
async function complete(
  ctx: Context,
  current: Attempt,
  state: unknown,
  issuer: unknown,
  code: unknown,
): Promise<Authorization> {
  if (
    state !== current.state ||
    issuer !== ctx.config.issuer ||
    typeof code !== "string" ||
    !code ||
    code.length > 2048
  ) {
    invalid();
  }
  const session = await ctx.cookies.read(sessionCookie, login);
  const reverification = current.channel === "reverification";
  if (
    reverification
      ? !session || session.data.loginId !== current.loginId || !session.data.subject
      : session
  ) {
    throw new AuthError("LOGIN_CHANGED", 409);
  }
  ctx.cookies.clear(attemptPrefix + digest(current.state));
  const { subject: _, ...access } = await ctx.iam.exchange({
    code,
    attempt: current,
    subject: reverification ? session!.data.subject : undefined,
  });
  if (reverification) {
    // The new session replaces the stale one on this device.
    await endSession(ctx, session!.data).catch(() => undefined);
  }
  return access;
}

/** End the IAM session of a stored login: by its refresh token, or by its ID token without one. */
function endSession(ctx: Context, data: z.infer<typeof login>) {
  if (data.token !== "none") {
    return ctx.iam.headless("/logout", { refresh_token: data.token });
  }
  if (data.idToken) {
    return ctx.iam.headless("/logout", { id_token_hint: data.idToken });
  }
  return Promise.resolve({ status: "logged_out" } as Record<string, unknown>);
}

async function navigate(path: string, url: URL, ctx: Context) {
  const one = (key: string) => {
    const values = url.searchParams.getAll(key);
    if (values.length > 1) {
      invalid();
    }
    return values[0];
  };
  if (path === "verified") {
    const valid = one("email_verified") === "true" && !one("error");
    return redirect(ctx.page("verifyEmail", "?result=" + (valid ? "success" : "invalid")));
  }
  if (path === "reset-link" || path === "email-link") {
    const reset = path === "reset-link";
    const ticket = one(reset ? "token" : "ticket");
    const page = reset ? "resetPassword" : "confirmEmail";
    if (one("error") || !ticket || !(reset ? /^[\w.-]{16,2048}$/ : /^[\w-]{43}$/).test(ticket)) {
      return redirect(ctx.page(page, "?error=invalid"));
    }
    // GET only moves a proof into a short-lived HttpOnly envelope and strips it from the address.
    // A separate POST consumes it with the new password or the initiating session.
    await ctx.cookies.set(
      reset ? passwordCookie : emailCookie,
      { ticket },
      Math.floor(Date.now() / 1000) + 900,
    );
    return redirect(ctx.page(page));
  }
  const state = input(randomField, one("state"));
  const name = attemptPrefix + digest(state);
  const stored = await ctx.cookies.read(name, attempt);
  const issuer = one("iss");
  if (
    !stored ||
    stored.data.state !== state ||
    issuer !== ctx.config.issuer ||
    stored.data.channel === "recovery" ||
    stored.data.transaction !== undefined
  ) {
    invalid();
  }
  const code = one("code");
  const error = one("error");
  // A reverification starts on a page of a signed-in user and must return there, with the reason
  // of a failure, instead of the sign-in page.
  const backToPage = (failure: AuthErrorCode) => {
    const page = new URL(
      safeReturnUrl(stored.data.returnUrl, ctx.config.pages.account),
      ctx.config.origin,
    );
    page.searchParams.set(REVERIFICATION_ERROR_PARAM, failure);
    return redirect(page.href);
  };
  if (error && code === undefined) {
    ctx.cookies.clear(name);
    const reason = error === "account_not_linked" ? "account_not_linked" : "denied";
    if (stored.data.channel === "reverification") {
      return backToPage("ACCESS_DENIED");
    }
    return redirect(ctx.page("signIn", "?error=" + reason));
  }
  if (error !== undefined) {
    invalid();
  }
  if (stored.data.channel === "reverification") {
    try {
      await complete(ctx, stored.data, state, issuer, code);
    } catch (failure) {
      ctx.cookies.clear(name);
      return backToPage(failure instanceof AuthError ? failure.code : "AUTH_UNAVAILABLE");
    }
  } else {
    await complete(ctx, stored.data, state, issuer, code);
  }
  return redirect(
    ctx.config.origin + safeReturnUrl(stored.data.returnUrl, ctx.config.pages.afterSignIn),
  );
}

async function start(body: unknown, ctx: Context) {
  const parsed = input(
    z.discriminatedUnion("channel", [
      z
        .object({
          channel: z.literal("headless"),
          returnUrl: z.string().max(1024).optional(),
          // An explicit decision about offline access, bound to this attempt.
          consent: z.boolean(),
        })
        .strict(),
      z.object({ channel: z.literal("recovery") }).strict(),
      z
        .object({
          channel: z.literal("reverification"),
          returnUrl: z.string().max(1024).optional(),
        })
        .strict(),
    ]),
    body,
  );
  const { channel } = parsed;
  const ops = ctx.config.client === "ops";
  if (channel === "recovery" && ops) {
    invalid();
  }
  const session = await ctx.cookies.read(sessionCookie, login);
  let consent = false;
  if (channel === "headless") {
    if (session) {
      throw new AuthError("LOGIN_CHANGED", 409);
    }
    consent = ctx.config.offlineAccess === "consent" && parsed.consent === true;
  }
  let identity: Attempt["identity"];
  if (channel === "reverification") {
    if (!session?.data.subject) {
      throw new AuthError("SIGN_IN_REQUIRED", 401);
    }
    // Bind the attempt to the identifiers of the signed-in user, so a step cannot sign in, or
    // create, another account before the subject check.
    const user = await ctx.iam.user(
      await ctx.iam.accountToken(ctx.request.headers.get("authorization")),
    );
    identity = {
      ...(user.email ? { email: user.email.toLowerCase() } : {}),
      ...(user.phoneNumber ? { phone: user.phoneNumber } : {}),
    };
    // Keep the kind of session the user already agreed to, within the current policy.
    consent = session.data.token !== "none" && ctx.config.offlineAccess === "consent";
  }
  const fallback =
    channel === "reverification" && !ops ? ctx.config.pages.account : ctx.config.pages.afterSignIn;
  const current: Attempt = {
    startedAt: Date.now(),
    channel,
    state: random(),
    nonce: random(),
    verifier: random(),
    returnUrl: safeReturnUrl(channel === "recovery" ? undefined : parsed.returnUrl, fallback),
    ...(consent ? { consent } : {}),
    ...(channel === "reverification" ? { loginId: session!.data.loginId, identity } : {}),
  };
  const attemptId = digest(current.state);
  const issued = Math.floor(Date.now() / 1000);
  const result = await ctx.iam.begin(current);
  current.transaction = result.transaction;
  await ctx.cookies.set(attemptPrefix + attemptId, current, issued + result.ttl);
  return json({ attemptId });
}

async function step(body: unknown, ctx: Context) {
  const { attemptId, step: command } = input(
    z.object({ attemptId: randomField, step: steps }).strict(),
    body,
  );
  if (ctx.config.client === "ops" && !OPS_STEPS.has(command.kind)) {
    invalid();
  }
  const name = attemptPrefix + attemptId;
  const stored = await ctx.cookies.read(name, attempt);
  if (!stored || !stored.data.transaction) {
    throw new AuthError("TRANSACTION_EXPIRED");
  }
  const recovery = stored.data.channel === "recovery";
  const reverification = stored.data.channel === "reverification";
  if (recovery !== (command.kind === "password/forgot")) {
    invalid();
  }
  if (reverification && !REVERIFICATION_STEPS.has(command.kind)) {
    invalid();
  }
  if (command.kind === "two-factor/verify" && ctx.config.realm !== "platform") {
    // Two-factor sign-in belongs to the platform realms; application realms do not offer it.
    invalid();
  }
  if (reverification) {
    const identity = stored.data.identity ?? {};
    const email = "email" in command ? command.email.trim().toLowerCase() : undefined;
    const phone = "phoneNumber" in command ? command.phoneNumber.trim() : undefined;
    if (
      (email !== undefined && email !== identity.email) ||
      (phone !== undefined && phone !== identity.phone)
    ) {
      throw new AuthError("ACCESS_DENIED", 403);
    }
  }
  const session = recovery ? null : await ctx.cookies.read(sessionCookie, login);
  if (reverification ? session?.data.loginId !== stored.data.loginId : session) {
    throw new AuthError("LOGIN_CHANGED", 409);
  }
  const { kind, ...fields } = command;
  // IAM requires the verification page whenever verification is enabled and ignores it otherwise.
  const navigation: Record<string, string> = {};
  if (kind === "password/forgot") {
    navigation.reset_uri = ctx.route("reset-link");
  } else if (VERIFIED_STEPS.has(kind)) {
    navigation.verify_uri = ctx.route("verified");
  }
  const next = (transaction?: string) =>
    ctx.cookies.set(name, { ...stored.data, transaction }, stored.expiresAt);
  let result;
  try {
    result = await ctx.iam.headless("/transactions/" + stored.data.transaction + "/" + kind, {
      ...fields,
      ...navigation,
    });
  } catch (error) {
    if (error instanceof StepError && error.transaction) {
      await next(error.transaction);
    }
    if (error instanceof AuthError && error.code === "TRANSACTION_EXPIRED") {
      ctx.cookies.clear(name);
    }
    throw error;
  }
  if (recovery) {
    const response = upstream(z.object({ status: z.literal("reset_link_sent") }), result);
    ctx.cookies.clear(name);
    return json(response);
  }
  let outcome: LoginResult;
  if (result.status === "completed") {
    const access = await complete(ctx, stored.data, result.state, result.iss, result.code);
    outcome = { status: "completed", ...access };
  } else if (result.status === "redirect" && kind === "social/start") {
    const url = new URL(String(result.url));
    const launch = new URL(ctx.config.issuer + "/headless/v1/social/launch");
    if (
      url.origin + url.pathname !== launch.origin + launch.pathname ||
      url.username ||
      url.password ||
      !url.searchParams.get("ticket")
    ) {
      invalid();
    }
    // The social transaction is consumed: the callback carries only the state.
    await next();
    outcome = { status: "redirect", url: url.href };
  } else {
    await next(upstream(randomField, result.transaction_id));
    switch (result.status) {
      case "otp_sent":
        outcome = {
          status: "otp_sent",
          resendAfter: upstream(z.number(), result.resend_after),
          expiresIn: upstream(z.number(), result.expires_in),
        };
        break;
      case "verification_required":
        outcome = { status: "verification_required", method: "link" };
        break;
      case "two_factor_setup_required":
        if (ctx.config.realm !== "platform" || kind !== "password/sign-in" || reverification) {
          throw new AuthError("AUTH_UNAVAILABLE", 503);
        }
        outcome = {
          status: "two_factor_setup_required",
          ...upstream(z.object(factorSetup), result),
        };
        break;
      case "verification_sent":
      case "sign_in_required":
      case "two_factor_required":
        outcome = { status: result.status };
        break;
      default:
        throw new AuthError("AUTH_UNAVAILABLE", 503);
    }
  }
  return json(outcome);
}

async function account(action: AccountAction, body: unknown, ctx: Context) {
  const fields = { ...input(accountInputs[action], body) };
  if (action.startsWith("connections") || action === "profile/update") {
    if (ctx.config.realm !== "application") {
      throw new AuthError("NOT_FOUND", 404);
    }
  }
  if (action.startsWith("two-factor/") && ctx.config.realm !== "platform") {
    throw new AuthError("NOT_FOUND", 404);
  }
  const token = await ctx.iam.accountToken(ctx.request.headers.get("authorization"));
  if (action === "email/change") {
    fields.confirm_uri = ctx.route("email-link");
  }
  if (action === "email/confirm") {
    const link = await ctx.cookies.read(emailCookie, proof);
    if (!link) {
      throw new AuthError("INVALID_TICKET");
    }
    fields.ticket = link.data.ticket;
  }
  if (action === "connections/link") {
    fields.return_uri = ctx.page("account");
  }
  const read = action === "sessions" || action === "connections";
  let result;
  try {
    result = await ctx.iam.headless("/account/" + action, read ? undefined : fields, token);
  } catch (error) {
    if (
      SIGN_OUT_ACTIONS.has(action) &&
      error instanceof AuthError &&
      error.code === "AUTH_UNAVAILABLE"
    ) {
      // IAM may have ended the sessions already: forget this one and say so.
      ctx.cookies.clear(sessionCookie);
      ctx.cookies.clear(emailCookie);
      throw new AuthError("LOGOUT_UNCONFIRMED", 503);
    }
    throw error;
  }
  switch (action) {
    case "sessions": {
      const { reauthentication_required, canSetPassword, ...rest } = upstream(sessionList, result);
      return json({
        ...rest,
        canSetPassword: canSetPassword ?? false,
        reauthenticationRequired: reauthentication_required,
      });
    }
    case "connections": {
      const { providers, reauthentication_required } = upstream(connectionList, result);
      return json({ providers, reauthenticationRequired: reauthentication_required });
    }
    case "connections/link": {
      const { url } = upstream(z.object({ status: z.literal("redirect"), url: z.url() }), result);
      const launch = new URL(url);
      if (
        launch.origin + launch.pathname !==
          ctx.config.issuer + "/headless/v1/account/connections/launch" ||
        launch.username ||
        launch.password
      ) {
        throw new AuthError("AUTH_UNAVAILABLE", 503);
      }
      return json({ status: "redirect", url: launch.href });
    }
    case "two-factor/enable": {
      const setup = upstream(
        z.object({
          status: z.literal("setup"),
          ...factorSetup,
        }),
        result,
      );
      return json(setup);
    }
    case "two-factor/confirm":
    case "two-factor/disable": {
      const expected = action === "two-factor/confirm" ? "factor_enabled" : "factor_disabled";
      const changed = upstream(z.object({ status: z.literal(expected) }), result);
      ctx.cookies.clear(sessionCookie);
      ctx.cookies.clear(emailCookie);
      return json(changed);
    }
    case "sessions/revoke":
    case "sessions/revoke-others":
    case "sessions/revoke-all": {
      const revoked = upstream(
        z.object({ status: z.literal("revoked"), revoked: z.number().int().nonnegative() }),
        result,
      );
      if (action === "sessions/revoke-all") {
        ctx.cookies.clear(sessionCookie);
        ctx.cookies.clear(emailCookie);
      }
      return json(revoked);
    }
    default: {
      if (action === "email/confirm" || action === "email/cancel") {
        ctx.cookies.clear(emailCookie);
      }
      return json(upstream(statuses, result));
    }
  }
}

/** Accept an operator invitation as the signed-in platform user. */
async function acceptInvitation(body: unknown, ctx: Context) {
  if (ctx.config.client !== "admin") {
    throw new AuthError("NOT_FOUND", 404);
  }
  const { invitationId } = input(z.object({ invitationId: z.uuid() }).strict(), body);
  const token = await ctx.iam.accountToken(ctx.request.headers.get("authorization"));
  // The platform issuer, with any path prefix the deployment puts in front of it.
  const response = await ctx.config
    .fetch(ctx.config.endpoint + "/operator-invitations/accept", {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      credentials: "omit",
      signal: AbortSignal.timeout(ctx.config.timeout),
      headers: {
        authorization: "Bearer " + token,
        "content-type": "application/json",
        ...ctx.iam.endUserHeaders(),
      },
      body: JSON.stringify({ invitationId }),
    })
    .catch(() => {
      throw new AuthError("AUTH_UNAVAILABLE", 503);
    });
  if (response.status === 401) {
    throw new AuthError("TOKEN_INVALID", 401);
  }
  if (response.status === 403) {
    throw new AuthError("ACCESS_DENIED", 403);
  }
  if (response.status === 429) {
    const seconds = Number(response.headers.get("Retry-After"));
    throw new AuthError(
      "RATE_LIMITED",
      429,
      Number.isSafeInteger(seconds) && seconds > 0 && seconds <= 3600 ? seconds : undefined,
    );
  }
  if (response.status !== 204) {
    throw new AuthError("AUTH_UNAVAILABLE", 503);
  }
  return json({ accepted: true });
}

async function post(path: string, body: unknown, ctx: Context) {
  if (path === "operator-invitation") {
    return acceptInvitation(body, ctx);
  }
  if (path === "configuration") {
    input(empty, body);
    return json(offered(ctx.config, await ctx.cache.get(ctx.iam)));
  }
  if (path === "start") {
    return start(body, ctx);
  }
  if (path === "step") {
    return step(body, ctx);
  }
  if (path === "reset") {
    const { password } = input(z.object({ password: text }).strict(), body);
    const link = await ctx.cookies.read(passwordCookie, proof);
    if (!link) {
      throw new AuthError("INVALID_TICKET");
    }
    const response = await ctx.iam.headless("/password/reset", {
      password,
      token: link.data.ticket,
    });
    ctx.cookies.clear(passwordCookie);
    return json(upstream(z.object({ status: z.literal("password_reset") }), response));
  }
  if (path === "user") {
    input(empty, body);
    const token = await ctx.iam.accountToken(ctx.request.headers.get("authorization"));
    return json(await ctx.iam.user(token));
  }
  if (path.startsWith("account/")) {
    return account(path.slice("account/".length) as AccountAction, body, ctx);
  }
  const current = await ctx.cookies.read(sessionCookie, login);
  if (path === "refresh") {
    input(empty, body);
    if (!current || current.data.token === "none") {
      throw new AuthError("SIGN_IN_REQUIRED", 401);
    }
    try {
      const { subject: _, ...access } = await ctx.iam.exchange({
        ...current.data,
        expiresAt: current.expiresAt,
      });
      return json(access);
    } catch (error) {
      if (error instanceof AuthError && error.code === "SIGN_IN_REQUIRED") {
        ctx.cookies.clear(sessionCookie);
      }
      throw error;
    }
  }
  // logout and discard
  const { loginId } = input(z.object({ loginId: randomField.optional() }).strict(), body);
  if (current && loginId && current.data.loginId !== loginId) {
    throw new AuthError("LOGIN_CHANGED", 409);
  }
  if (path === "discard" && !loginId) {
    invalid();
  }
  ctx.cookies.clear(sessionCookie);
  ctx.cookies.clear(emailCookie);
  if (path === "discard" || !current) {
    return json({ status: "logged_out" });
  }
  try {
    const response = await endSession(ctx, current.data);
    if (response.status === "logged_out") {
      return json({ status: "logged_out" });
    }
  } catch {
    // The IAM response may have been lost. Never retry a command on the user's behalf.
  }
  throw new AuthError("LOGOUT_UNCONFIRMED", 503);
}

/** Where a failed GET navigation lands: the page that owns the flow, with a public error. */
function navigationFailure(config: ResolvedAuthConfig, path: string, issue: AuthError) {
  if (path === "callback") {
    let reason = "denied";
    if (issue.code === "AUTH_CONFIGURATION_ERROR") {
      reason = "config";
    } else if (issue.code === "AUTH_UNAVAILABLE" || issue.code === "RATE_LIMITED") {
      reason = "unavailable";
    }
    return config.pages.signIn + "?error=" + reason;
  }
  if (path === "reset-link") {
    return config.pages.resetPassword + "?error=invalid";
  }
  if (path === "email-link") {
    return config.pages.confirmEmail + "?error=invalid";
  }
  return config.pages.verifyEmail + "?result=invalid";
}

export type ZaytraAuthHandler = (request: Request) => Promise<Response>;

export interface ZaytraAuth {
  /** Route handler for `${basePath}/*`. Mount it for GET and POST. */
  handler: ZaytraAuthHandler;
  GET: ZaytraAuthHandler;
  POST: ZaytraAuthHandler;
  /**
   * Verify the `Authorization: Bearer` access token of a request to your own API. Resolves to
   * `null` when the request carries no valid token of this client.
   */
  getAuth(request: Request): Promise<{ userId: string; sessionId: string; claims: object } | null>;
  /** Whether the request carries a live session cookie of this handler. Cheap, no IAM call. */
  hasSession(request: Request): Promise<boolean>;
  /** The resolved configuration, for diagnostics. Secrets are not included. */
  readonly settings: Readonly<{
    origin: string;
    issuer: string;
    realm: ResolvedAuthConfig["realm"];
    basePath: string;
    redirectUri: string;
    scopes: string;
  }>;
}

/** Create the auth route handler of one realm. */
export function createZaytraAuth(options: ZaytraAuthOptions): ZaytraAuth {
  const config = resolveConfig(options);
  const cache = new ConfigurationCache();
  const prefix = config.basePath + "/";

  const handler: ZaytraAuthHandler = async (request) => {
    const url = new URL(request.url);
    const path = url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) : "";
    let cookies: AuthCookies | undefined;
    let response: Response;
    const isNavigation = request.method === "GET" && getPaths.has(path);
    try {
      if (!routable(config, request.method, path)) {
        response = json({ code: "NOT_FOUND" }, 404);
      } else if (
        request.headers.has("host") &&
        !config.allowedHosts.has(request.headers.get("host")!.toLowerCase())
      ) {
        // Servers pass the Host header; the request URL may name an internal address.
        response = json({ code: "NOT_FOUND" }, 404);
      } else {
        const body =
          request.method === "POST" ? await parsePost(request, config.origin) : undefined;
        cookies = new AuthCookies(config, request.headers.get("cookie") ?? "");
        const ctx = new Context(config, request, cookies, cache);
        response = isNavigation ? await navigate(path, url, ctx) : await post(path, body, ctx);
      }
    } catch (error) {
      const issue =
        error instanceof AuthError ? error : new AuthError("AUTH_CONFIGURATION_ERROR", 503);
      if (isNavigation) {
        // Never leave a one-time code or proof in the address bar on failure.
        response = redirect(config.origin + navigationFailure(config, path, issue));
      } else {
        response = json({ code: issue.code }, issue.status);
      }
      if (issue.retryAfter) {
        response.headers.set("Retry-After", String(issue.retryAfter));
      }
    }
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set("X-Content-Type-Options", "nosniff");
    return cookies?.apply(response) ?? response;
  };

  return {
    handler,
    GET: handler,
    POST: handler,
    async getAuth(request) {
      const bearer = /^Bearer ([\w.-]+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
      if (!bearer || bearer.length > 16384) {
        return null;
      }
      try {
        const { payload } = await verifyAccessToken(config, bearer);
        return { userId: payload.sub, sessionId: payload.sid, claims: payload };
      } catch (error) {
        if (error instanceof AuthError && error.status === 401) {
          return null;
        }
        throw error;
      }
    },
    async hasSession(request) {
      try {
        const cookies = new AuthCookies(config, request.headers.get("cookie") ?? "");
        return await cookies.signedIn();
      } catch {
        return false;
      }
    },
    settings: Object.freeze({
      origin: config.origin,
      issuer: config.issuer,
      realm: config.realm,
      basePath: config.basePath,
      redirectUri: config.redirectUri,
      scopes: config.scopes,
    }),
  };
}
