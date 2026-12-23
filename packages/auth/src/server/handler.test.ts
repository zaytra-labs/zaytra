import { createHash, randomBytes } from "node:crypto";
import { exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { createZaytraAuth, type ZaytraAuth } from "./handler.js";

const applicationId = "0195f3c1-7a5b-7c3e-9a1e-2f1d4c5b6a7e";
const iamOrigin = "https://iam.example.test";
const issuer = iamOrigin + "/auth/applications/" + applicationId;
const origin = "https://app.example.test";
const resource = "urn:zaytra:application:" + applicationId;
const clientId = "web-client";
const clientSecret = "client-secret-value";
const id = () => randomBytes(32).toString("base64url");

let privateKey: CryptoKey;
let jwk: JWK;
beforeAll(async () => {
  const pair = await generateKeyPair("EdDSA", { crv: "Ed25519", extractable: true });
  privateKey = pair.privateKey;
  jwk = { ...(await exportJWK(pair.publicKey)), kid: "key-1", alg: "EdDSA", use: "sig" };
});

interface Transaction {
  state: string;
  nonce: string;
  challenge: string;
  scope: string;
}

/** A minimal IAM headless API with the behaviour the handler relies on. */
function fakeIam() {
  const transactions = new Map<string, Transaction>();
  const codes = new Map<string, Transaction & { sid: string }>();
  const refresh = new Map<string, { sid: string; scope: string }>();
  /** Set to answer without a refresh token, as for a sign-in without offline access. */
  const flags = { withoutRefresh: false, configurationFailures: 0 };
  const calls: { path: string; headers: Headers; body: unknown }[] = [];
  const users = { password: "correct-password-1", email: "ann@example.test", subject: "user-1" };
  async function tokens(sid: string, scope: string, nonce?: string) {
    const now = Math.floor(Date.now() / 1000);
    const access = await new SignJWT({
      azp: clientId,
      client_id: clientId,
      sid,
      scope,
      actor_type: "application_user",
      application_id: applicationId,
    })
      .setProtectedHeader({ alg: "EdDSA", kid: "key-1", typ: "at+jwt" })
      .setIssuer(issuer)
      .setAudience(resource)
      .setSubject(users.subject)
      .setIssuedAt(now)
      .setExpirationTime(now + 600)
      .sign(privateKey);
    const idToken = await new SignJWT({
      nonce,
      sid,
      actor_type: "application_user",
      application_id: applicationId,
    })
      .setProtectedHeader({ alg: "EdDSA", kid: "key-1" })
      .setIssuer(issuer)
      .setAudience(clientId)
      .setSubject(users.subject)
      .setIssuedAt(now)
      .setExpirationTime(now + 600)
      .sign(privateKey);
    const next = id();
    refresh.set(next, { sid, scope });
    return {
      access_token: access,
      token_type: "Bearer",
      expires_in: 600,
      id_token: idToken,
      ...(flags.withoutRefresh ? {} : { refresh_token: next, refresh_token_expires_in: 86400 }),
    };
  }
  const reply = (body: object, status = 200) => Response.json(body, { status });
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname.slice(new URL(issuer).pathname.length);
    const headers = new Headers(init?.headers);
    const text = typeof init?.body === "string" ? init.body : String(init?.body ?? "");
    const body = headers.get("content-type")?.includes("json")
      ? JSON.parse(text)
      : Object.fromEntries(new URLSearchParams(text));
    calls.push({ path, headers, body });
    if (path === "/jwks") {
      return reply({ keys: [jwk] });
    }
    const basic = "Basic " + Buffer.from(clientId + ":" + clientSecret).toString("base64");
    if (path !== "/oauth2/userinfo" && headers.get("authorization") !== basic) {
      return reply({ error: "invalid_client" }, 401);
    }
    if (path === "/headless/v1/configuration") {
      if (flags.configurationFailures > 0) {
        flags.configurationFailures -= 1;
        return reply({ code: "RATE_LIMITED" }, 429);
      }
      return reply({
        methods: {
          password: { signIn: true, signUp: true, reset: true, minLength: 10, maxLength: 128 },
          emailOtp: { signIn: true, signUp: false, codeLength: 6 },
          phoneOtp: { signIn: false, signUp: false, codeLength: 6 },
          social: [{ provider: "google", signUp: true }],
        },
        requireFirstName: true,
        emailVerificationRequired: false,
        emailVerificationMethod: "link",
        defaultLocale: "en",
        revision: 1,
      });
    }
    if (path === "/headless/v1/transactions") {
      const transaction = id();
      transactions.set(transaction, {
        state: body.state,
        nonce: body.nonce,
        challenge: body.code_challenge,
        scope: body.scope,
      });
      return reply({ transaction_id: transaction, expires_in: 600 }, 201);
    }
    const stepMatch = /^\/headless\/v1\/transactions\/([\w-]+)\/(.+)$/.exec(path);
    if (stepMatch) {
      const current = transactions.get(stepMatch[1]!);
      if (!current) {
        return reply({ error: "transaction_expired" }, 400);
      }
      transactions.delete(stepMatch[1]!);
      const rotated = id();
      transactions.set(rotated, current);
      switch (stepMatch[2]) {
        case "password/sign-in": {
          if (body.password !== users.password) {
            return reply({ error: "invalid_grant", transaction_id: rotated }, 400);
          }
          const code = id();
          codes.set(code, { ...current, sid: id() });
          return reply({ status: "completed", code, state: current.state, iss: issuer });
        }
        case "password/forgot":
          return reply({ status: "reset_link_sent", transaction_id: rotated });
        case "email-otp/send":
          return reply({
            status: "otp_sent",
            transaction_id: rotated,
            resend_after: 30,
            expires_in: 300,
          });
        case "social/start":
          return reply({
            status: "redirect",
            url: issuer + "/headless/v1/social/launch?ticket=" + id(),
          });
      }
    }
    if (path === "/oauth2/token") {
      if (body.grant_type === "authorization_code") {
        const grant = codes.get(body.code);
        codes.delete(body.code);
        const challenge = createHash("sha256").update(body.code_verifier).digest("base64url");
        if (!grant || grant.challenge !== challenge || body.resource !== resource) {
          return reply({ error: "invalid_grant" }, 400);
        }
        return reply(await tokens(grant.sid, grant.scope, grant.nonce));
      }
      const previous = refresh.get(body.refresh_token);
      refresh.delete(body.refresh_token);
      if (!previous) {
        return reply({ error: "invalid_grant" }, 400);
      }
      const rotated = await tokens(previous.sid, previous.scope);
      return reply({ ...rotated, id_token: undefined });
    }
    if (path === "/oauth2/userinfo") {
      return reply({
        sub: "user-1",
        email: users.email,
        email_verified: true,
        name: "Ann Lee",
        given_name: "Ann",
        family_name: "Lee",
      });
    }
    if (path === "/headless/v1/logout") {
      refresh.delete(body.refresh_token);
      return reply({ status: "logged_out" });
    }
    if (path === "/headless/v1/account/sessions") {
      return reply({
        sessions: [],
        reauthentication_required: false,
        canChangePassword: true,
        canSetPassword: false,
        canChangeEmail: true,
        emailChangePending: false,
        emailConfirmationRequired: false,
      });
    }
    if (path === "/headless/v1/account/profile/update") {
      return reply({ status: "profile_updated" });
    }
    if (path === "/headless/v1/password/reset") {
      return body.token === "reset-token-1234567890"
        ? reply({ status: "password_reset" })
        : reply({ error: "invalid_grant" }, 400);
    }
    return reply({ error: "not_found" }, 404);
  };
  return Object.assign(flags, {
    fetch: fetch as typeof globalThis.fetch,
    calls,
    refresh,
    users,
    transactions,
  });
}

