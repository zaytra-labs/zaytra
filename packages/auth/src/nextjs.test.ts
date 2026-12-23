import { describe, expect, it, vi } from "vitest";
import { createAuthProxy } from "./nextjs.js";
import type { ZaytraAuth } from "./server/handler.js";

function proxy(signedIn: boolean, publicRoutes: (string | RegExp)[] = ["/"]) {
  const auth = {
    settings: { origin: "https://app.example.test", basePath: "/api/auth" },
    hasSession: vi.fn(async () => signedIn),
  } as unknown as ZaytraAuth;
  return { auth, run: createAuthProxy(auth, { publicRoutes }) };
}
const request = (path: string, init: RequestInit = {}) =>
  new Request("https://attacker.example.test" + path, init);

describe("createAuthProxy", () => {
  it("lets public pages and signed-in visitors through", async () => {
    const { run } = proxy(false, ["/", "/docs/", /^\/blog\//g]);
    for (const path of ["/", "/sign-in", "/api/auth/refresh", "/docs", "/docs/a", "/blog/x"]) {
      expect(await run(request(path)), path).toBeUndefined();
    }
    // A global expression must match on every request, not only every other one.
    expect(await run(request("/blog/y"))).toBeUndefined();
    expect(await proxy(true).run(request("/account"))).toBeUndefined();
  });

  it("sends other pages to sign-in on the configured origin with a local return URL", async () => {
    const { run } = proxy(false);
    for (const [path, back] of [
      ["/account?tab=1", "/account?tab=1"],
      ["//account", "/"],
      ["/docsx", "/docsx"],
    ] as const) {
      const response = (await run(request(path)))!;
      expect(response.status, path).toBe(303);
      expect(response.headers.get("cache-control")).toBe("no-store");
      const location = new URL(response.headers.get("location")!);
      expect(location.origin).toBe("https://app.example.test");
      expect(location.pathname).toBe("/sign-in");
      expect(location.searchParams.get("redirect_url")).toBe(back);
    }
  });

  it("answers other methods with 401 instead of replaying them", async () => {
    const response = (await proxy(false).run(request("/account", { method: "POST" })))!;
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ code: "SIGN_IN_REQUIRED" });
  });

  it("rejects a sign-in page that is not local", () => {
    const { auth } = proxy(false);
    expect(() => createAuthProxy(auth, { publicRoutes: [], signInUrl: "//evil.test" })).toThrow();
  });
});
