import type { APIRequestContext } from "@playwright/test";
import { createLocalJWKSet, jwtVerify } from "jose";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { expect } from "./api.js";
import { standPort } from "./stand.js";
import { httpRequest } from "./testing.js";

/** Only the server fixture authenticates the Admin client. It owns the PKCE verifier. */
export async function platformOAuth(request: APIRequestContext, iam: string) {
  const metadata = await httpRequest(
    request,
    iam + "/.well-known/oauth-authorization-server/auth/platform",
    "/.well-known/oauth-authorization-server/auth/platform",
    { method: "GET" },
  );
  expect(metadata.status()).toBe(200);
  const discovery = await metadata.json();
  const issuer = discovery.issuer as string;
  expect(issuer).toBe(`http://localhost:${standPort(11010)}/auth/platform`);
  expect(discovery.token_endpoint_auth_methods_supported).toEqual(["client_secret_basic"]);
  const client = "zaytra-admin";
  const resource = "urn:zaytra:admin";
  const [redirectUri] = JSON.parse(process.env.ADMIN_AUTH_CALLBACK_URLS!) as [string];
  expect(new URL(redirectUri).hostname).toBe("127.0.0.1");
  const authorization =
    "Basic " + Buffer.from(client + ":" + process.env.ADMIN_AUTH_CLIENT_SECRET).toString("base64");
  const headers = {
    authorization,
    "zaytra-end-user-ip":
      "2001:db8:" + randomBytes(2).toString("hex") + ":" + randomBytes(2).toString("hex") + "::1",
    "zaytra-end-user-agent": "End-to-end test",
  };
  const scope =
    "openid profile email offline_access account.sessions.read account.sessions.revoke account.credentials.write";
  const email = "platform-" + randomUUID() + "@example.test";
  const password = randomBytes(24).toString("base64url");
  function transaction() {
    const verifier = randomBytes(32).toString("base64url");
    return {
      verifier,
      fields: {
        redirect_uri: redirectUri,
        resource,
        scope,
        state: randomUUID(),
        nonce: randomUUID(),
        code_challenge: createHash("sha256").update(verifier).digest("base64url"),
        code_challenge_method: "S256",
      },
    };
  }
  async function exchange(code: string, verifier: string, nonce: string) {
    const response = await httpRequest(
      request,
      discovery.token_endpoint,
      "/auth/platform/oauth2/token",
      {
        method: "POST",
        headers,
        form: {
          grant_type: "authorization_code",
          code,
          code_verifier: verifier,
          resource,
          redirect_uri: redirectUri,
        },
      },
    );
    expect(response.status()).toBe(200);
    expect(response.headers()["set-cookie"]).toBeUndefined();
    const tokens = await response.json();
    const keys = createLocalJWKSet(
      await (
        await httpRequest(request, discovery.jwks_uri, "/auth/platform/jwks", { method: "GET" })
      ).json(),
    );
    const { payload, protectedHeader } = await jwtVerify(tokens.access_token, keys, {
      issuer,
      audience: resource,
    });
    const id = await jwtVerify(tokens.id_token, keys, {
      issuer,
      audience: client,
      algorithms: ["EdDSA"],
    });
    expect(id.payload.nonce).toBe(nonce);
    expect(id.payload.sub).toBe(payload.sub);
    expect(tokens.refresh_token_expires_in).toBeGreaterThan(0);
    expect(protectedHeader.typ).toBe("at+jwt");
    expect(payload.client_id).toBe(client);
    expect(payload.token_family_id).toBeTruthy();
    expect(payload.actor_type).toBe("platform_user");
    expect(payload.application_id).toBeUndefined();
    expect(payload.azp).toBe(client);
    expect(Boolean(tokens.refresh_token)).toBe(true);
    return { tokens, payload };
  }
  const api = issuer + "/headless/v1";
  async function passwordFlow(action: "sign-up" | "sign-in", requestedScope = scope) {
    const { verifier, fields } = transaction();
    const tx = await httpRequest(
      request,
      api + "/transactions",
      "/auth/platform/headless/v1/transactions",
      { method: "POST", headers, data: { ...fields, scope: requestedScope } },
    );
    expect(tx.status()).toBe(201);
    const id = (await tx.json()).transaction_id;
    const login = await httpRequest(
      request,
      api + "/transactions/" + id + "/password/" + action,
      `/auth/platform/headless/v1/transactions/{transaction}/password/${action}`,
      {
        method: "POST",
        headers,
        data: { email, password, verify_uri: new URL("/verify", redirectUri).href },
      },
    );
    expect(login.status()).toBe(200);
    expect(login.headers()["set-cookie"]).toBeUndefined();
    const result = await login.json();
    expect(result.status).toBe("completed");
    expect(result.state).toBe(fields.state);
    expect(result.iss).toBe(issuer);
    return exchange(result.code, verifier, fields.nonce);
  }
  const sessions = (accessToken: string) =>
    httpRequest(request, api + "/account/sessions", "/auth/platform/headless/v1/account/sessions", {
      method: "GET",
      headers: { ...headers, "zaytra-end-user-access-token": accessToken },
    });
  const revoke = (
    accessToken: string,
    action: "revoke" | "revoke-others" | "revoke-all",
    sessionId?: string,
  ) =>
    httpRequest(
      request,
      api + "/account/sessions/" + action,
      `/auth/platform/headless/v1/account/sessions/${action}`,
      {
        method: "POST",
        headers: { ...headers, "zaytra-end-user-access-token": accessToken },
        data: { sessionId },
      },
    );
  function recoveryLink(text: string) {
    const raw = text.match(/https?:\/\/\S+/u)?.[0];
    if (!raw) {
      throw new Error("Missing recovery link");
    }
    const url = new URL(raw);
    const token = url.searchParams.get("token");
    if (
      url.origin + url.pathname !== api + "/password/reset-link" ||
      !url.searchParams.get("ref") ||
      !token
    ) {
      throw new Error("Invalid recovery link");
    }
    return { url: url.href, token };
  }
  const logout = (refreshToken: string) =>
    httpRequest(request, api + "/logout", "/auth/platform/headless/v1/logout", {
      method: "POST",
      headers,
      data: { refresh_token: refreshToken },
    });
  expect(discovery.authorization_endpoint).toBeUndefined();
  expect(discovery.end_session_endpoint).toBeUndefined();
  expect(discovery.zaytra_headless_transaction_endpoint).toBe(api + "/transactions");
  return {
    headers,
    discovery,
    recoveryLink,
    api,
    issuer,
    resource,
    redirectUri,
    email,
    password,
    register: () => passwordFlow("sign-up"),
    signIn: (requestedScope?: string) => passwordFlow("sign-in", requestedScope),
    sessions,
    revoke,
    logout,
    transaction,
    exchange,
  };
}
