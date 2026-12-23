import { createHash, randomBytes } from "node:crypto";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdminAuthConfig } from "@zaytra/service-config/admin-shell";
import { lazyPlatformAuth } from "./platform-auth";
import { safeReturnUrl } from "@/domains/auth/protocol";

const random = () => randomBytes(32).toString("base64url");
const digest = (value: string) => createHash("sha256").update(value).digest("base64url");
const sessionCookie = "zaytra_refresh";
const emailCookie = "zaytra_email";
const attemptPrefix = "zaytra_attempt_";

/** Every request builds the handler again, like a request served by another replica. */
const handleAuth = (request: Request, getConfig: () => AdminAuthConfig) =>
  lazyPlatformAuth(getConfig)(request);

const origin = "https://admin.example.test";
const issuer = "https://login.example.test/auth/platform";
const config: AdminAuthConfig = {
  origin,
  issuer,
  internalUrl: "http://iam.internal:10010",
  clientId: "zaytra-admin",
  resource: "urn:zaytra:admin",
  clientSecret: random(),
  activeKey: "a",
  cookieKeys: new Map([
    ["a", randomBytes(32)],
    ["b", randomBytes(32)],
  ]),
};
const postHeaders = {
  origin,
  "content-type": "application/json",
  "x-zaytra-auth": "1",
  "zaytra-end-user-ip": "203.0.113.1",
  "x-forwarded-for": "192.0.2.1",
};

function browser() {
  const jar = new Map<string, string>();
  async function send(
    path: string,
    data?: object,
    replica = config,
    headers: HeadersInit = postHeaders,
  ) {
    const request = new Request("http://internal-host/api/auth/" + path, {
      method: data ? "POST" : "GET",
      headers: {
        ...headers,
        cookie: [...jar].map(([name, value]) => name + "=" + value).join("; "),
      },
      body: data ? JSON.stringify(data) : undefined,
    });
    const result = await handleAuth(request, () => replica);
    expect(result.headers.get("cache-control")).toBe("no-store");
    for (const header of result.headers.getSetCookie()) {
      expect(header.length).toBeLessThan(3801);
      // Only the session presence cookie, which holds no token, is sent to every page.
      const path = header.startsWith("__Host-zaytra_session=") ? "Path=/;" : "Path=/api/auth;";
      for (const attribute of [path, "HttpOnly", "SameSite=Lax", "Secure"]) {
        expect(header).toContain(attribute);
      }
      expect(header).not.toContain("Domain=");
      const [name, value] = header.split(";")[0].split("=");
      if (!value) {
        jar.delete(name);
      } else {
        jar.set(name, value);
      }
    }
    return result;
  }
  return { send, jar };
}

