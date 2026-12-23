import {
  HEADLESS_BASE_PATH,
  HEADLESS_TRANSACTION_PLACEHOLDER,
  type ApplicationAuthHttpMethod,
  type ApplicationAuthRouteManifestEntry,
  type EffectiveApplicationAuthRouteManifest,
} from "../../../auth/applicationAuthRouteManifest.js";
import { type ApplicationAuthProviderName } from "../../../auth/applicationSocialProviders.js";

const UNRESERVED = /^[A-Za-z0-9\-._~]$/;
const HEX_BYTE = /^[0-9A-Fa-f]{2}$/;
/** 256-bit opaque transaction id, unpadded base64url. */
const HEADLESS_TRANSACTION_ID = /^[A-Za-z0-9_-]{43}$/u;
const HEADLESS_TRANSACTION_STEP =
  /^\/headless\/v1\/transactions\/([^/]+)\/((?:two-factor\/verify)|(?:password\/(?:sign-in|sign-up|forgot))|(?:(?:email|phone)-otp\/(?:send|verify))|(?:email-verification\/resend)|(?:social\/start))$/u;

export type HeadlessTransactionStep =
  | "two-factor/verify"
  | "password/sign-in"
  | "password/sign-up"
  | "password/forgot"
  | "email-otp/send"
  | "email-otp/verify"
  | "phone-otp/send"
  | "phone-otp/verify"
  | "email-verification/resend"
  | "social/start";

export function isHeadlessPath(normalizedPath: string): boolean {
  return (
    normalizedPath === HEADLESS_BASE_PATH || normalizedPath.startsWith(`${HEADLESS_BASE_PATH}/`)
  );
}

/** Split a headless step path into its transaction id and step name. */
export function parseHeadlessTransactionPath(
  normalizedPath: string,
): { transactionId: string; step: HeadlessTransactionStep } | null {
  const match = HEADLESS_TRANSACTION_STEP.exec(normalizedPath);
  if (!match || !HEADLESS_TRANSACTION_ID.test(match[1]!)) {
    return null;
  }
  return { transactionId: match[1]!, step: match[2] as HeadlessTransactionStep };
}

export class ApplicationAuthPathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ApplicationAuthPathError";
  }
}

/**
 * Normalize a raw application-relative pathname exactly once.
 *
 * Only percent-encoded RFC 3986 unreserved bytes are decoded. Encoded path
 * separators, backslashes, NULs, malformed UTF-8, duplicate slashes and dot
 * segments are rejected before the versioned route manifest is consulted.
 */
export function normalizeApplicationAuthRelativePath(rawPath: string): string {
  if (!rawPath.startsWith("/") || rawPath.startsWith("//")) {
    throw new ApplicationAuthPathError("Application auth path is invalid");
  }
  if (rawPath.includes("\\") || rawPath.includes("\0")) {
    throw new ApplicationAuthPathError("Application auth path is invalid");
  }
  if (rawPath.length > 2048) {
    throw new ApplicationAuthPathError("Application auth path is too long");
  }

  try {
    decodeURIComponent(rawPath);
  } catch {
    throw new ApplicationAuthPathError("Application auth path encoding is invalid");
  }

  let normalized = "";
  for (let index = 0; index < rawPath.length; index += 1) {
    const character = rawPath[index]!;
    if (character !== "%") {
      normalized += character;
      continue;
    }

    const byte = rawPath.slice(index + 1, index + 3);
    if (!HEX_BYTE.test(byte)) {
      throw new ApplicationAuthPathError("Application auth path encoding is invalid");
    }
    const decoded = String.fromCharCode(Number.parseInt(byte, 16));
    if (decoded === "/" || decoded === "\\" || decoded === "\0") {
      throw new ApplicationAuthPathError("Encoded application auth path separator is forbidden");
    }
    normalized += UNRESERVED.test(decoded) ? decoded : `%${byte.toUpperCase()}`;
    index += 2;
  }

  if (normalized.includes("//") || normalized.includes("\\")) {
    throw new ApplicationAuthPathError("Application auth path structure is invalid");
  }
  const segments = normalized.split("/");
  if (segments.some((segment) => segment === "." || segment === "..")) {
    throw new ApplicationAuthPathError("Application auth dot segments are forbidden");
  }
  return normalized;
}

export function isApplicationAuthRouteAllowed(
  manifest: EffectiveApplicationAuthRouteManifest,
  method: string,
  normalizedPath: string,
): boolean {
  if (method !== "GET" && method !== "POST") {
    return false;
  }
  return manifest.allowedRoutes.some(
    (entry) => entry.method === method && routeEntryMatches(entry, normalizedPath),
  );
}

export function assertApplicationAuthPreflightMethod(
  manifest: EffectiveApplicationAuthRouteManifest,
  requestedMethod: string,
  normalizedPath: string,
): ApplicationAuthHttpMethod | null {
  const method = requestedMethod.toUpperCase();
  if (method !== "GET" && method !== "POST") {
    return null;
  }
  return isApplicationAuthRouteAllowed(manifest, method, normalizedPath) ? method : null;
}

export function resolveAllowedSocialCallbackProvider(input: {
  method: string;
  normalizedPath: string;
  manifest: EffectiveApplicationAuthRouteManifest;
}): ApplicationAuthProviderName | null {
  if (input.method !== "GET" && input.method !== "POST") {
    return null;
  }
  for (const provider of input.manifest.allowedSocialProviders) {
    const callbackPath = `/callback/${provider}`;
    if (input.normalizedPath !== callbackPath) {
      continue;
    }
    const exactEntry = input.manifest.allowedRoutes.some(
      (entry) =>
        entry.method === input.method &&
        entry.pathKind === "social-callback" &&
        entry.path === callbackPath,
    );
    return exactEntry ? provider : null;
  }
  return null;
}

function routeEntryMatches(
  entry: ApplicationAuthRouteManifestEntry,
  normalizedPath: string,
): boolean {
  if (entry.pathKind === "headless-transaction") {
    const parsed = parseHeadlessTransactionPath(normalizedPath);
    return (
      parsed !== null &&
      entry.path ===
        normalizedPath.replace(`/${parsed.transactionId}/`, `/${HEADLESS_TRANSACTION_PLACEHOLDER}/`)
    );
  }
  return entry.path === normalizedPath;
}
