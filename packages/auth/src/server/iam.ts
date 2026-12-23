import { createHash, randomBytes } from "node:crypto";
import { createRemoteJWKSet, customFetch, errors, jwtVerify, type JWTPayload } from "jose";
import { z } from "zod";
import {
  AuthError,
  type AuthConfiguration,
  type AuthErrorCode,
  type Authorization,
  type User,
} from "../core/protocol.js";
import type { ResolvedAuthConfig } from "./config.js";
import { type Attempt, AuthCookies, login, randomField, sessionCookie } from "./cookies.js";

export const random = () => randomBytes(32).toString("base64url");
export const digest = (value: string) => createHash("sha256").update(value).digest("base64url");
const unavailable = () => new AuthError("AUTH_UNAVAILABLE", 503);
const misconfigured = () => new AuthError("AUTH_CONFIGURATION_ERROR", 503);
const responseFields = z.record(z.string(), z.unknown());
const flags = { signIn: z.boolean(), signUp: z.boolean() };
const codeMethod = z.object({ ...flags, codeLength: z.number().int().positive() });
const configuration = z.object({
  methods: z.object({
    password: z.object({
      ...flags,
      reset: z.boolean(),
      minLength: z.number().int().positive(),
      maxLength: z.number().int().positive(),
    }),
    emailOtp: codeMethod,
    phoneOtp: codeMethod.optional(),
    social: z.array(z.object({ provider: z.string(), signUp: z.boolean() })),
  }),
  requireFirstName: z.boolean(),
  emailVerificationRequired: z.boolean(),
});

const clientErrors = new Map<string, AuthErrorCode>([
  ["invalid_credentials", "INVALID_CREDENTIALS"],
  ["invalid_grant", "INVALID_CREDENTIALS"],
  ["user_exists", "EMAIL_TAKEN"],
  ["email_unavailable", "EMAIL_UNAVAILABLE"],
  ["email_unchanged", "EMAIL_UNCHANGED"],
  ["invalid_ticket", "INVALID_TICKET"],
  ["transaction_expired", "TRANSACTION_EXPIRED"],
  ["signup_disabled", "SIGNUP_DISABLED"],
  ["not_found", "METHOD_DISABLED"],
  ["verification_required", "VERIFICATION_REQUIRED"],
  ["access_denied", "ACCESS_DENIED"],
  ["insufficient_scope", "FORBIDDEN"],
  ["reauthentication_required", "REAUTHENTICATION_REQUIRED"],
  ["invalid_token", "TOKEN_INVALID"],
  ["password_exists", "PASSWORD_EXISTS"],
  ["last_login_method", "LAST_LOGIN_METHOD"],
  ["account_conflict", "ACCOUNT_CONFLICT"],
  ["session_not_found", "SESSION_NOT_FOUND"],
  ["current_session", "CURRENT_SESSION"],
]);

/** The rotated transaction reference stays inside the encrypted attempt even on errors. */
export class StepError extends AuthError {
  constructor(
    code: AuthErrorCode,
    status: number,
    readonly transaction?: string,
    retryAfter?: number,
  ) {
    super(code, status, retryAfter);
  }
}

function failure(response: Response, body: Record<string, unknown>, path: string): AuthError {
  const error = String(body.error);
  const retry = Number(response.headers.get("retry-after") ?? body.retry_after);
  const retryAfter = Number.isSafeInteger(retry) && retry > 0 ? retry : undefined;
  const transaction = randomField.safeParse(body.transaction_id).data;
  if (
    ["invalid_client", "invalid_target", "invalid_scope", "unauthorized_client"].includes(error)
  ) {
    return misconfigured();
  }
  if (response.status === 429) {
    return new StepError("RATE_LIMITED", 429, transaction, retryAfter);
  }
  if (error === "delivery_unavailable") {
    return new StepError("DELIVERY_UNAVAILABLE", 503, transaction, retryAfter);
  }
  if (response.status >= 500) {
    return new StepError("AUTH_UNAVAILABLE", 503, transaction, retryAfter);
  }
  if (path === "/oauth2/token") {
    return error === "invalid_grant" ? new AuthError("SIGN_IN_REQUIRED", 401) : misconfigured();
  }
  if (path === "/headless/v1/password/reset" && error === "invalid_grant") {
    return new AuthError("INVALID_TICKET");
  }
  if (response.status === 401 && path.startsWith("/headless/v1/account/")) {
    return new AuthError("SIGN_IN_REQUIRED", 401);
  }
  return new StepError(
    clientErrors.get(error) ?? "INVALID_REQUEST",
    response.status === 404 ? 404 : response.status,
    transaction,
    retryAfter,
  );
}