/** A browser with a cookie jar for one origin that honours the `Path` of each cookie. */
function browser(auth: ZaytraAuth) {
  const jar = new Map<string, string>();
  const paths = new Map<string, string>();
  function store(response: Response) {
    for (const header of response.headers.getSetCookie()) {
      const [pair] = header.split(";");
      const index = pair!.indexOf("=");
      const name = pair!.slice(0, index);
      const value = pair!.slice(index + 1);
      if (/Max-Age=0/.test(header)) {
        jar.delete(name);
      } else {
        jar.set(name, value);
        paths.set(name, /Path=([^;]+)/.exec(header)?.[1] ?? "/");
      }
    }
    return response;
  }
  const cookie = (path = "/api/auth/") =>
    [...jar]
      .filter(([name]) => {
        const scope = paths.get(name) ?? "/";
        return path === scope || path.startsWith(scope.endsWith("/") ? scope : scope + "/");
      })
      .map(([name, value]) => name + "=" + value)
      .join("; ");
  return {
    jar,
    /** The Cookie header a browser sends for a page at `path`. */
    cookie,
    async post(path: string, body: object = {}, headers: Record<string, string> = {}) {
      return store(
        await auth.handler(
          new Request(origin + "/api/auth/" + path, {
            method: "POST",
            headers: {
              origin,
              "sec-fetch-site": "same-origin",
              "x-zaytra-auth": "1",
              "content-type": "application/json",
              "x-forwarded-for": "203.0.113.7",
              cookie: cookie(),
              ...headers,
            },
            body: JSON.stringify(body),
          }),
        ),
      );
    },
    async get(path: string) {
      return store(
        await auth.handler(
          new Request(origin + "/api/auth/" + path, { headers: { cookie: cookie() } }),
        ),
      );
    },
  };
}

