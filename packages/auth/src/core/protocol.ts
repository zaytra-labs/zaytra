/**
 * The browser contract of `@zaytra/auth`. IAM client credentials, authorization transactions
 * and refresh tokens stay on the application server; the browser holds only a short-lived access
 * token in memory and sends same-origin JSON requests to the auth route handler.
 */

/** The realm the handler signs users in to. */
export type AuthRealmKind = "application" | "platform";

export interface Authorization {
  accessToken: string;
  /** Milliseconds since the epoch. */
  expiresAt: number;
  /** Opaque, stable for one sign-in on this device. */
  loginId: string;
}

export interface SignInMethodFlags {
  signIn: boolean;
  signUp: boolean;
}

/** How the route handler keeps a session across page loads. */
export interface SessionPolicy {
  /**
   * `consent`: the sign-in screen tells the user that continuing keeps them signed in, and only then
   * does the handler request offline access. `never`: the session ends with the access token.
   */
  offlineAccess: "consent" | "never";
  /** Upper bound of a session on this device, in seconds. */
  maxAge: number;
}

export interface AuthConfiguration {
  realm: AuthRealmKind;
  session: SessionPolicy;
  methods: {
    password: SignInMethodFlags & { reset: boolean; minLength: number; maxLength: number };
    emailOtp: SignInMethodFlags & { codeLength: number };
    phoneOtp: SignInMethodFlags & { codeLength: number };
    social: { provider: string; signUp: boolean }[];
  };
  requireFirstName: boolean;
  emailVerificationRequired: boolean;
}

export type LoginStep =
  | { kind: "password/sign-in"; email: string; password: string }
  | {
      kind: "password/sign-up";
      email: string;
      password: string;
      firstName?: string;
      lastName?: string;
    }
  | { kind: "password/forgot" | "email-verification/resend" | "email-otp/send"; email: string }
  | { kind: "email-otp/verify"; email: string; otp: string }
  | { kind: "phone-otp/send"; phoneNumber: string }
  | { kind: "phone-otp/verify"; phoneNumber: string; code: string }
  | { kind: "social/start"; provider: string }
  /** The second factor of a platform user: a code from the authenticator app or a backup code. */
  | { kind: "two-factor/verify"; method: "totp" | "backup"; code: string };

export type LoginStepKind = LoginStep["kind"];

export type LoginResult =
  | ({ status: "completed" } & Authorization)
  | { status: "otp_sent"; resendAfter: number; expiresIn: number }
  | { status: "verification_required"; method: "link" }
  | { status: "sign_in_required" | "verification_sent" | "reset_link_sent" }
  /** The password was right; the user must now enter their second factor. */
  | { status: "two_factor_required" }
  /** One-time platform enrollment material. Confirm a TOTP and start a fresh sign-in. */
  | { status: "two_factor_setup_required"; totpURI: string; backupCodes: string[] }
  | { status: "redirect"; url: string };

/**
 * A sign-in attempt. `headless` signs in, `recovery` can only request a password reset link, and
 * `reverification` signs the current user in again to refresh a stale session in place.
 */
export type AttemptChannel = "headless" | "recovery" | "reverification";

export type StartAttempt =
  | {
      channel: "headless";
      returnUrl?: string;
      /** The user's decision about staying signed in; required, also when it is `false`. */
      consent: boolean;
    }
  | { channel: "recovery" }
  | { channel: "reverification"; returnUrl?: string };

export interface User {
  id: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  firstName: string | null;
  lastName: string | null;
  imageUrl: string | null;
  phoneNumber: string | null;
  phoneNumberVerified: boolean;
}

export interface DeviceSession {
  id: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  ipAddress: string | null;
  userAgent: string | null;
  isCurrent: boolean;
}

export interface AccountSessions {
  sessions: DeviceSession[];
  reauthenticationRequired: boolean;
  canChangePassword: boolean;
  canSetPassword: boolean;
  canChangeEmail: boolean;
  emailChangePending: boolean;
  emailConfirmationRequired: boolean;
  /** Platform realms only: whether the user signs in with a second factor. */
  twoFactorEnabled?: boolean;
  /** A required authenticator cannot be removed by the user. */
  requireMfa?: boolean;
}