/**
 * One key set per handler: it fetches with the handler's own `fetch` and timeout, and a handler
 * created later (another realm, a test, a reloaded module) never inherits a stale set.
 */
const keySets = new WeakMap<ResolvedAuthConfig, ReturnType<typeof createRemoteJWKSet>>();
function keySet(config: ResolvedAuthConfig) {
  let keys = keySets.get(config);
  if (!keys) {
    keys = createRemoteJWKSet(new URL(config.endpoint + "/jwks"), {
      timeoutDuration: config.timeout,
      cooldownDuration: 30000,
      cacheMaxAge: 600000,
      [customFetch]: (input, init) => config.fetch(input, { ...init, redirect: "error" }),
    });
    keySets.set(config, keys);
  }
  return keys;
}

/** The actor claims that a token of this realm must carry. */
function assertActor(config: ResolvedAuthConfig, payload: JWTPayload) {
  if (config.realm === "application") {
    return (
      payload.actor_type === "application_user" &&
      typeof payload.application_id === "string" &&
      payload.application_id.toLowerCase() === config.applicationId
    );
  }
  return payload.actor_type === "platform_user" && payload.application_id === undefined;
}

export interface VerifiedAccess {
  payload: JWTPayload & { sub: string; sid: string };
  authorization: Authorization;
}

/** Verify an access token of this client and resource. */
export async function verifyAccessToken(
  config: ResolvedAuthConfig,
  accessToken: string,
): Promise<VerifiedAccess> {
  const { issuer, resource, clientId } = config;
  try {
    const { payload, protectedHeader } = await jwtVerify(accessToken, keySet(config), {
      algorithms: ["EdDSA"],
      issuer,
      audience: resource,
      typ: "at+jwt",
      requiredClaims: ["sub", "sid", "iat", "exp"],
    });
    if (
      !protectedHeader.kid ||
      payload.aud !== resource ||
      payload.azp !== clientId ||
      payload.client_id !== clientId ||
      !assertActor(config, payload) ||
      typeof payload.sub !== "string" ||
      !payload.sub ||
      typeof payload.sid !== "string" ||
      !payload.sid ||
      !payload.iat ||
      payload.iat > Date.now() / 1000 + 30 ||
      !payload.exp ||
      payload.exp <= payload.iat
    ) {
      throw new Error("Unexpected access token claims");
    }
    const loginId = digest(JSON.stringify([issuer, payload.sub, payload.sid]));
    return {
      payload: payload as VerifiedAccess["payload"],
      authorization: { accessToken, expiresAt: payload.exp * 1000, loginId },
    };
  } catch (error) {
    if (error instanceof AuthError) {
      throw error;
    }
    // A key set that cannot be fetched or read (timeout, network, 5xx, broken JSON) is a
    // temporary IAM problem; everything else is a bad token.
    if (
      error instanceof errors.JWKSTimeout ||
      error instanceof errors.JWKSInvalid ||
      error instanceof TypeError ||
      error instanceof SyntaxError ||
      (error instanceof errors.JOSEError && error.code === "ERR_JOSE_GENERIC")
    ) {
      throw unavailable();
    }
    throw new AuthError(
      error instanceof errors.JWTExpired ? "TOKEN_EXPIRED" : "TOKEN_INVALID",
      401,
    );
  }
}

/** IAM calls for a single incoming request. Only fixed paths can receive client credentials. */
export class HeadlessClient {
  private headers?: Record<string, string>;

  constructor(
    readonly config: ResolvedAuthConfig,
    private readonly request: Request,
    private readonly cookies: AuthCookies,
  ) {}

  /**
   * Client credentials and the end user's address. Resolved on the first IAM call, so routes that
   * only move a proof into a cookie work without the ingress header.
   */
  /** The end user's address and agent, for IAM limits and audit. */
  endUserHeaders(): Record<string, string> {
    const { authorization: _, ...headers } = this.clientHeaders;
    return headers;
  }

  private get clientHeaders(): Record<string, string> {
    this.headers ??= {
      authorization:
        "Basic " +
        Buffer.from(
          encodeURIComponent(this.config.clientId) +
            ":" +
            encodeURIComponent(this.config.clientSecret),
        ).toString("base64"),
      "zaytra-end-user-ip": this.config.clientIp(this.request),
      "zaytra-end-user-agent": (this.request.headers.get("user-agent") ?? "").slice(0, 512),
    };
    return this.headers;
  }