function setup(options: Partial<Parameters<typeof createZaytraAuth>[0]> = {}) {
  const iam = fakeIam();
  const auth = createZaytraAuth({
    ...options,
    issuer,
    clientId,
    clientSecret,
    origin,
    secret: "a-cookie-secret-that-is-long-enough-123",
    fetch: iam.fetch,
    ...options,
  });
  return { iam, auth, client: browser(auth) };
}

async function signIn(client: ReturnType<typeof browser>, password = "correct-password-1") {
  const { attemptId } = await (
    await client.post("start", { channel: "headless", consent: true })
  ).json();
  return client.post("step", {
    attemptId,
    step: { kind: "password/sign-in", email: "ann@example.test", password },
  });
}

describe("createZaytraAuth", () => {
  it("derives the realm, resource and callback from the issuer", () => {
    const { auth } = setup();
    expect(auth.settings).toMatchObject({
      issuer,
      realm: "application",
      basePath: "/api/auth",
      redirectUri: origin + "/api/auth/callback",
    });
    expect(auth.settings.scopes).toContain("account.profile.write");
    expect(() =>
      createZaytraAuth({
        issuer: "https://iam.example.test/other",
        clientId,
        clientSecret,
        origin,
        secret: "x".repeat(32),
      }),
    ).toThrow(/issuer/);
    expect(() =>
      createZaytraAuth({ issuer, clientId, clientSecret, origin, secret: "short" }),
    ).toThrow(/secret/);
  });

  it("rejects cross-site and non-JSON requests", async () => {
    const { client } = setup();
    expect((await client.post("configuration", {}, { origin: "https://evil.test" })).status).toBe(
      403,
    );
    expect((await client.post("configuration", {}, { "x-zaytra-auth": "" })).status).toBe(403);
    expect((await client.post("configuration", {}, { "content-type": "text/plain" })).status).toBe(
      415,
    );
    expect((await client.post("unknown")).status).toBe(404);
  });

  it("returns the public configuration", async () => {
    const { client } = setup();
    const response = await client.post("configuration");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({
      realm: "application",
      requireFirstName: true,
      methods: { password: { signIn: true, minLength: 10 }, social: [{ provider: "google" }] },
    });
  });

  it("SC-ea71 signs in with a password, keeps the refresh token in an encrypted cookie and refreshes", async () => {
    const { client, iam } = setup();
    const completed = await signIn(client);
    expect(completed.status).toBe(200);
    const body = await completed.json();
    expect(body).toMatchObject({ status: "completed" });
    expect(body.accessToken).toBeTypeOf("string");
    expect(body.loginId).toMatch(/^[\w-]{43}$/);
    expect(JSON.stringify(body)).not.toContain("refresh");
    const session = client.jar.get("zaytra_refresh");
    expect(session).toBeDefined();
    expect([...iam.refresh.keys()].some((token) => session!.includes(token))).toBe(false);
    const header = completed.headers.getSetCookie().find((c) => c.startsWith("zaytra_refresh"));
    expect(header).toMatch(/HttpOnly; SameSite=Lax; Max-Age=\d+; Secure/);
    expect(header).toContain("Path=/api/auth");

    const step = iam.calls.find((call) => call.path.endsWith("/password/sign-in"))!;
    expect(step.headers.get("zaytra-end-user-ip")).toBe("203.0.113.7");
    expect(step.body).toMatchObject({ verify_uri: origin + "/api/auth/verified" });

    const refreshed = await client.post("refresh");
    expect(refreshed.status).toBe(200);
    const next = await refreshed.json();
    expect(next.loginId).toBe(body.loginId);

    const user = await client.post("user", {}, { authorization: "Bearer " + next.accessToken });
    expect(await user.json()).toMatchObject({
      id: "user-1",
      email: "ann@example.test",
      firstName: "Ann",
      lastName: "Lee",
      name: "Ann Lee",
    });
  });

  it("keeps a failed attempt usable with the rotated transaction", async () => {
    const { client } = setup();
    const { attemptId } = await (
      await client.post("start", { channel: "headless", consent: true })
    ).json();
    const step = (password: string) =>
      client.post("step", {
        attemptId,
        step: { kind: "password/sign-in", email: "ann@example.test", password },
      });
    const failed = await step("wrong-password-12");
    expect(failed.status).toBe(400);
    expect(await failed.json()).toEqual({ code: "INVALID_CREDENTIALS" });
    expect((await step("correct-password-1")).status).toBe(200);
  });

  it("requires the session cookie for account calls and maps their results", async () => {
    const { client, auth } = setup();
    const { accessToken } = await (await signIn(client)).json();
    const authorization = { authorization: "Bearer " + accessToken };
    const sessions = await client.post("account/sessions", {}, authorization);
    expect(await sessions.json()).toMatchObject({
      reauthenticationRequired: false,
      canSetPassword: false,
    });
    expect(
      await (
        await client.post(
          "account/profile/update",
          { firstName: "Anna", lastName: null },
          authorization,
        )
      ).json(),
    ).toEqual({ status: "profile_updated" });
    const other = browser(auth);
    expect((await other.post("account/sessions", {}, authorization)).status).toBe(401);
    expect(
      (await client.post("account/sessions", {}, { authorization: "Bearer forged.token.value" }))
        .status,
    ).toBe(401);
    const request = new Request(origin + "/api/data", { headers: authorization });
    expect(await auth.getAuth(request)).toMatchObject({ userId: "user-1" });
    expect(await auth.getAuth(new Request(origin + "/api/data"))).toBeNull();
  });

  it("SC-ea72 asks IAM for offline access only after the user consented", async () => {
    const { client, iam } = setup();
    expect((await client.post("start", { channel: "headless" })).status).toBe(400);
    await client.post("start", { channel: "headless", consent: false });
    await client.post("start", { channel: "headless", consent: true });
    const scopes = [...iam.transactions.values()].map((transaction) => transaction.scope);
    expect(scopes[0]).not.toContain("offline_access");
    expect(scopes[1]).toContain("offline_access");
    const configuration = await (await client.post("configuration")).json();
    expect(configuration.session).toEqual({ offlineAccess: "consent", maxAge: 604800 });
  });

  it("rejects requests for another host", async () => {
    const { auth } = setup();
    const response = await auth.handler(
      new Request("https://other.example.test/api/auth/configuration", {
        method: "POST",
        headers: {
          host: "other.example.test",
          origin,
          "sec-fetch-site": "same-origin",
          "x-zaytra-auth": "1",
          "content-type": "application/json",
        },
        body: "{}",
      }),
    );
    expect(response.status).toBe(404);
  });

  it("compares the Host header without regard to case", async () => {
    const { auth } = setup();
    const response = await auth.handler(
      new Request(origin + "/api/auth/configuration", {
        method: "POST",
        headers: {
          host: "APP.Example.TEST",
          origin,
          "sec-fetch-site": "same-origin",
          "x-zaytra-auth": "1",
          "content-type": "application/json",
        },
        body: "{}",
      }),
    );
    expect(response.status).toBe(200);
  });

  it("does not share a failed configuration load between browsers", async () => {
    const { iam, auth, client } = setup();
    iam.configurationFailures = 1;
    const other = browser(auth);
    const [first, second] = await Promise.all([
      client.post("configuration"),
      other.post("configuration"),
    ]);
    expect(first.status).toBe(429);
    expect(second.status).toBe(200);
  });

  it("reports a session to pages outside the handler path", async () => {
    const { client, auth } = setup();
    const request = () =>
      new Request(origin + "/projects", { headers: { cookie: client.cookie("/projects") } });
    expect(await auth.hasSession(request())).toBe(false);
    await signIn(client);
    // The refresh token stays under /api/auth; pages see only the presence cookie.
    expect(client.cookie("/projects")).not.toContain("zaytra_refresh");
    expect(client.cookie("/projects")).toContain("__Host-zaytra_session=");
    expect(await auth.hasSession(request())).toBe(true);
    await client.post("logout");
    expect(client.jar.has("__Host-zaytra_session")).toBe(false);
    expect(await auth.hasSession(request())).toBe(false);
    const broken = new Request(origin + "/projects", {
      headers: { cookie: "zaytra_x=" + "a".repeat(20000) },
    });
    expect(await auth.hasSession(broken)).toBe(false);
  });

  it("keeps answering when another path or subdomain shadows a cookie", async () => {
    const { client } = setup();
    await signIn(client);
    const session = client.jar.get("zaytra_refresh");
    const response = await client.post(
      "logout",
      {},
      {
        cookie: client.cookie() + "; zaytra_refresh=" + session,
      },
    );
    expect(response.status).toBeLessThan(500);
    expect(response.headers.getSetCookie().some((c) => c.startsWith("zaytra_refresh=;"))).toBe(
      true,
    );
    const large = await client.post(
      "configuration",
      {},
      {
        cookie: client.cookie() + "; app_state=" + "a".repeat(20000),
      },
    );
    expect(large.status).toBe(200);
  });

  it("SC-ea73 reverifies the signed-in user and replaces the stale session", async () => {
    const { client, iam } = setup();
    const first = await (await signIn(client)).json();
    const stale = client.jar.get("zaytra_refresh");
    const bearer = { authorization: "Bearer " + first.accessToken };
    // The attempt is bound to the signed-in user, read with the access token.
    expect((await client.post("start", { channel: "reverification" })).status).toBe(401);
    const { attemptId } = await (
      await client.post("start", { channel: "reverification" }, bearer)
    ).json();
    const other = await client.post("step", {
      attemptId,
      step: { kind: "password/sign-in", email: "eve@example.test", password: "correct-password-1" },
    });
    expect(other.status).toBe(403);
    expect(await other.json()).toEqual({ code: "ACCESS_DENIED" });
    const forgot = await client.post("step", {
      attemptId,
      step: { kind: "password/forgot", email: "ann@example.test" },
    });
    expect(forgot.status).toBe(400);
    const done = await client.post("step", {
      attemptId,
      step: { kind: "password/sign-in", email: "ann@example.test", password: "correct-password-1" },
    });
    expect(done.status).toBe(200);
    const body = await done.json();
    expect(Object.keys(body).sort()).toEqual(["accessToken", "expiresAt", "loginId", "status"]);
    expect(body.loginId).not.toBe(first.loginId);
    expect(client.jar.get("zaytra_refresh")).not.toBe(stale);
    expect(iam.calls.some((call) => call.path === "/headless/v1/logout")).toBe(true);
    expect(iam.refresh.size).toBe(1);
  });

  it("SC-ea74 refuses a reverification that signs in another user", async () => {
    const { client, iam } = setup();
    const { accessToken } = await (await signIn(client)).json();
    const stale = client.jar.get("zaytra_refresh");
    const { attemptId } = await (
      await client.post(
        "start",
        { channel: "reverification" },
        { authorization: "Bearer " + accessToken },
      )
    ).json();
    iam.users.subject = "user-2";
    const done = await client.post("step", {
      attemptId,
      step: { kind: "password/sign-in", email: "ann@example.test", password: "correct-password-1" },
    });
    expect(done.status).toBe(403);
    expect(await done.json()).toEqual({ code: "ACCESS_DENIED" });
    expect(client.jar.get("zaytra_refresh")).toBe(stale);
  });

  it("starts a reverification only for a signed-in browser", async () => {
    const { client } = setup();
    expect((await client.post("start", { channel: "reverification" })).status).toBe(401);
  });

  it("offers two-step verification on platform realms only", async () => {
    const { client } = setup();
    const { accessToken } = await (await signIn(client)).json();
    const response = await client.post(
      "account/two-factor/enable",
      { password: "correct-password-1" },
      { authorization: "Bearer " + accessToken },
    );
    expect(response.status).toBe(404);
  });

  it("accepts the two-step verification step on platform realms only", async () => {
    const { client } = setup();
    const { attemptId } = await (
      await client.post("start", { channel: "headless", consent: true })
    ).json();
    const response = await client.post("step", {
      attemptId,
      step: { kind: "two-factor/verify", method: "totp", code: "123456" },
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_REQUEST" });
  });

  it("ends the IAM session on sign-out also without offline access", async () => {
    const { client, iam } = setup();
    const { attemptId } = await (
      await client.post("start", { channel: "headless", consent: false })
    ).json();
    iam.withoutRefresh = true;
    const done = await client.post("step", {
      attemptId,
      step: { kind: "password/sign-in", email: "ann@example.test", password: "correct-password-1" },
    });
    expect(done.status).toBe(200);
    expect((await client.post("refresh")).status).toBe(401);
    expect((await client.post("logout")).status).toBe(200);
    const logout = iam.calls.find((call) => call.path === "/headless/v1/logout")!;
    expect(logout.body).toMatchObject({ id_token_hint: expect.any(String) });
  });

  it("returns only the public authorization on refresh", async () => {
    const { client } = setup();
    await signIn(client);
    const body = await (await client.post("refresh")).json();
    expect(Object.keys(body).sort()).toEqual(["accessToken", "expiresAt", "loginId"]);
  });

  it("reports an unreachable key set as unavailable, not as a bad token", async () => {
    const { client, iam } = setup();
    const { accessToken } = await (await signIn(client)).json();
    // Another replica with an empty key cache while IAM serves no keys.
    const replica = createZaytraAuth({
      issuer,
      clientId,
      clientSecret,
      origin,
      secret: "a-cookie-secret-that-is-long-enough-123",
      fetch: async (input, init) =>
        String(input).endsWith("/jwks")
          ? new Response("bad gateway", { status: 502 })
          : iam.fetch(input, init),
    });
    const response = await replica.handler(
      new Request(origin + "/api/auth/user", {
        method: "POST",
        headers: {
          origin,
          "sec-fetch-site": "same-origin",
          "x-zaytra-auth": "1",
          "content-type": "application/json",
          authorization: "Bearer " + accessToken,
          cookie: client.cookie(),
        },
        body: "{}",
      }),
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ code: "AUTH_UNAVAILABLE" });
  });

  it("signs out and revokes the refresh token", async () => {
    const { client, iam } = setup();
    await signIn(client);
    const logout = await client.post("logout");
    expect(await logout.json()).toEqual({ status: "logged_out" });
    expect(client.jar.has("zaytra_refresh")).toBe(false);
    expect(iam.refresh.size).toBe(0);
    expect((await client.post("refresh")).status).toBe(401);
  });

  it("requests a reset link in a recovery attempt and sets the password from the link", async () => {
    const { client, iam } = setup();
    const { attemptId } = await (await client.post("start", { channel: "recovery" })).json();
    const sent = await client.post("step", {
      attemptId,
      step: { kind: "password/forgot", email: "ann@example.test" },
    });
    expect(await sent.json()).toEqual({ status: "reset_link_sent" });
    const forgot = iam.calls.find((call) => call.path.endsWith("/password/forgot"))!;
    expect(forgot.body).toMatchObject({ reset_uri: origin + "/api/auth/reset-link" });
    const transaction = iam.calls.find((call) => call.path === "/headless/v1/transactions")!;
    expect(transaction.body).toMatchObject({ scope: "openid email" });

    const link = await client.get("reset-link?token=reset-token-1234567890");
    expect(link.status).toBe(303);
    expect(link.headers.get("location")).toBe(origin + "/reset-password");
    expect(await (await client.post("reset", { password: "new-password-123" })).json()).toEqual({
      status: "password_reset",
    });
    expect((await client.post("reset", { password: "new-password-123" })).status).toBe(400);

    const broken = await client.get("reset-link?error=invalid_token");
    expect(broken.headers.get("location")).toBe(origin + "/reset-password?error=invalid");
  });

  it("starts a social sign-in and completes it on the callback", async () => {
    const { client } = setup();
    const { attemptId } = await (
      await client.post("start", {
        channel: "headless",
        consent: true,
        returnUrl: "/projects?tab=1",
      })
    ).json();
    const started = await client.post("step", {
      attemptId,
      step: { kind: "social/start", provider: "google" },
    });
    const body = await started.json();
    expect(body.status).toBe("redirect");
    expect(body.url).toContain(issuer + "/headless/v1/social/launch?ticket=");
    const denied = await client.get("callback?state=" + id() + "&iss=" + issuer);
    expect(denied.headers.get("location")).toBe(origin + "/sign-in?error=denied");
  });

  it("SC-ea74 returns a failed social reverification to its page with the reason", async () => {
    const { client, iam } = setup();
    const { accessToken } = await (await signIn(client)).json();
    const { attemptId } = await (
      await client.post(
        "start",
        { channel: "reverification", returnUrl: "/account?tab=security" },
        { authorization: "Bearer " + accessToken },
      )
    ).json();
    await client.post("step", { attemptId, step: { kind: "social/start", provider: "google" } });
    const { state } = [...iam.transactions.values()].at(-1)!;
    const back = await client.get(
      "callback?state=" + state + "&iss=" + encodeURIComponent(issuer) + "&error=access_denied",
    );
    expect(back.headers.get("location")).toBe(
      origin + "/account?tab=security&reverify_error=ACCESS_DENIED",
    );
    expect(client.jar.has("zaytra_refresh")).toBe(true);
  });

  it("never redirects outside the application", async () => {
    const { client } = setup();
    for (const returnUrl of ["//evil.test", "https://evil.test", "/\\evil.test", "/sign-in"]) {
      const response = await client.post("start", {
        channel: "headless",
        consent: true,
        returnUrl,
      });
      expect(response.status).toBe(200);
    }
    const verified = await client.get("verified?email_verified=true");
    expect(verified.headers.get("location")).toBe(origin + "/verify-email?result=success");
  });
});

describe("operator realm", () => {
  const opsIssuer = iamOrigin + "/auth/ops";
  function opsAuth() {
    const calls: string[] = [];
    const auth = createZaytraAuth({
      issuer: opsIssuer,
      clientId: "zaytra-ops",
      clientSecret,
      origin,
      secret: "a-cookie-secret-that-is-long-enough-123",
      fetch: (async (input: string | URL | Request) => {
        const url = new URL(String(input));
        calls.push(url.pathname);
        if (url.pathname.endsWith("/headless/v1/configuration")) {
          return Response.json({
            realm: "platform",
            session: { offlineAccess: "consent", maxAge: 604800 },
            requireFirstName: true,
            emailVerificationRequired: true,
            methods: {
              password: { signIn: true, signUp: true, reset: true, minLength: 10, maxLength: 128 },
              emailOtp: { signIn: true, signUp: true, codeLength: 6 },
              phoneOtp: { signIn: true, signUp: true, codeLength: 6 },
              social: [{ provider: "google", signUp: true }],
            },
          });
        }
        return Response.json({ error: "unexpected" }, { status: 500 });
      }) as typeof globalThis.fetch,
    });
    return { auth, calls, client: browser(auth) };
  }

  it("SC-o9c1 offers only sign-in to operators", async () => {
    const { client, calls } = opsAuth();
    for (const path of [
      "account/sessions",
      "account/password/change",
      "account/two-factor/enable",
      "operator-invitation",
      "reset",
    ]) {
      expect((await client.post(path, {})).status).toBe(404);
    }
    for (const path of ["reset-link?token=x", "email-link?ticket=x"]) {
      expect((await client.get(path)).status).toBe(404);
    }
    const recovery = await client.post("start", { channel: "recovery" });
    expect(recovery.status).toBe(400);
    // The confirmation of an old sign-in is offered, and needs a session.
    const reverification = await client.post("start", { channel: "reverification" });
    expect(await reverification.json()).toEqual({ code: "SIGN_IN_REQUIRED" });
    const signUp = await client.post("step", {
      attemptId: id(),
      step: { kind: "password/sign-up", email: "a@example.test", password: "secret-password" },
    });
    expect(await signUp.json()).toEqual({ code: "INVALID_REQUEST" });
    // A platform second factor passes the filter and then needs the attempt, which is absent.
    const verify = await client.post("step", {
      attemptId: id(),
      step: { kind: "two-factor/verify", method: "totp", code: "123456" },
    });
    expect(await verify.json()).toEqual({ code: "TRANSACTION_EXPIRED" });
    expect(calls).toEqual([]);
  });

  it("SC-o9c1 publishes no sign-up, recovery or phone sign-in to operators", async () => {
    const { client } = opsAuth();
    const { methods } = await (await client.post("configuration")).json();
    expect(methods.password).toMatchObject({ signIn: true, signUp: false, reset: false });
    expect(methods.emailOtp).toMatchObject({ signIn: true, signUp: false });
    expect(methods.phoneOtp).toMatchObject({ signIn: false, signUp: false });
    expect(methods.social).toEqual([{ provider: "google", signUp: false }]);
  });
});
