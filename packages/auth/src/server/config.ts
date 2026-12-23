import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { AuthError, type AuthRealmKind, type SessionPolicy } from "../core/protocol.js";

/** Login scopes requested by every sign-in. `offline_access` is added only with consent. */
const LOGIN_SCOPES = ["openid", "profile", "email"] as const;
/** Account scopes that the components use. IAM grants only those its client is allowed to hold. */
const APPLICATION_ACCOUNT_SCOPES = [
  "account.sessions.read",
  "account.sessions.revoke",
  "account.credentials.write",
  "account.connections.read",
  "account.connections.write",
  "account.profile.write",
] as const;
const PLATFORM_ACCOUNT_SCOPES = [
  "account.sessions.read",
  "account.sessions.revoke",
  "account.credentials.write",
] as const;

export interface ZaytraAuthPages {
  /** Sign-in page. Receives `?error=` after a failed social sign-in. Default `/sign-in`. */
  signIn?: string;
  /** New password page opened from the reset email. Default `/reset-password`. */
  resetPassword?: string;
  /** Email verification result page. Receives `?result=success|invalid`. Default `/verify-email`. */
  verifyEmail?: string;
  /** Email change confirmation page. Default `/confirm-email`. */
  confirmEmail?: string;
  /** Account page that linking a provider returns to. Default `/account`. */
  account?: string;
  /** Destination after sign-in when the attempt has no return URL. Default `/`. */
  afterSignIn?: string;
}

export interface ZaytraAuthOptions {
  /**
   * The public IAM issuer of the realm: `https://api.example.com/auth/applications/<id>` for an
   * application, `.../auth/platform` for Admin or `.../auth/ops` for an operator console.
   */
  issuer: string;
  /**
   * Origin that this server uses to reach IAM, when it differs from the public issuer origin (for
   * example a private network address, which may use plain HTTP). The issuer path is kept.
   */
  internalUrl?: string;
  /** The confidential web client of the realm. */
  clientId: string;
  clientSecret: string;
  /**
   * Token audience. Default: `urn:zaytra:application:<id>`, `urn:zaytra:admin` for the platform
   * issuer and `urn:zaytra:ops` for the operator issuer.
   */
  resource?: string;
  /** Public origin of this application, for example `https://app.example.com`. */
  origin: string;
  /** Path that the auth route handler is mounted at. Default `/api/auth`. */
  basePath?: string;
  /**
   * Secrets that encrypt the auth cookies, newest first. Each must have at least 32 characters.
   * Keep older secrets for the session lifetime after rotation. Give `secret` or `cookieKeys`.
   */
  secret?: string | readonly string[];
  /**
   * Raw 32-byte A256GCM keys by key ID, with `activeKey` naming the one that encrypts new cookies.
   * For deployments that manage cookie keys themselves, such as Admin.
   */
  cookieKeys?: ReadonlyMap<string, Uint8Array>;
  activeKey?: string;
  /**
   * Request header that carries the end-user IP and that the ingress in front of this server
   * overwrites. Its rightmost entry is used. Without it (and without `clientIp`) the rightmost
   * `X-Forwarded-For` entry is used, then `127.0.0.1`.
   */
  clientIpHeader?: string;
  /** End-user IP for IAM rate limits, when a header is not enough. */
  clientIp?: (request: Request) => string | null | undefined;
  /**
   * Offline access keeps a user signed in across page loads. `consent` (default) tells the user on
   * the sign-in screen and requests it only when they continue; `never` ends the session with the
   * access token.
   */
  offlineAccess?: SessionPolicy["offlineAccess"];
  /** Hosts this handler answers for. Default: the host of `origin`. */
  allowedHosts?: readonly string[];
  /** Scopes requested at sign-in. Default: login scopes and the account scopes of the realm. */
  scopes?: readonly string[];
  pages?: ZaytraAuthPages;
  /** Upper bound of a session on this device, in seconds. Default 7 days. */
  maxSessionAge?: number;
  /** Request timeout for IAM calls, in milliseconds. Default 10 seconds. */
  timeout?: number;
  /** Custom fetch, for tests and instrumentation. */
  fetch?: typeof fetch;
}

