import type { ApplicationAuthFactoryRuntime } from "../../../../auth/ApplicationAuthFactory.js";
import { HEADLESS_BASE_PATH } from "../../../../auth/applicationAuthRouteManifest.js";

// Outlives Better Auth's ten-minute provider state, so an expired state still finds its way back.
export const ACCOUNT_LINK_RETURN_TTL_SECONDS = 15 * 60;

export const ACCOUNT_LINK_RETURN_PATH = `${HEADLESS_BASE_PATH}/account/connections/return`;

/**
 * The return ticket of an account link in progress. When Better Auth cannot
 * read its provider state it sends the browser to the hosted `/error` page
 * instead of the link's error callback; the page follows this cookie back to
 * the client application. `null` clears the cookie.
 */
export function accountLinkReturnCookie(
  runtime: ApplicationAuthFactoryRuntime,
  reference: string | null,
): string {
  return [
    `${cookieName(runtime)}=${reference === null ? "" : encodeURIComponent(reference)}`,
    `Path=/auth/applications/${runtime.applicationId}`,
    `Max-Age=${reference === null ? 0 : ACCOUNT_LINK_RETURN_TTL_SECONDS}`,
    "HttpOnly",
    "SameSite=Lax",
    ...(runtime.issuer.startsWith("https://") ? ["Secure"] : []),
  ].join("; ");
}

/** Account link return URL for the ticket in the request's cookie, if any. */
export function accountLinkReturnUrlFromCookie(
  runtime: ApplicationAuthFactoryRuntime,
  cookieHeader: string | undefined,
): string | null {
  const reference = readCookie(cookieHeader, cookieName(runtime));
  if (!reference) {
    return null;
  }
  const url = new URL(`${runtime.issuer}${ACCOUNT_LINK_RETURN_PATH}`);
  url.searchParams.set("ref", reference);
  url.searchParams.set("error", "state_mismatch");
  return url.toString();
}

function cookieName(runtime: ApplicationAuthFactoryRuntime): string {
  return `zaytra_application_${runtime.applicationId}.account_link_return`;
}

function readCookie(header: string | undefined, name: string): string | null {
  if (!header) {
    return null;
  }
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 1 || part.slice(0, separator).trim() !== name) {
      continue;
    }
    try {
      return decodeURIComponent(part.slice(separator + 1).trim()) || null;
    } catch {
      return null;
    }
  }
  return null;
}