export type ConnectionStatus = "connected" | "not_connected" | "conflict";

export interface AccountConnections {
  providers: { provider: string; enabled: boolean; status: ConnectionStatus }[];
  reauthenticationRequired: boolean;
}

type Revoked = { status: "revoked"; revoked: number };

/** Account self-service actions, keyed by their path under `account/`. */
export interface AccountActions {
  sessions: { input: Record<string, never>; result: AccountSessions };
  "sessions/revoke": { input: { sessionId: string }; result: Revoked };
  "sessions/revoke-others": { input: Record<string, never>; result: Revoked };
  "sessions/revoke-all": { input: Record<string, never>; result: Revoked };
  "password/change": {
    input: { currentPassword: string; newPassword: string };
    result: { status: "password_changed" };
  };
  "password/set": { input: { newPassword: string }; result: { status: "password_set" } };
  "email/change": {
    input: { currentPassword: string; newEmail: string };
    result: { status: "verification_required" | "email_changed" };
  };
  "email/confirm": { input: Record<string, never>; result: { status: "email_changed" } };
  "email/cancel": { input: Record<string, never>; result: { status: "cancelled" } };
  "profile/update": {
    input: { firstName: string; lastName: string | null };
    result: { status: "profile_updated" };
  };
  connections: { input: Record<string, never>; result: AccountConnections };
  "connections/link": { input: { provider: string }; result: { status: "redirect"; url: string } };
  "connections/unlink": { input: { provider: string }; result: { status: "unlinked" } };
  /** Platform realms: start the setup; nothing changes until `two-factor/confirm`. */
  "two-factor/enable": {
    input: { password: string };
    result: { status: "setup"; totpURI: string; backupCodes: string[] };
  };
  /** Ends every session of the user, this one included. */
  "two-factor/confirm": { input: { code: string }; result: { status: "factor_enabled" } };
  /** Ends every session of the user, this one included. */
  "two-factor/disable": { input: { password: string }; result: { status: "factor_disabled" } };
}

export type AccountAction = keyof AccountActions;

export const ACCOUNT_ACTIONS = [
  "sessions",
  "sessions/revoke",
  "sessions/revoke-others",
  "sessions/revoke-all",
  "password/change",
  "password/set",
  "email/change",
  "email/confirm",
  "email/cancel",
  "profile/update",
  "connections",
  "connections/link",
  "connections/unlink",
  "two-factor/enable",
  "two-factor/confirm",
  "two-factor/disable",
] as const satisfies readonly AccountAction[];

export const AUTH_ERROR_CODES = [
  "SIGN_IN_REQUIRED",
  "SESSION_INVALID",
  "GRANT_REVOKED",
  "TENANT_SUSPENDED",
  "ADMIN_CONTEXT_SCOPE_INVALID",
  "INVALID_CREDENTIALS",
  "INVALID_REQUEST",
  "EMAIL_TAKEN",
  "EMAIL_UNAVAILABLE",
  "EMAIL_UNCHANGED",
  "INVALID_TICKET",
  "TRANSACTION_EXPIRED",
  "SIGNUP_DISABLED",
  "METHOD_DISABLED",
  "VERIFICATION_REQUIRED",
  "TOKEN_INVALID",
  "TOKEN_EXPIRED",
  "LOGIN_CHANGED",
  "FORBIDDEN",
  "REAUTHENTICATION_REQUIRED",
  "REVERIFIED",
  "PASSWORD_EXISTS",
  "LAST_LOGIN_METHOD",
  "ACCOUNT_CONFLICT",
  "SESSION_NOT_FOUND",
  "CURRENT_SESSION",
  "RATE_LIMITED",
  "ACCESS_DENIED",
  "DELIVERY_UNAVAILABLE",
  "AUTH_UNAVAILABLE",
  "AUTH_CONFIGURATION_ERROR",
  "LOGOUT_UNCONFIRMED",
  "NOT_FOUND",
] as const;