export interface ResolvedAuthConfig {
  issuer: string;
  /** Issuer URL that server calls use. */
  endpoint: string;
  realm: AuthRealmKind;
  /** `application`, `admin` or `ops`: the actor and client family of the issuer. */
  client: "application" | "admin" | "ops";
  applicationId?: string;
  clientId: string;
  clientSecret: string;
  resource: string;
  origin: string;
  basePath: string;
  redirectUri: string;
  /** Scopes without `offline_access`. */
  scopes: string;
  cookieKeys: Map<string, Uint8Array>;
  activeKey: string;
  clientIp: (request: Request) => string;
  offlineAccess: SessionPolicy["offlineAccess"];
  allowedHosts: ReadonlySet<string>;
  pages: Required<ZaytraAuthPages>;
  maxSessionAge: number;
  timeout: number;
  fetch: typeof fetch;
}

function fail(message: string): never {
  throw new Error("Invalid Zaytra auth configuration: " + message);
}

function normalizeOrigin(value: string, name: string, privateNetwork = false) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    fail(name + " must be an absolute URL");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    fail(name + " must use HTTPS");
  }
  if (
    url.protocol === "http:" &&
    !privateNetwork &&
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  ) {
    fail(name + " must use HTTPS outside localhost");
  }
  return url;
}

