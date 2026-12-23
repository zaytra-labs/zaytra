import { createZaytraAuth, type ZaytraAuth } from "@zaytra/auth/server";
import type { AdminAuthConfig } from "@zaytra/service-config/admin-shell";

/** Admin pages that the auth route handler sends the browser to. */
export const ADMIN_AUTH_PAGES = {
  signIn: "/sign-in",
  resetPassword: "/reset-password",
  verifyEmail: "/verify-email",
  confirmEmail: "/confirm-email",
  account: "/profile",
  afterSignIn: "/workspace",
} as const;

/**
 * The `@zaytra/auth` route handler for the platform realm. Admin manages its cookie keys and the
 * client IP source itself; without an ingress header IAM sees the loopback address, because the
 * Admin server is then reachable only through the local launcher.
 */
export function createPlatformAuth(config: AdminAuthConfig): ZaytraAuth {
  return createZaytraAuth({
    issuer: config.issuer,
    internalUrl: config.internalUrl,
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    resource: config.resource,
    origin: config.origin,
    cookieKeys: config.cookieKeys,
    activeKey: config.activeKey,
    ...(config.clientIpHeader
      ? { clientIpHeader: config.clientIpHeader }
      : { clientIp: () => "127.0.0.1" }),
    pages: ADMIN_AUTH_PAGES,
  });
}

/** Where a link from an email or a provider lands when the handler cannot be configured. */
const FAILED_NAVIGATION: Record<string, string> = {
  callback: ADMIN_AUTH_PAGES.signIn + "?error=config",
  "reset-link": ADMIN_AUTH_PAGES.resetPassword + "?error=invalid",
  "email-link": ADMIN_AUTH_PAGES.confirmEmail + "?error=invalid",
  verified: ADMIN_AUTH_PAGES.verifyEmail + "?result=invalid",
};

function configurationFailure(request: Request) {
  const path = new URL(request.url).pathname.replace(/^\/api\/auth\/?/u, "");
  const target = request.method === "GET" ? FAILED_NAVIGATION[path] : undefined;
  // A link never leaves its one-time code or proof in the address bar, even now.
  const response = target
    ? new Response(null, { status: 303, headers: { Location: target } })
    : Response.json({ code: "AUTH_CONFIGURATION_ERROR" }, { status: 503 });
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}

/**
 * The route handler for the client of the request host: the Admin client on the Admin host and the
 * Ops client on the Ops host, where `@zaytra/auth` offers only sign-in. A host that serves neither
 * gets 404. Each handler is built on its first request, so a configuration error answers that
 * request with `AUTH_CONFIGURATION_ERROR`, or the error page of a link, instead of failing the
 * server start.
 */
export function hostPlatformAuth(resolve: (host: string | null) => AdminAuthConfig | null) {
  const handlers = new WeakMap<AdminAuthConfig, ZaytraAuth>();
  return async (request: Request): Promise<Response> => {
    let auth: ZaytraAuth | undefined;
    try {
      const config = resolve(request.headers.get("host"));
      if (!config) {
        const response = Response.json({ code: "NOT_FOUND" }, { status: 404 });
        response.headers.set("Cache-Control", "no-store");
        return response;
      }
      auth = handlers.get(config);
      if (!auth) {
        auth = createPlatformAuth(config);
        handlers.set(config, auth);
      }
    } catch {
      return configurationFailure(request);
    }
    return auth.handler(request);
  };
}

/** The handler for a single client, whatever the request host. */
export function lazyPlatformAuth(getConfig: () => AdminAuthConfig) {
  return hostPlatformAuth(() => getConfig());
}
