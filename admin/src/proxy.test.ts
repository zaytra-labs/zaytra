import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { proxy } from "./proxy";

vi.mock("@/runtime-config/server", () => ({
  loadAdminRuntimeConfig: () => ({ graphql: { endpoint: "/custom/gql" }, assetOrigins: [] }),
}));
vi.mock("@zaytra/service-config/admin-shell", () => ({
  getAdminAuthConfig: () => ({ origin: "https://admin.example.test" }),
}));
vi.mock("@/server/hosts", async (original) => ({
  ...(await original<typeof import("@/server/hosts")>()),
  opsConfigForHost: (host: string | null) =>
    host === "ops.example.test" ? { origin: "https://ops.example.test" } : null,
}));

function onOps(path: string, method = "GET") {
  return proxy(
    new NextRequest("https://ops.example.test" + path, {
      method,
      headers: { host: "ops.example.test" },
    }),
  );
}

function policy(path: string) {
  const request = new NextRequest("https://admin.example.test" + path);
  return proxy(request).headers.get("Content-Security-Policy");
}

describe("Admin page policy", () => {
  it("SC-op69 does not forward operator GraphQL requests through Admin", () => {
    const request = new NextRequest("https://admin.example.test/ops/graphql", {
      method: "POST",
    });
    const response = proxy(request);
    expect(response.status).toBe(404);
    expect(response.headers.has("x-middleware-rewrite")).toBe(false);
  });

  it("skips the configured GraphQL endpoint without excluding unrelated pages", () => {
    expect(policy("/custom/gql")).toBeNull();
    expect(policy("/custom/gql/")).toBeNull();
    expect(policy("/custom/gql-extra")).toContain("script-src");
    expect(policy("/graphql")).toContain("script-src");
  });

  it("generates a fresh 16-byte nonce for each document", () => {
    const nonce = () => policy("/sign-in")?.match(/'nonce-([^']+)'/u)?.[1];
    const first = nonce();
    expect(Buffer.from(first ?? "", "base64")).toHaveLength(16);
    expect(nonce()).not.toBe(first);
  });

  it("SC-o9c1 serves only console pages, Ops sign-in and Ops GraphQL on the Ops host", () => {
    const page = onOps("/organizations?cursor=1");
    expect(page.headers.get("x-middleware-rewrite")).toBeNull();
    expect(page.headers.get("Content-Security-Policy")).toMatch(
      /^script-src 'self' 'nonce-[^']+'; object-src/,
    );
    expect(onOps("/").headers.get("location")).toBe("https://ops.example.test/organizations");
    expect(onOps("/forgot-password?x=1").headers.get("location")).toBe(
      "https://admin.example.test/forgot-password?x=1",
    );
    expect(onOps("/profile").headers.get("location")).toBe("https://admin.example.test/profile");
    expect(onOps("/api/ops/graphql", "POST").headers.get("x-middleware-next")).toBe("1");
    expect(onOps("/api/auth/refresh", "POST").headers.get("x-middleware-next")).toBe("1");
    for (const path of [
      "/api/media/upload",
      "/custom/gql",
      "/custom/gql/batch",
      "/_zaytra/admin/modules/local/billing/mf-manifest.json",
    ]) {
      expect(onOps(path).status).toBe(404);
    }
  });

  it("SC-o9c1 hides Ops GraphQL on the Admin host", () => {
    for (const path of ["/api/ops", "/api/ops/graphql"]) {
      const request = new NextRequest("https://admin.example.test" + path, {
        headers: { host: "admin.example.test" },
      });
      expect(proxy(request).status).toBe(404);
    }
    expect(policy("/ops")).toContain("script-src");
  });
});
