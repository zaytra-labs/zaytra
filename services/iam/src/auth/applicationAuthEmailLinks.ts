import { HEADLESS_EMAIL_VERIFICATION_LINK_PATH } from "./applicationAuthRouteManifest.js";

/** Only IAM's signed continuation can accompany a registration ticket. */
export function verificationEmailUrl(issuer: string, url: string, token: string): string {
  const callback = new URL(url).searchParams.get("callbackURL");
  if (!callback?.startsWith(issuer + HEADLESS_EMAIL_VERIFICATION_LINK_PATH + "?")) {
    throw new Error("Missing signed verification link");
  }
  const link = new URL(callback);
  link.searchParams.set("token", token);
  return link.toString();
}