async function fixture(settings = config) {
  const { issuer, origin } = settings;
  const pair = await generateKeyPair("EdDSA");
  const key = { ...(await exportJWK(pair.publicKey)), alg: "EdDSA", kid: random() };
  const secret = random();
  const tx = random();
  const rotated = random();
  let fields: Record<string, string> = {};
  const provider = {
    nonce: "",
    response: 200,
    rotate: true,
    refreshTtl: 1234,
    tokenDelay: 0,
    revokeStatus: 403,
    setupUri: "otpauth://totp/Test?secret=EXAMPLE",
    enrollment: false,
    partial: false,
    failLogin: false,
    factor: false,
    refresh: secret,
    logout: 0,
    tokenRequests: 0,
    started: 0,
    expectedTransaction: tx,
  };
  function jwt(claims: object, aud: string, typ: string) {
    return new SignJWT({ actor_type: "platform_user", ...claims })
      .setProtectedHeader({ alg: "EdDSA", kid: key.kid, typ })
      .setIssuer(issuer)
      .setSubject("user")
      .setAudience(aud)
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(pair.privateKey);
  }
  const calls = vi.fn(async (url: string, options: RequestInit) => {
    const headers = new Headers(options.headers);
    const path = new URL(url).pathname.slice(new URL(issuer).pathname.length);
    if (path === "/.well-known/openid-configuration") {
      return Response.json({
        issuer,
        token_endpoint: issuer + "/oauth2/token",
        zaytra_headless_transaction_endpoint: issuer + "/headless/v1/transactions",
        jwks_uri: issuer + "/jwks",
        token_endpoint_auth_methods_supported: ["client_secret_basic"],
        code_challenge_methods_supported: ["S256"],
      });
    }
    if (path === "/jwks") {
      return Response.json({ keys: [key] });
    }
    if (
      headers.get("authorization") !==
      "Basic " + Buffer.from(settings.clientId + ":" + settings.clientSecret).toString("base64")
    ) {
      return Response.json({ error: "invalid_client" }, { status: 401 });
    }
    if (path === "/headless/v1/transactions/" + tx + "/social/start") {
      return Response.json({
        status: "redirect",
        url: issuer + "/headless/v1/social/launch?ticket=example",
      });
    }
    if (path === "/headless/v1/transactions") {
      provider.started++;
      fields = JSON.parse(String(options.body));
      return Response.json({ transaction_id: tx, expires_in: 600 }, { status: 201 });
    }
    if (
      path ===
      "/headless/v1/transactions/" + provider.expectedTransaction + "/password/sign-in"
    ) {
      if (provider.enrollment) {
        return Response.json({
          status: "two_factor_setup_required",
          transaction_id: rotated,
          totpURI: provider.setupUri,
          backupCodes: ["one-time-code"],
          token: "hidden",
        });
      }
      if (provider.factor) {
        return Response.json({ status: "two_factor_required", transaction_id: rotated });
      }
      if (provider.failLogin) {
        provider.expectedTransaction = rotated;
        return Response.json({ error: "invalid_grant", transaction_id: rotated }, { status: 400 });
      }
      return Response.json({ status: "completed", state: fields.state, code: "once", iss: issuer });
    }
    if (path === "/headless/v1/transactions/" + rotated + "/two-factor/verify") {
      expect(JSON.parse(String(options.body))).toEqual({ method: "totp", code: "123456" });
      return Response.json({ status: "completed", state: fields.state, code: "once", iss: issuer });
    }
    if (path === "/oauth2/token") {
      provider.tokenRequests++;
      if (provider.tokenDelay) {
        vi.setSystemTime(Date.now() + provider.tokenDelay);
      }
      const form = new URLSearchParams(String(options.body));
      if (provider.response !== 200) {
        return Response.json(
          { error: provider.response === 400 ? "invalid_grant" : "temporarily_unavailable" },
          { status: provider.response, headers: { "Retry-After": "9" } },
        );
      }
      if (
        form.get("resource") !== settings.resource ||
        (form.has("code") &&
          (digest(form.get("code_verifier")!) !== fields.code_challenge ||
            form.get("redirect_uri") !== origin + "/api/auth/callback")) ||
        (!form.has("code") && form.get("refresh_token") !== provider.refresh)
      ) {
        return Response.json({ error: "invalid_grant" }, { status: 400 });
      }
      if (!form.has("code") && provider.rotate) {
        provider.refresh = random();
      }
      const access = await jwt(
        {
          sid: "device",
          azp: settings.clientId,
          client_id: settings.clientId,
          token_family_id: "grant",
        },
        settings.resource,
        "at+jwt",
      );
      return Response.json({
        token_type: "Bearer",
        expires_in: 300,
        access_token: access,
        id_token: await jwt({ nonce: provider.nonce || fields.nonce }, settings.clientId, "JWT"),
        ...(provider.rotate && !provider.partial
          ? { refresh_token: provider.refresh, refresh_token_expires_in: provider.refreshTtl }
          : {}),
      });
    }
    if (path === "/headless/v1/logout") {
      provider.logout++;
      return Response.json({ status: "logged_out" }, { status: provider.response });
    }
    if (path === "/headless/v1/account/two-factor/enable") {
      return Response.json({ status: "setup", totpURI: provider.setupUri, backupCodes: ["one"] });
    }
    if (
      path === "/headless/v1/account/two-factor/confirm" ||
      path === "/headless/v1/account/two-factor/disable"
    ) {
      return provider.revokeStatus === 200
        ? Response.json({ status: path.endsWith("confirm") ? "factor_enabled" : "factor_disabled" })
        : Response.json({ error: "temporarily_unavailable" }, { status: 503 });
    }
    if (path === "/headless/v1/account/sessions/revoke-all") {
      if (provider.revokeStatus === 200) {
        return Response.json({ status: "revoked", revoked: 2 });
      }
      return Response.json(
        {
          error:
            provider.revokeStatus === 403 ? "reauthentication_required" : "temporarily_unavailable",
        },
        { status: provider.revokeStatus },
      );
    }
    throw new Error("Unexpected request");
  });
  vi.stubGlobal("fetch", calls);
  const { send, jar } = browser();
  const begin = async (channel = "headless") => {
    const result = await send("start", { channel, consent: true, returnUrl: "//elsewhere.test" });
    expect(result.status).toBe(200);
    const body = await result.json();
    expect(body.url).toBeUndefined();
    return body.attemptId as string;
  };
  const finish = (attemptId: string) =>
    send(
      "step",
      {
        attemptId,
        step: { kind: "password/sign-in", email: "user@example.test", password: "testing" },
      },
      { ...settings, activeKey: "b" },
    );
  return { send, jar, provider, begin, finish, calls, fields: () => fields };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Admin confidential client", () => {
  it("validates the setup key and keeps the login until confirmation", async () => {
    const { send, begin, finish, provider, jar } = await fixture();
    const login = await (await finish(await begin())).json();
    const enable = () =>
      send("account/two-factor/enable", { password: "testing" }, config, {
        ...postHeaders,
        authorization: "Bearer " + login.accessToken,
      });
    expect((await enable()).status).toBe(200);
    provider.setupUri = "otpauth://totp/Test";
    expect((await enable()).status).toBe(503);
    expect(jar.has(sessionCookie)).toBe(true);
  });

  it.each(["confirm", "disable"])(
    "clears both cookies on %s and uncertain completion",
    async (action) => {
      for (const status of [200, 503]) {
        const { send, begin, finish, provider, jar } = await fixture();
        const login = await (await finish(await begin())).json();
        await send("email-link?ticket=" + random());
        provider.revokeStatus = status;
        const response = await send(
          "account/two-factor/" + action,
          action === "confirm" ? { code: "123456" } : { password: "testing" },
          config,
          { ...postHeaders, authorization: "Bearer " + login.accessToken },
        );
        expect(response.status).toBe(status);
        if (status === 503) {
          expect(await response.json()).toEqual({ code: "LOGOUT_UNCONFIRMED" });
        }
        expect(jar.has(sessionCookie)).toBe(false);
        expect(jar.has(emailCookie)).toBe(false);
      }
    },
  );

  it("SC-f8rq returns only enrollment material and never exchanges an incomplete attempt", async () => {
    const { provider, begin, finish, jar } = await fixture();
    provider.enrollment = true;
    const response = await finish(await begin());
    expect(await response.json()).toEqual({
      status: "two_factor_setup_required",
      totpURI: provider.setupUri,
      backupCodes: ["one-time-code"],
    });
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(jar.has(sessionCookie)).toBe(false);
    expect(provider.tokenRequests).toBe(0);
  });

  it("keeps the factor transaction private and waits to exchange the code", async () => {
    const { provider, begin, finish, jar, send } = await fixture();
    provider.factor = true;
    const attemptId = await begin();
    expect(await (await finish(attemptId)).json()).toEqual({ status: "two_factor_required" });
    expect(jar.has(sessionCookie)).toBe(false);
    expect(provider.tokenRequests).toBe(0);
    const response = await send("step", {
      attemptId,
      step: { kind: "two-factor/verify", method: "totp", code: "123456" },
    });
    expect((await response.json()).status).toBe("completed");
    expect(provider.tokenRequests).toBe(1);
    expect(jar.has(sessionCookie)).toBe(true);
  });

  it("rejects removed IAM form login before starting a transaction", async () => {
    const { send, provider } = await fixture();
    const response = await send("start", { channel: "hosted", consent: true });
    expect(response.status).toBe(400);
    expect(provider.started).toBe(0);
  });

  it("SC-a5p1 restores across key and replica changes and keeps credentials out of the response", async () => {
    const { begin, finish, provider, send, jar, calls, fields } = await fixture();
    const id = await begin();
    const attempt = jar.get(attemptPrefix + id)!;
    expect(attempt).not.toContain(fields().nonce);
    provider.failLogin = true;
    const rejected = await finish(id);
    expect(await rejected.json()).toEqual({ code: "INVALID_CREDENTIALS" });
    expect(jar.get(attemptPrefix + id)).not.toEqual(attempt);
    provider.failLogin = false;
    const response = await finish(id);
    const body = await response.json();
    expect(Object.keys(body).sort()).toEqual(["accessToken", "expiresAt", "loginId", "status"]);
    expect([...jar.keys()].sort()).toEqual(["__Host-zaytra_session", sessionCookie]);
    expect(jar.get("__Host-zaytra_session")).not.toContain(provider.refresh);
    const old = jar.get(sessionCookie)!;
    expect(old).not.toContain(provider.refresh);
    expect(
      Number(response.headers.get("set-cookie")?.match(/zaytra_refresh=.*?Max-Age=(\d+)/)?.[1]),
    ).toBeLessThanOrEqual(1234);
    const next = await send("refresh", {});
    expect((await next.json()).loginId).toBe(body.loginId);
    expect(jar.get(sessionCookie)).not.toEqual(old);
    const current = jar.get(sessionCookie);
    provider.rotate = false;
    expect((await send("refresh", {})).status).toBe(200);
    expect(jar.get(sessionCookie)).toEqual(current);
    for (const [url, init] of calls.mock.calls) {
      expect(url.startsWith(config.internalUrl + "/auth/platform/")).toBe(true);
      expect(init.redirect).toBe("error");
      const headers = new Headers(init.headers);
      expect(headers.has("cookie")).toBe(false);
      if (headers.has("authorization")) {
        expect(headers.get("zaytra-end-user-ip")).toBe("127.0.0.1");
      }
    }
    const denied = await send("account/sessions/revoke-all", {}, config, {
      ...postHeaders,
      authorization: "Bearer " + body.accessToken,
    });
    expect((await denied.json()).code).toBe("REAUTHENTICATION_REQUIRED");
    expect(jar.has(sessionCookie)).toBe(true);
    provider.response = 503;
    const local = await send("logout", { loginId: body.loginId });
    expect((await local.json()).code).toBe("LOGOUT_UNCONFIRMED");
    expect(provider.logout).toBe(1);
    expect(jar.size).toBe(0);
  });

  it("limits recovery to the email step without asking for offline access", async () => {
    const { send, fields, finish, provider } = await fixture();
    const response = await send("start", { channel: "recovery" });
    expect(response.status).toBe(200);
    expect(fields().scope).toBe("openid email");
    expect((await finish((await response.json()).attemptId)).status).toBe(400);
    expect(provider.tokenRequests).toBe(0);
    expect((await send("start", { channel: "headless" })).status).toBe(400);
  });

  it("SC-a5p2 validates callback state, issuer, PKCE and nonce and consumes one attempt", async () => {
    const { begin, send, fields, provider, jar } = await fixture();
    const attemptId = await begin();
    expect(
      (await send("step", { attemptId, step: { kind: "social/start", provider: "google" } }))
        .status,
    ).toBe(200);
    const path = "callback?code=once&state=" + fields().state + "&iss=";
    expect((await send(path + "https://other.invalid")).headers.get("location")).toBe(
      origin + "/sign-in?error=denied",
    );
    expect((await send(path + issuer + "&state=duplicate")).headers.get("location")).toBe(
      origin + "/sign-in?error=denied",
    );
    expect((await browser().send(path + issuer)).headers.get("location")).toBe(
      origin + "/sign-in?error=denied",
    );
    expect(provider.tokenRequests).toBe(0);
    const result = await send(path + issuer);
    expect(result.headers.get("location")).toBe(origin + "/workspace");
    expect(jar.has(sessionCookie)).toBe(true);
    expect((await send(path + issuer)).headers.get("location")).toBe(
      origin + "/sign-in?error=denied",
    );
    expect(provider.tokenRequests).toBe(1);
  });

  it.each(["wrong nonce", "missing refresh"])(
    "rejects a partial first login for %s",
    async (reason) => {
      const { begin, finish, provider, jar } = await fixture();
      if (reason === "wrong nonce") {
        provider.nonce = random();
      } else {
        provider.partial = true;
      }
      expect((await (await finish(await begin())).json()).code).toBe("AUTH_CONFIGURATION_ERROR");
      expect(jar.size).toBe(0);
      expect(provider.logout).toBe(1);
    },
  );

  it("SC-a5p3 preserves the cookie on transient errors and consumes invalid_grant once", async () => {
    const { begin, finish, provider, send, jar } = await fixture();
    await finish(await begin());
    const first = jar.get(sessionCookie);
    for (const status of [429, 503]) {
      provider.response = status;
      const response = await send("refresh", {});
      expect(response.status).toBe(status);
      expect(response.headers.get("retry-after")).toBe("9");
      expect(jar.get(sessionCookie)).toBe(first);
    }
    provider.response = 400;
    expect((await send("refresh", {})).status).toBe(401);
    expect(jar.size).toBe(0);
    expect((await send("refresh", {})).status).toBe(401);
    expect(provider.tokenRequests).toBe(4);
  });

  it("SC-a5p2 rejects cross-origin, simple and oversized requests before contacting IAM", async () => {
    const { send, calls, jar, begin, finish } = await fixture();
    for (const headers of [
      {},
      { ...postHeaders, origin: "null" },
      { ...postHeaders, origin: "https://other.example.test" },
      { ...postHeaders, "sec-fetch-site": "same-site" },
      { ...postHeaders, "x-zaytra-auth": "" },
      { ...postHeaders, "content-type": "text/plain" },
    ]) {
      expect((await send("refresh", {}, config, headers)).ok).toBe(false);
    }
    expect((await send("refresh", { extra: "x".repeat(8192) })).status).toBe(413);
    expect((await send("unknown", {})).status).toBe(404);
    expect((await send("refresh", {})).status).toBe(401);
    expect(calls).not.toHaveBeenCalled();
    const id = await begin();
    jar.set(sessionCookie, jar.get(attemptPrefix + id)!);
    expect((await send("refresh", {})).status).toBe(401);
    expect(jar.has(sessionCookie)).toBe(false);
    await begin();
    await begin();
    const fourth = await begin();
    expect(jar.size).toBe(3);
    expect(jar.has(attemptPrefix + id)).toBe(false);
    expect(jar.has(attemptPrefix + fourth)).toBe(true);
    expect((await (await finish(id)).json()).code).toBe("TRANSACTION_EXPIRED");
    expect((await finish(fourth)).status).toBe(200);
  });

  it.each([true, false])(
    "SC-lv48 discards a login expiring while IAM responds, rotate=%s",
    async (rotate) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      const { begin, finish, provider, send, jar } = await fixture();
      provider.refreshTtl = 5;
      await finish(await begin());
      expect(jar.has(sessionCookie)).toBe(true);
      provider.rotate = rotate;
      provider.tokenDelay = 6000;
      const response = await send("refresh", {});
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ code: "SIGN_IN_REQUIRED" });
      expect(jar.has(sessionCookie)).toBe(false);
    },
  );

  it("SC-lv48 treats a rotation with zero whole seconds left as an ended login", async () => {
    const { begin, finish, provider, send, jar } = await fixture();
    await finish(await begin());
    provider.refreshTtl = 0;
    const response = await send("refresh", {});
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ code: "SIGN_IN_REQUIRED" });
    expect(jar.has(sessionCookie)).toBe(false);
    expect(provider.tokenRequests).toBe(2);
  });

  it.each([200, 403, 503])(
    "SC-a5p4 clears the confirmation proof exactly when local logout occurs, status %i",
    async (status) => {
      const { send, begin, finish, provider, jar } = await fixture();
      const login = await (await finish(await begin())).json();
      await send("email-link?ticket=" + random());
      expect(jar.has(emailCookie)).toBe(true);
      provider.revokeStatus = status;
      const res = await send("account/sessions/revoke-all", {}, config, {
        ...postHeaders,
        authorization: "Bearer " + login.accessToken,
      });
      expect(res.status).toBe(status);
      if (status === 503) {
        expect(await res.json()).toEqual({ code: "LOGOUT_UNCONFIRMED" });
      }
      expect(jar.has(emailCookie)).toBe(status === 403);
      expect(jar.has(sessionCookie)).toBe(status === 403);
    },
  );

  it("SC-a5p1 sends a failed callback back to the UI without the query or code", async () => {
    const { begin, send, fields, provider } = await fixture();
    const attemptId = await begin();
    expect(
      (await send("step", { attemptId, step: { kind: "social/start", provider: "google" } }))
        .status,
    ).toBe(200);
    const path = "callback?code=once&state=" + fields().state + "&iss=" + issuer;
    provider.response = 503;
    const unavailable = await send(path);
    expect(unavailable.status).toBe(303);
    expect(unavailable.headers.get("location")).toBe(origin + "/sign-in?error=unavailable");
    expect(unavailable.headers.get("referrer-policy")).toBe("no-referrer");
    const broken = await handleAuth(new Request("http://internal-host/api/auth/" + path), () => {
      throw new Error("Missing configuration");
    });
    expect(broken.status).toBe(303);
    expect(broken.headers.get("location")).toBe("/sign-in?error=config");
  });

  it.each([
    ["reset-link?token=", "/reset-password?error=invalid"],
    ["email-link?ticket=", "/confirm-email?error=invalid"],
    ["verified?email_verified=", "/verify-email?result=invalid"],
  ])("removes %s query values even when navigation setup fails", async (path, target) => {
    const url = "http://internal-host/api/auth/" + path + random();
    const broken = await handleAuth(new Request(url), () => {
      throw new Error("Missing configuration");
    });
    expect(broken.status).toBe(303);
    expect(broken.headers.get("location")).toBe(target);
    const oversized = await handleAuth(
      new Request(url, { headers: { cookie: "zaytra_test=" + "a".repeat(8192) } }),
      () => config,
    );
    expect(oversized.status).toBe(303);
    expect(oversized.headers.get("location")).toBe(origin + target);
    expect(oversized.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it("moves an email proof without constructing an IAM client", async () => {
    const response = await handleAuth(
      new Request(origin + "/api/auth/email-link?ticket=" + random()),
      () => ({ ...config, clientIpHeader: "x-zaytra-client-ip" }),
    );
    expect(response.headers.get("location")).toBe(origin + "/confirm-email");
    expect(response.headers.get("set-cookie")).toBeTruthy();
  });

  it("SC-a5p2 uses the configured proxy header and ignores browser-supplied IAM addresses", async () => {
    const { send, calls } = await fixture();
    for (const [source, ip] of [
      ["x-forwarded-for", "203.0.113.8"],
      ["x-zaytra-client-ip", "2001:db8::8"],
    ] as const) {
      calls.mockClear();
      const response = await send(
        "start",
        { channel: "headless", consent: true },
        { ...config, clientIpHeader: source },
        {
          ...postHeaders,
          "x-forwarded-for": "192.0.2.1, 203.0.113.8",
          "x-zaytra-client-ip": "2001:db8::8",
        },
      );
      expect(response.status).toBe(200);
      const opts = calls.mock.calls.find(([url]) => url.endsWith("/transactions"))?.[1];
      expect(new Headers(opts?.headers).get("zaytra-end-user-ip")).toBe(ip);
    }
    calls.mockClear();
    expect(
      (
        await send(
          "start",
          { channel: "headless", consent: true },
          { ...config, clientIpHeader: "x-zaytra-client-ip" },
        )
      ).status,
    ).toBe(400);
    expect(calls).not.toHaveBeenCalled();
  });

  it("keeps email and recovery tickets out of the rendered page", async () => {
    const { send, jar } = browser();
    const ticket = random();
    const response = await send("email-link?ticket=" + ticket);
    expect(response.headers.get("location")).toBe(origin + "/confirm-email");
    expect([...jar.values()].join("")).not.toContain(ticket);
    expect((await send("reset-link?token=" + ticket)).headers.get("location")).toBe(
      origin + "/reset-password",
    );
  });

  it("restricts return navigation to local pages", () => {
    for (const bad of [
      "/%2fother",
      "/..//other",
      "/\\other",
      "//example.org",
      "https://example.org",
      "/api/auth/logout",
      "/sign-in",
      "/%252fother",
    ]) {
      expect(safeReturnUrl(bad)).toBe("/workspace");
    }
    expect(safeReturnUrl("/invite?organization=abc")).toBe("/invite?organization=abc");
  });
});

it("SC-a5p1 isolates host-only cookies by issuer and origin even with the same test key", async () => {
  const { begin, finish, send, jar } = await fixture();
  await finish(await begin());
  const header = jar.get(sessionCookie)!;
  expect(header).toBeTruthy();
  for (const other of [
    { ...config, origin: "https://other.example.test" },
    { ...config, issuer: "https://other.example.test/auth/platform" },
  ]) {
    jar.set(sessionCookie, header);
    const response = await send("refresh", {}, other, { ...postHeaders, origin: other.origin });
    expect(response.status).toBe(401);
  }
});
