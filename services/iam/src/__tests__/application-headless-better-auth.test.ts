import { beforeAll, describe, expect, it } from "@jest/globals";
import {
  parseAuthorizationRedirect,
  readBetterAuthRedirect,
} from "../api/http/application-auth/headless/ApplicationAuthHeadlessController.js";
import { ApplicationAuthorizationContextService } from "../api/http/application-auth/ui/ApplicationAuthorizationContextService.js";
import type { ApplicationAuthorizationContextRepository } from "../repositories/ApplicationAuthorizationContextRepository.js";
import type { ApplicationOAuthClientRepository } from "../repositories/ApplicationOAuthClientRepository.js";
import type { ApplicationAuthSecretService } from "../services/ApplicationAuthSecretService.js";
import {
  auth,
  contexts,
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
 * an in-memory database and IAM's own signed `oauth_query`, then exchanges the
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

  it("rejects an oauth_query signed with another secret", async () => {
    const { active } = transaction();
    const forged = new ApplicationAuthorizationContextService(
      {} as ApplicationAuthorizationContextRepository,
      {
        findActiveHostedUiClient: async () => ({ redirectUris: [redirectUri], scopes }),
      } as unknown as ApplicationOAuthClientRepository,
      {
        deriveRealmSecret: () => "another-secret-0123456789abcdef0123456789",
      } as unknown as ApplicationAuthSecretService,
    );
    const response = await headlessSignIn({
      email,
      password,
      rememberMe: true,
      oauth_query: await forged.buildSignedOAuthQuery(runtime, active),
    });

    expect(response.ok).toBe(false);
    expect(await readBetterAuthRedirect(response)).toBeNull();
  });
});