function page(value: string | undefined, fallback: string, name: string) {
  const path = value ?? fallback;
  if (!/^\/(?:[^/\\]|$)/u.test(path) || /[?#\s]/u.test(path)) {
    fail("pages." + name + " must be a local path without a query");
  }
  return path;
}

/** The rightmost forwarded address is the one appended by the proxy in front of this server. */
export function forwardedClientIp(request: Request): string | undefined {
  const forwarded = request.headers.get("x-forwarded-for");
  const candidate = forwarded?.split(",").at(-1)?.trim() || request.headers.get("x-real-ip");
  return candidate && isIP(candidate) ? candidate : undefined;
}

function resolveKeys(options: ZaytraAuthOptions) {
  const cookieKeys = new Map<string, Uint8Array>();
  if (options.cookieKeys) {
    for (const [kid, key] of options.cookieKeys) {
      if (key.byteLength !== 32) {
        fail("cookieKeys must hold 32-byte keys");
      }
      cookieKeys.set(kid, key);
    }
    if (!options.activeKey || !cookieKeys.has(options.activeKey)) {
      fail("activeKey must name one of cookieKeys");
    }
    return { cookieKeys, activeKey: options.activeKey };
  }
  const secrets =
    typeof options.secret === "string" ? [options.secret] : [...(options.secret ?? [])];
  if (!secrets.length || secrets.some((secret) => secret.length < 32)) {
    fail("secret must contain at least 32 characters");
  }
  let activeKey: string | undefined;
  for (const secret of secrets) {
    const key = new Uint8Array(
      createHash("sha256")
        .update("zaytra-auth:" + secret)
        .digest(),
    );
    const kid = createHash("sha256").update(key).digest("base64url").slice(0, 12);
    cookieKeys.set(kid, key);
    activeKey ??= kid;
  }
  return { cookieKeys, activeKey: activeKey! };
}

export function resolveConfig(options: ZaytraAuthOptions): ResolvedAuthConfig {
  const issuerUrl = normalizeOrigin(options.issuer, "issuer");
  if (issuerUrl.search || issuerUrl.hash || issuerUrl.username || issuerUrl.password) {
    fail("issuer must not contain credentials, a query or a fragment");
  }
  const path = issuerUrl.pathname.replace(/\/+$/u, "");
  const issuer = issuerUrl.origin + path;
  const application = /\/auth\/applications\/([0-9a-f-]{36})$/iu.exec(path);
  const platform = /\/auth\/(platform|ops)$/u.exec(path)?.[1];
  if (!application && !platform) {
    fail("issuer must end with /auth/applications/<id>, /auth/platform or /auth/ops");
  }
  let client: ResolvedAuthConfig["client"] = "application";
  if (!application) {
    client = platform === "ops" ? "ops" : "admin";
  }
  const realm: AuthRealmKind = application ? "application" : "platform";
  const applicationId = application?.[1]?.toLowerCase();
  const internal = options.internalUrl
    ? // A private address between servers, such as a cluster service, may use plain HTTP.
      normalizeOrigin(options.internalUrl, "internalUrl", true).origin
    : issuerUrl.origin;
  const origin = normalizeOrigin(options.origin, "origin");
  if (origin.pathname !== "/" || origin.search || origin.hash) {
    fail("origin must not contain a path");
  }
  const basePath = (options.basePath ?? "/api/auth").replace(/\/+$/u, "");
  if (!/^\/[A-Za-z0-9/_-]+$/u.test(basePath) || basePath.includes("//")) {
    fail("basePath must be a plain local path");
  }
  if (!options.clientId || !options.clientSecret) {
    fail("clientId and clientSecret are required");
  }
  const { cookieKeys, activeKey } = resolveKeys(options);
  const resource =
    options.resource ??
    (applicationId ? "urn:zaytra:application:" + applicationId : "urn:zaytra:" + client);
  const scopes = (
    options.scopes ?? [
      ...LOGIN_SCOPES,
      ...(realm === "application" ? APPLICATION_ACCOUNT_SCOPES : PLATFORM_ACCOUNT_SCOPES),
    ]
  ).filter((scope) => scope !== "offline_access");
  if (!scopes.includes("openid") || scopes.some((scope) => !/^[\w.:-]+$/u.test(scope))) {
    fail("scopes must include openid and contain only scope names");
  }
  const custom = options.clientIp;
  const ipHeader = options.clientIpHeader?.toLowerCase();
  return {
    issuer,
    endpoint: internal + path,
    realm,
    client,
    applicationId,
    clientId: options.clientId,
    clientSecret: options.clientSecret,
    resource,
    origin: origin.origin,
    basePath,
    redirectUri: origin.origin + basePath + "/callback",
    scopes: [...new Set(scopes)].join(" "),
    cookieKeys,
    activeKey,
    clientIp: (request) => {
      let value: string | null | undefined;
      if (custom) {
        value = custom(request);
      } else if (ipHeader) {
        // The ingress overwrites this header; a missing value means the ingress was bypassed.
        value = request.headers.get(ipHeader)?.split(",").at(-1)?.trim();
        if (!value || !isIP(value)) {
          throw new AuthError("INVALID_REQUEST");
        }
      } else {
        value = forwardedClientIp(request);
      }
      return value && isIP(value) ? value : "127.0.0.1";
    },
    offlineAccess: options.offlineAccess ?? "consent",
    // Host names are case-insensitive.
    allowedHosts: new Set(
      (options.allowedHosts ?? [origin.host]).map((host) => host.toLowerCase()),
    ),
    pages: {
      signIn: page(options.pages?.signIn, "/sign-in", "signIn"),
      resetPassword: page(options.pages?.resetPassword, "/reset-password", "resetPassword"),
      verifyEmail: page(options.pages?.verifyEmail, "/verify-email", "verifyEmail"),
      confirmEmail: page(options.pages?.confirmEmail, "/confirm-email", "confirmEmail"),
      account: page(options.pages?.account, "/account", "account"),
      afterSignIn: page(options.pages?.afterSignIn, "/", "afterSignIn"),
    },
    maxSessionAge: Math.min(options.maxSessionAge ?? 604800, 31536000),
    timeout: options.timeout ?? 10000,
    fetch: options.fetch ?? ((...args) => globalThis.fetch(...args)),
  };
}
