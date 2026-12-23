import { createLocalJWKSet, jwtVerify, type JSONWebKeySet } from "jose";
import { tokenKey } from "../auth/tokenKey.js";
import { beforeAll, describe, expect, it, jest } from "@jest/globals";
import {
  parseAuthorizationRedirect,
  readBetterAuthRedirect,
} from "../api/http/application-auth/headless/ApplicationAuthHeadlessController.js";
import { ApplicationAuthorizationContextService } from "../api/http/application-auth/headless/ApplicationAuthorizationContextService.js";
import type { ApplicationAuthorizationContextRepository } from "../repositories/ApplicationAuthorizationContextRepository.js";
import type { ApplicationOAuthClientRepository } from "../repositories/ApplicationOAuthClientRepository.js";
import type { ApplicationAuthSecretService } from "../services/ApplicationAuthSecretService.js";
import {
  auth,
  clientId,
  db,
  directProtocol,
  resource,
  contexts,
  seedClient,
  email,
  exchangeCode,
  issuer,
  password,
  publicBaseUrl,
  redirectUri,
  runtime,
  scopes,
  seedHeadlessRealm,
  transaction,
} from "./support/headlessBetterAuthRealm.js";

/**
 * Headless sign-in relies on Better Auth's oauth-provider after-hook turning a
 * new session into an authorization code in the same in-process JSON response
 * (plan section 8, step 1). This suite runs the real Better Auth 1.7.30 with
 * an in-memory database and the provider's signed `oauth_query`, then exchanges the
 * code on the token endpoint like the client application server does.
 */

/** Same request shape as `ApplicationAuthHeadlessController.callBetterAuth`. */
function headlessSignIn(body: Record<string, unknown>): Promise<Response> {
  return auth.handler(
    new Request(`${issuer}/sign-in/email`, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json; charset=utf-8",
        origin: publicBaseUrl,
        "x-forwarded-for": "203.0.113.10",
      },
      body: JSON.stringify(body),
      redirect: "manual",
    }),
  );
}

beforeAll(seedHeadlessRealm);

