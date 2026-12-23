/**
 * `@zaytra/auth/nextjs`: Next.js helpers on top of `@zaytra/auth/server`, the equivalent of
 * `@clerk/nextjs/server`. Route handlers use `createZaytraAuth` directly
 * (`export const { GET, POST } = auth`); the proxy below protects pages before they render.
 */
import { safeReturnUrl } from "./core/protocol.js";
import type { ZaytraAuth } from "./server/handler.js";

export * from "./server.js";

export interface AuthProxyOptions {
  /**
   * Pages reachable without a session. A string matches that path and the paths below it (`"/"`
   * matches the home page only); a regular expression is tested against the path.
   */
  publicRoutes: readonly (string | RegExp)[];
  /** Local sign-in page. Default `/sign-in`. */
  signInUrl?: string;
  /** Query parameter for the page to return to. Default `redirect_url`. */
  returnUrlParam?: string;
}

type Route = { kind: "exact" | "prefix"; path: string } | { kind: "pattern"; pattern: RegExp };

function localPath(value: string, name: string) {
  if (!value.startsWith("/") || value.startsWith("//") || /[\\\s]/u.test(value)) {
    throw new Error(`Invalid auth proxy configuration: ${name} must be a local path`);
  }
  return value;
}

function compile(route: string | RegExp): Route {
  if (typeof route !== "string") {
    // A global or sticky expression keeps `lastIndex` between requests and skips matches.
    return {
      kind: "pattern",
      pattern: new RegExp(route.source, route.flags.replace(/[gy]/gu, "")),
    };
  }
  const path = localPath(route, "publicRoutes").replace(/\/+$/u, "");
  return path ? { kind: "prefix", path } : { kind: "exact", path: "/" };
}

function matches(route: Route, path: string) {
  switch (route.kind) {
    case "exact":
      return path === route.path;
    case "prefix":
      return path === route.path || path.startsWith(route.path + "/");
    default:
      return route.pattern.test(path);
  }
}

/**
 * Next.js proxy (middleware) that sends page requests without a session to sign-in. It reads only
 * the encrypted presence cookie that the route handler sets next to the refresh token; pages and
 * APIs still verify access tokens, and the browser restores the session with the route handler.
 * Returns `undefined` to continue. Exclude your API routes from the proxy matcher: they answer
 * with 401 themselves.
 */
export function createAuthProxy(auth: ZaytraAuth, options: AuthProxyOptions) {
  const signIn = localPath(options.signInUrl ?? "/sign-in", "signInUrl");
  const param = options.returnUrlParam ?? "redirect_url";
  const routes = [signIn, auth.settings.basePath, ...options.publicRoutes].map(compile);
  const origin = auth.settings.origin;
  return async (request: Request): Promise<Response | undefined> => {
    const { pathname, search } = new URL(request.url);
    // `//host` paths are not normalized by every server; they are never public.
    const path = pathname.startsWith("//") ? null : pathname;
    if (path !== null && routes.some((route) => matches(route, path))) {
      return undefined;
    }
    if (await auth.hasSession(request)) {
      return undefined;
    }
    const headers = { "cache-control": "no-store" };
    if (request.method !== "GET" && request.method !== "HEAD") {
      // A redirect would replay the request body against the sign-in page.
      return Response.json({ code: "SIGN_IN_REQUIRED" }, { status: 401, headers });
    }
    const target = new URL(signIn, origin);
    target.searchParams.set(param, safeReturnUrl((path ?? "/") + search, "/"));
    return new Response(null, { status: 303, headers: { ...headers, location: target.href } });
  };
}