  private async send(path: string, init: RequestInit = {}) {
    let response: Response;
    try {
      response = await this.config.fetch(this.config.endpoint + path, {
        ...init,
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        signal: AbortSignal.timeout(this.config.timeout),
      });
    } catch {
      throw unavailable();
    }
    const parsed = responseFields.safeParse(await response.json().catch(() => ({})));
    if (!parsed.success) {
      throw unavailable();
    }
    if (!response.ok) {
      throw failure(response, parsed.data, path);
    }
    return parsed.data;
  }

  headless(path: string, body?: object, token?: string) {
    return this.send("/headless/v1" + path, {
      method: body ? "POST" : "GET",
      headers: {
        ...this.clientHeaders,
        ...(token ? { "zaytra-end-user-access-token": token } : {}),
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body && JSON.stringify(body),
    });
  }

  async configuration(): Promise<AuthConfiguration> {
    const result = configuration.safeParse(await this.headless("/configuration"));
    if (!result.success) {
      throw misconfigured();
    }
    const { methods, requireFirstName, emailVerificationRequired } = result.data;
    return {
      realm: this.config.realm,
      session: { offlineAccess: this.config.offlineAccess, maxAge: this.config.maxSessionAge },
      methods: {
        ...methods,
        phoneOtp: methods.phoneOtp ?? { signIn: false, signUp: false, codeLength: 6 },
      },
      requireFirstName,
      emailVerificationRequired,
    };
  }

  async begin(attempt: Attempt) {
    const start = await this.headless("/transactions", {
      redirect_uri: this.config.redirectUri,
      resource: this.config.resource,
      state: attempt.state,
      nonce: attempt.nonce,
      scope:
        attempt.channel === "recovery"
          ? "openid email"
          : this.config.scopes + (attempt.consent ? " offline_access" : ""),
      code_challenge_method: "S256",
      code_challenge: digest(attempt.verifier),
    });
    const transaction = randomField.safeParse(start.transaction_id);
    if (
      !transaction.success ||
      typeof start.expires_in !== "number" ||
      !Number.isSafeInteger(start.expires_in)
    ) {
      throw misconfigured();
    }
    return { transaction: transaction.data, ttl: Math.min(1800, start.expires_in) };
  }

  /** The bearer must belong to the session stored in this browser. */
  async accountToken(header: string | null) {
    const bearer = /^Bearer ([\w.-]+)$/i.exec(header ?? "")?.[1];
    if (!bearer || bearer.length > 16384) {
      throw new AuthError("TOKEN_INVALID", 401);
    }
    const current = await this.cookies.read(sessionCookie, login);
    if (!current) {
      throw new AuthError("SIGN_IN_REQUIRED", 401);
    }
    const { authorization } = await verifyAccessToken(this.config, bearer);
    if (current.data.loginId !== authorization.loginId) {
      throw new AuthError("LOGIN_CHANGED", 409);
    }
    return bearer;
  }

  async user(token: string): Promise<User> {
    const claims = await this.send("/oauth2/userinfo", {
      method: "GET",
      headers: { authorization: "Bearer " + token },
    }).catch((error: unknown) => {
      if (error instanceof AuthError && error.status === 401) {
        throw new AuthError("SIGN_IN_REQUIRED", 401);
      }
      throw error;
    });
    const text = (value: unknown) => (typeof value === "string" && value.trim() ? value : null);
    if (typeof claims.sub !== "string" || !claims.sub) {
      throw unavailable();
    }
    const name = text(claims.name);
    const [first, ...rest] = name?.split(" ") ?? [];
    return {
      id: claims.sub,
      email: text(claims.email),
      emailVerified: claims.email_verified === true,
      name,
      firstName: text(claims.given_name) ?? first ?? null,
      lastName: text(claims.family_name) ?? (rest.length ? rest.join(" ") : null),
      imageUrl: text(claims.picture),
      phoneNumber: text(claims.phone_number),
      phoneNumberVerified: claims.phone_number_verified === true,
    };
  }

  async exchange(
    input:
      | { code: string; attempt: Attempt; subject?: string }
      | { token: string; loginId: string; expiresAt: number },
  ): Promise<Authorization & { subject: string }> {
    const issued = Math.floor(Date.now() / 1000);
    const { issuer, clientId, resource } = this.config;
    const body: Record<string, string> =
      "code" in input
        ? {
            grant_type: "authorization_code",
            code: input.code,
            code_verifier: input.attempt.verifier,
            redirect_uri: this.config.redirectUri,
            resource,
          }
        : { grant_type: "refresh_token", refresh_token: input.token, resource };
    const tokens = await this.send("/oauth2/token", {
      method: "POST",
      headers: { ...this.clientHeaders, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(body),
    });
    try {
      // A valid rotation may arrive in the last fractional second of the IAM session.
      if ("token" in input && (input.expiresAt * 1000 <= Date.now() || tokens.expires_in === 0)) {
        throw new AuthError("SIGN_IN_REQUIRED", 401);
      }
      if (
        typeof tokens.access_token !== "string" ||
        tokens.token_type !== "Bearer" ||
        !Number.isSafeInteger(tokens.expires_in) ||
        Number(tokens.expires_in) < 1
      ) {
        throw misconfigured();
      }
      const { payload, authorization } = await verifyAccessToken(this.config, tokens.access_token);
      if ("code" in input) {
        if (typeof tokens.id_token !== "string") {
          throw misconfigured();
        }
        const id = await jwtVerify(tokens.id_token, keySet(this.config), {
          algorithms: ["EdDSA"],
          issuer,
          audience: clientId,
          requiredClaims: ["sub", "exp", "iat", "nonce"],
        });
        if (
          !id.protectedHeader.kid ||
          id.protectedHeader.typ === "at+jwt" ||
          id.payload.aud !== clientId ||
          id.payload.sub !== payload.sub ||
          !assertActor(this.config, id.payload) ||
          (id.payload.azp !== undefined && id.payload.azp !== clientId) ||
          (id.payload.sid !== undefined && id.payload.sid !== payload.sid) ||
          id.payload.nonce !== input.attempt.nonce ||
          !id.payload.iat ||
          id.payload.iat > Date.now() / 1000 + 30 ||
          (id.payload.at_hash !== undefined &&
            id.payload.at_hash !==
              createHash("sha512")
                .update(tokens.access_token)
                .digest()
                .subarray(0, 32)
                .toString("base64url"))
        ) {
          throw misconfigured();
        }
        if (input.subject !== undefined && input.subject !== payload.sub) {
          // Reverification must sign the same user in again.
          throw new AuthError("ACCESS_DENIED", 403);
        }
        if (input.attempt.consent && !tokens.refresh_token) {
          // The user agreed to stay signed in; a response without a refresh token is incomplete.
          throw misconfigured();
        }
      } else if (input.loginId !== authorization.loginId) {
        throw misconfigured();
      }
      const rotated = tokens.refresh_token;
      if (rotated !== undefined) {
        if (
          typeof rotated !== "string" ||
          !rotated ||
          !Number.isSafeInteger(tokens.refresh_token_expires_in) ||
          Number(tokens.refresh_token_expires_in) < 0
        ) {
          throw misconfigured();
        }
        const expiresAt = Math.min(
          issued + Number(tokens.refresh_token_expires_in),
          issued + this.config.maxSessionAge,
          "expiresAt" in input ? input.expiresAt : Infinity,
        );
        await this.cookies.set(
          sessionCookie,
          { token: rotated, loginId: authorization.loginId, subject: payload.sub },
          expiresAt,
        );
      } else if ("code" in input) {
        // Without offline access the session ends with the access token. The ID token lets a
        // sign-out end the IAM session too.
        const idToken =
          typeof tokens.id_token === "string" && tokens.id_token.length <= 2048
            ? tokens.id_token
            : undefined;
        await this.cookies.set(
          sessionCookie,
          { token: "none", loginId: authorization.loginId, subject: payload.sub, idToken },
          Math.floor(authorization.expiresAt / 1000),
        );
      }
      return { ...authorization, subject: payload.sub };
    } catch (error) {
      // A partial first exchange must not leave the new device signed in.
      if ("code" in input) {
        let hint: Record<string, string> | undefined;
        if (typeof tokens.refresh_token === "string" && tokens.refresh_token) {
          hint = { refresh_token: tokens.refresh_token };
        } else if (typeof tokens.id_token === "string") {
          hint = { id_token_hint: tokens.id_token };
        }
        if (hint) {
          await this.headless("/logout", hint).catch(() => undefined);
        }
      }
      if (
        "token" in input &&
        error instanceof AuthError &&
        ["SIGN_IN_REQUIRED", "TRANSACTION_EXPIRED", "TOKEN_EXPIRED"].includes(error.code)
      ) {
        throw new AuthError("SIGN_IN_REQUIRED", 401);
      }
      if (
        error instanceof AuthError &&
        (error.status === 431 || error.status === 503 || error.code === "ACCESS_DENIED")
      ) {
        throw error;
      }
      throw misconfigured();
    }
  }
}