describe("headless sign-in against Better Auth 1.7.30", () => {
  it("issues an authorization code in the JSON sign-in response and exchanges it", async () => {
    const { active, verifier } = transaction();
    const response = await headlessSignIn({
      email,
      password,
      rememberMe: true,
      oauth_query: await contexts.buildSignedOAuthQuery(runtime, active),
    });

    const target = await readBetterAuthRedirect(response);
    expect(target).not.toBeNull();
    await expect(
      contexts.assertOAuthRedirectTarget(runtime, active, target!),
    ).resolves.not.toThrow();
    const authorization = parseAuthorizationRedirect(target!, {
      state: active.context.state,
      issuer,
    });
    expect(authorization).not.toBeNull();

    const token = await exchangeCode(authorization!.code, verifier);
    const tokens = (await token.json()) as Record<string, unknown>;
    expect(token.status).toBe(200);
    expect(tokens).toEqual(
      expect.objectContaining({
        access_token: expect.any(String),
        refresh_token: expect.any(String),
        id_token: expect.any(String),
      }),
    );
  });

  it("keeps the code and refresh bound to the originating client on the standalone provider", async () => {
    const other = "other-web-client";
    const secret = "other-client-secret-0123456789";
    await seedClient(other, secret);
    const { active, verifier } = transaction();
    const response = await headlessSignIn({
      email,
      password,
      rememberMe: true,
      oauth_query: await contexts.buildSignedOAuthQuery(runtime, active),
    });
    const target = await readBetterAuthRedirect(response);
    const code = new URL(target!).searchParams.get("code")!;
    const wrong = await directProtocol(
      "token",
      {
        grant_type: "authorization_code",
        code,
        code_verifier: verifier,
        redirect_uri: redirectUri,
        resource,
      },
      other,
      secret,
    );
    expect(wrong.status).toBe(400);
    const initial = await exchangeCode(code, verifier);
    expect(initial.status).toBe(200);
    const first = (await initial.json()) as { refresh_token: string; access_token: string };
    const refresh = (token: string, scope?: string) => ({
      grant_type: "refresh_token",
      resource,
      refresh_token: token,
      ...(scope ? { scope } : {}),
    });
    expect(
      (await directProtocol("token", refresh(first.refresh_token), other, secret)).status,
    ).toBe(400);
    const incomplete = await directProtocol("token", refresh(first.refresh_token, "openid email"));
    expect(incomplete.status).toBe(200);
    const second = (await incomplete.json()) as { refresh_token: string; access_token: string };
    const last = await directProtocol("token", refresh(second.refresh_token));
    expect(last.status).toBe(200);
    const final = (await last.json()) as { access_token: string };
    expect(final).not.toHaveProperty("refresh_token");
    const keys = await auth.handler(new Request(issuer + "/jwks"));
    const jwks = createLocalJWKSet((await keys.json()) as JSONWebKeySet);
    for (const token of [first, second, final]) {
      const { payload } = await jwtVerify(token.access_token, jwks, {
        issuer,
        audience: resource,
        typ: "at+jwt",
      });
      expect(payload).toMatchObject({
        client_id: clientId,
        azp: clientId,
        sid: expect.any(String),
        jti: expect.any(String),
      });
    }
    const rows = db.oauthRefreshToken.filter(
      (row) => row.authorizationCodeId === tokenKey(code, "authorization_code"),
    );
    expect(rows).toHaveLength(2);
    const rowFor = (value: string) =>
      rows.find((row) => row.token === tokenKey(value, "refresh_token"))!;
    expect(Boolean(rowFor(first.refresh_token).revoked)).toBe(true);
    // 1.7.30 narrows the replacement's scope and leaves it live after a terminal exchange.
    const terminal = rowFor(second.refresh_token);
    expect(terminal.scopes).toEqual(["openid", "email"]);
    expect(Boolean(terminal.revoked || terminal.rotatedAt)).toBe(false);
  });

  it.each([undefined, "access_token", "refresh_token"])(
    "reports unknown revocation directly with hint %s",
    async (hint) => {
      const response = await directProtocol("revoke", {
        token: "unknown-token",
        ...(hint ? { token_type_hint: hint } : {}),
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: "invalid_request" });
    },
  );

  it("starts a fresh headless login and discards a transaction from an older key", async () => {
    const { active } = transaction();
    const params = new URLSearchParams(await contexts.buildSignedOAuthQuery(runtime, active));
    expect(params.has("prompt")).toBe(false);
    const verified = await auth.api.authorizationState({
      body: { oauth_query: params.toString() },
    });
    expect(verified.sessionId).toBeUndefined();
    params.append("unexpected", "unsigned");
    await expect(
      auth.api.authorizationState({ body: { oauth_query: params.toString() } }),
    ).rejects.toThrow();
    await expect(
      contexts.buildSignedOAuthQuery({ ...runtime, secretKeyVersion: 2 }, active),
    ).rejects.toThrow("Authorization context expired");
  });

  it("answers a wrong password without a redirect", async () => {
    const { active } = transaction();
    const response = await headlessSignIn({
      email,
      password: "wrong-password-value",
      rememberMe: true,
      oauth_query: await contexts.buildSignedOAuthQuery(runtime, active),
    });

    expect(response.status).toBe(401);
    expect(await readBetterAuthRedirect(response)).toBeNull();
  });

  it("propagates unavailable authorization state separately from an invalid signature", async () => {
    const { active } = transaction();
    const failure = new Error("storage unavailable");
    const state = jest.spyOn(auth.api, "authorizationState").mockRejectedValueOnce(failure);
    try {
      await expect(contexts.buildSignedOAuthQuery(runtime, active)).rejects.toBe(failure);
    } finally {
      state.mockRestore();
    }
  });

  it("rejects an oauth_query signed with another secret", async () => {
    const { active } = transaction();
    const forged = new ApplicationAuthorizationContextService(
      {} as ApplicationAuthorizationContextRepository,
      {
        findActiveAuthorizationClient: async () => ({ redirectUris: [redirectUri], scopes }),
      } as unknown as ApplicationOAuthClientRepository,
      {
        deriveRealmSecret: () => "another-secret-0123456789abcdef0123456789",
      } as unknown as ApplicationAuthSecretService,
    );
    await expect(forged.buildSignedOAuthQuery(runtime, active)).rejects.toThrow(
      "Signed authorization query is invalid",
    );
  });
});
