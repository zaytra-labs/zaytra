import { HEADLESS_EMAIL_VERIFICATION_LINK_PATH } from "./applicationAuthRouteManifest.js";

/**
 * A verification email requested for a client application page leads straight to the
 * signed headless link with the token: IAM verifies the token there and can
 * tell a used link from a fresh one. Other emails keep Better Auth's link.
 */
export function verificationEmailUrl(issuer: string, url: string, token: string): string {
  const callback = new URL(url).searchParams.get("callbackURL");
  if (!callback?.startsWith(`${issuer}${HEADLESS_EMAIL_VERIFICATION_LINK_PATH}?`)) {
    return url;
  }
  const link = new URL(callback);
  link.searchParams.set("token", token);
  return link.toString();
}