export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[number];

const AUTH_ERROR = Symbol.for("zaytra.auth.error");

/**
 * An expected failure with a stable `code`. Each entry of the package is bundled on its own, so
 * `instanceof` checks a global brand instead of the class identity: an error thrown by
 * `@zaytra/auth/react` is still an `AuthError` of `@zaytra/auth`.
 */
export class AuthError extends Error {
  static override [Symbol.hasInstance](value: unknown): boolean {
    return typeof value === "object" && value !== null && AUTH_ERROR in value;
  }

  constructor(
    readonly code: AuthErrorCode,
    readonly status = 400,
    /** Seconds to wait before retrying, when the server reported it. */
    readonly retryAfter?: number,
  ) {
    super(code);
    this.name = "AuthError";
    // A runtime brand only: a typed symbol property would differ between declaration rollups.
    Object.defineProperty(this, AUTH_ERROR, { value: true });
  }
}

export function isAuthErrorCode(value: unknown): value is AuthErrorCode {
  return typeof value === "string" && (AUTH_ERROR_CODES as readonly string[]).includes(value);
}

/**
 * Query parameter with the error code of a social reverification that failed after the provider
 * redirect. The provider shows it and removes it from the address.
 */
export const REVERIFICATION_ERROR_PARAM = "reverify_error";

/** Query values that the handler appends when it returns the browser to an application page. */
export const NAVIGATION_RESULTS = {
  /** Sign-in page: `?error=` after a failed social sign-in. */
  signInError: ["denied", "account_not_linked", "unavailable", "config"],
  /** Email verification page: `?result=`. */
  verification: ["success", "invalid"],
  /** Account page after linking a provider: IAM's `connection` or `connection_error`. */
  connectionErrors: [
    "access_denied",
    "email_mismatch",
    "account_conflict",
    "reauthentication_required",
    "linking_failed",
  ],
} as const;

/**
 * Codes that a resource server (for example the GraphQL gateway) returns for a token, and the HTTP
 * status it uses. `AuthClient.handleError` turns them into session changes.
 */
export const RESOURCE_ERROR_STATUS: Partial<Record<AuthErrorCode, number>> = {
  TOKEN_EXPIRED: 401,
  TOKEN_INVALID: 401,
  SESSION_INVALID: 401,
  GRANT_REVOKED: 401,
  FORBIDDEN: 403,
  ADMIN_CONTEXT_SCOPE_INVALID: 403,
  TENANT_SUSPENDED: 403,
  REAUTHENTICATION_REQUIRED: 403,
  RATE_LIMITED: 429,
  AUTH_UNAVAILABLE: 503,
  AUTH_CONFIGURATION_ERROR: 503,
};

/** Reserved auth pages never become a post-sign-in destination. */
const RESERVED_PAGES =
  /^\/(?:api|_next|sign-in|sign-up|reset-password|forgot-password|verify-email)(?:\/|$)/iu;

/**
 * A post-sign-in destination is a local path of this origin. Anything else becomes `fallback`.
 * The check rejects protocol-relative and backslash paths, control characters, encoded separators
 * and the auth pages themselves, so a crafted link cannot leave the application.
 */
export function safeReturnUrl(value: string | null | undefined, fallback = "/"): string {
  if (!value || value.length > 1024 || !value.startsWith("/") || /[\\\p{Cc}]/u.test(value)) {
    return fallback;
  }
  try {
    const base = "https://return.invalid";
    const url = new URL(value, base);
    const path = decodeURIComponent(url.pathname);
    if (
      url.origin !== base ||
      !/^\/(?:[^/\\]|$)/u.test(path) ||
      /[\\\p{Cc}]|%(?:2f|5c|25)/iu.test(url.pathname) ||
      // Encoded control characters, such as `/%0a/`, are rejected after decoding too.
      /\p{Cc}/u.test(path) ||
      RESERVED_PAGES.test(path)
    ) {
      return fallback;
    }
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}
