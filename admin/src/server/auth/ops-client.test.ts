import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdminAuthConfig } from "@zaytra/service-config/admin-shell";
import { hostPlatformAuth } from "./platform-auth";

const random = () => randomBytes(32).toString("base64url");
const origin = "https://ops.example.test";
const ops: AdminAuthConfig = {
  origin,
  issuer: "https://login.example.test/auth/ops",
  internalUrl: "http://iam.internal:10010",
  clientId: "zaytra-ops",
  resource: "urn:zaytra:ops",
  clientSecret: random(),
  activeKey: "a",
  cookieKeys: new Map([["a", randomBytes(32)]]),
};
const headers = {
  origin,
  host: "ops.example.test",
  "content-type": "application/json",
  "x-zaytra-auth": "1",
};
const route = hostPlatformAuth((value) => (value === "ops.example.test" ? ops : null));

function call(path: string, data?: object, host = "ops.example.test") {
  return route(
    new Request(origin + "/api/auth/" + path, {
      method: data ? "POST" : "GET",
      headers: { ...headers, host },
      body: data ? JSON.stringify(data) : undefined,
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Ops sign-in on the Admin server", () => {
  it("SC-o9c1 offers only sign-in on the Ops host", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    for (const path of [
      "account/sessions",
      "account/password/change",
      "operator-invitation",
      "reset",
    ]) {
      const response = await call(path, {});
      expect(response.status).toBe(404);
    }
    for (const path of ["reset-link?token=x", "email-link?ticket=x"]) {
      expect((await call(path)).status).toBe(404);
    }
    const recovery = await call("start", { channel: "recovery" });
    expect(recovery.status).toBe(400);
    expect(await recovery.json()).toEqual({ code: "INVALID_REQUEST" });
    const signUp = await call("step", {
      attemptId: random(),
      step: { kind: "password/sign-up", email: "a@example.test", password: "secret" },
    });
    expect(signUp.status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("SC-o9c1 completes a platform second factor on the Ops host but never enrolls one", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const verify = await call("step", {
      attemptId: random(),
      step: { kind: "two-factor/verify", method: "totp", code: "123456" },
    });
    // The step passes the Ops filter and is checked against the sign-in attempt, which is absent.
    expect(await verify.json()).toEqual({ code: "TRANSACTION_EXPIRED" });
    for (const path of ["account/two-factor/enable", "account/two-factor/confirm"]) {
      expect((await call(path, {})).status).toBe(404);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("SC-o9c1 answers no auth request for a host that serves neither client", async () => {
    const response = await call("refresh", {}, "other.example.test");
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ code: "NOT_FOUND" });
  });
});
