import { AuthClient, asAuthError } from "@zaytra/auth";

export { asAuthError };
export type PageSession = AuthClient;

/**
 * The page's session with the platform realm. The `@zaytra/auth` components, the Apollo link and the
 * account screens share this client, so a login change and a reverification reach all of them.
 */
export const pageSession = new AuthClient({ basePath: "/api/auth" });
