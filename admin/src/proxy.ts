import { randomBytes } from "node:crypto";
import { getAdminAuthConfig, type OpsAuthConfig } from "@zaytra/service-config/admin-shell";
import { NextResponse, type NextRequest } from "next/server";
import { loadAdminRuntimeConfig } from "@/runtime-config/server";
import { ADMIN_MODULES_PUBLIC_PATH } from "@zaytra/admin-contract/descriptor";
import { opsConfigForHost } from "@/server/hosts";

// Registration, recovery, account confirmation and the account page belong to Admin, never to
// the Ops host.
const adminAccountPages = new Set([
  "/profile",
  "/sign-up",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/confirm-email",
]);

const notFound = () => new NextResponse(null, { status: 404 });

function document(request: NextRequest, assetOrigins: readonly string[]) {
  const nonce = randomBytes(16).toString("base64");
  const sources = ["'self'", "'nonce-" + nonce + "'", ...assetOrigins];
  if (process.env.NODE_ENV === "development") {
    sources.push("'unsafe-eval'");
  }
  const policy =
    "script-src " +
    sources.join(" ") +
    "; object-src 'none'; base-uri 'self'; frame-ancestors 'none'";
  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  response.headers.set("Referrer-Policy", "same-origin");
  return response;
}

/**
 * The Ops host serves only Ops sign-in, Ops GraphQL and the pages the registry declares for the Ops
 * surface. It loads no remote extension code, so its scripts come only from its own origin.
 */
function opsHost(request: NextRequest, ops: OpsAuthConfig, path: string) {
  if (path === ADMIN_MODULES_PUBLIC_PATH || path.startsWith(ADMIN_MODULES_PUBLIC_PATH + "/")) {
    return notFound();
  }
  if (path.startsWith("/api/")) {
    return path.startsWith("/api/auth/") || path === "/api/ops/graphql"
      ? NextResponse.next()
      : notFound();
  }
  if (path === "/" || path === "/workspace") {
    return NextResponse.redirect(new URL("/organizations", ops.origin));
  }
  if (adminAccountPages.has(path)) {
    const target = new URL(path, getAdminAuthConfig().origin);
    target.search = request.nextUrl.search;
    return NextResponse.redirect(target);
  }
  const endpoint = loadAdminRuntimeConfig().graphql.endpoint;
  if (path === endpoint || path.startsWith(endpoint + "/")) {
    return notFound();
  }
  return document(request, []);
}

/** Dynamic rendering lets Next stamp its bootstrap and hydration scripts with this nonce. */
export function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const ops = opsConfigForHost(request.headers.get("host"));
  if (ops) {
    return opsHost(request, ops, path);
  }
  if (path === "/ops/graphql" && request.method === "POST") {
    return notFound();
  }
  if (path === "/api/ops" || path.startsWith("/api/ops/")) {
    return notFound();
  }
  if (path === "/") {
    return NextResponse.redirect(new URL("/workspace", getAdminAuthConfig().origin));
  }
  if (path.startsWith("/api/")) {
    return NextResponse.next();
  }
  const runtime = loadAdminRuntimeConfig();
  const endpoint = runtime.graphql.endpoint;
  if (path === endpoint || path.startsWith(endpoint + "/")) {
    return NextResponse.next();
  }
  return document(request, runtime.assetOrigins);
}

export const config = {
  matcher: ["/((?!_next/|favicon\\.ico$).*)"],
};
