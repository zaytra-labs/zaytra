import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createLocalJWKSet, jwtVerify } from "jose";
import { test, expect } from "../../../fixtures/api.js";
import { session } from "../../../fixtures/session.js";
import { graphql } from "../../../fixtures/graphql.js";
import {
  ApplicationCreateDocument,
  ApplicationUpdateDocument,
  ApplicationAuthMethodCapability,
  ApplicationRegistrationMode,
  ApplicationOAuthClientOperationAction,
  ApplicationOAuthClientType,
  ApplicationOAuthClientEnvironment,
} from "../../../codegen/graphql.js";

test("OAuth/OIDC: PKCE code flow, signed ID token and one-time code", async ({
  request,
  endpoints,
}) => {
  const owner = await session(request, endpoints.gateway);
  const created = (
    await graphql(
      request,
      endpoints.gateway,
      ApplicationCreateDocument,
      {
        input: {
          organizationId: owner.organizationId,
          name: `realm-${owner.suffix}`,
          displayName: "Migration realm",
        },
      },
      owner.headers,
    )
  ).applicationMutation.applicationCreate;
  expect(created.userErrors).toEqual([]);
  const app = created.application!;
  const redirectUri = "http://localhost:13001/callback";
  const configured = (
    await graphql(
      request,
      endpoints.gateway,
      ApplicationUpdateDocument,
      {
        organizationId: owner.organizationId,
        applicationId: app.id,
        operations: {
          authentication: {
            registrationMode: ApplicationRegistrationMode.Open,
            emailVerificationRequired: false,
            trustedOrigins: ["http://localhost:13001"],
          },
          authenticationMethods: [
            {
              methodId: "password",
              enabledCapabilities: [
                ApplicationAuthMethodCapability.SignIn,
                ApplicationAuthMethodCapability.SignUp,
              ],
            },
          ],
          oauthClients: [
            {
              action: ApplicationOAuthClientOperationAction.Create,
              create: {
                name: "Migration public client",
                clientType: ApplicationOAuthClientType.Public,
                environment: ApplicationOAuthClientEnvironment.Development,
                redirectUris: [redirectUri],
                skipConsent: false,
              },
            },
          ],
        },
      },
      owner.headers,
    )
  ).applicationMutation.applicationUpdate;
  expect(configured.userErrors).toEqual([]);
  expect(configured.operationResults.every((r) => r.applied && r.errors.length === 0)).toBe(true);
  const enabled = (
    await graphql(
      request,
      endpoints.gateway,
      ApplicationUpdateDocument,
      {
        organizationId: owner.organizationId,
        applicationId: app.id,
        operations: { authenticationRealmEnabled: true },
      },
      owner.headers,
    )
  ).applicationMutation.applicationUpdate;
  expect(enabled.userErrors).toEqual([]);
  const clientId = configured.operationResults.find((r) => r.oauthClient)!.oauthClient!.clientId;
  expect(clientId).toBeTruthy();
  const issuer = app.auth.protocolUrls.issuer;
  const resource = `urn:zaytra:application:${new URL(issuer).pathname.split("/").at(-1)}`;
  const discoveryResponse = await request.get(`${issuer}/.well-known/openid-configuration`);
  expect(discoveryResponse.status()).toBe(200);
  const discovery = await discoveryResponse.json();
  expect(discovery.issuer).toBe(issuer);
  expect(discovery.code_challenge_methods_supported).toContain("S256");
  const email = `realm-${randomUUID()}@example.com`;
  const signup = await request.post(`${issuer}/sign-up/email`, {
    headers: { origin: "http://localhost:13001" },
    data: { email, password: `Realm!${randomUUID()}`, name: "Realm user" },
  });
  expect(signup.status(), await signup.text()).toBe(200);
  const verifier = randomBytes(32).toString("base64url");
  const nonce = randomUUID();
  const state = randomUUID();
  const authorize = await request.get(discovery.authorization_endpoint, {
    maxRedirects: 0,
    params: {
      resource,
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "openid profile email",
      state,
      nonce,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    },
  });
  expect([302, 303], await authorize.text()).toContain(authorize.status());
  const consentUrl = new URL(authorize.headers().location, issuer);
  expect(consentUrl.pathname).toBe(`${new URL(issuer).pathname}/consent`);
  const consent = await request.get(consentUrl.toString());
  expect(consent.status()).toBe(200);
  const html = await consent.text();
  const csrf = html.match(/name="csrf" value="([^"]+)"/)?.[1];
  expect(csrf, html).toBeTruthy();
  const accepted = await request.post(`${issuer}/consent`, {
    maxRedirects: 0,
    headers: { origin: new URL(issuer).origin },
    form: { csrf: csrf!, decision: "allow" },
  });
  expect([302, 303], await accepted.text()).toContain(accepted.status());
  const callback = new URL(accepted.headers().location);
  expect(callback.origin + callback.pathname).toBe(redirectUri);
  expect(callback.searchParams.get("state")).toBe(state);
  const code = callback.searchParams.get("code");
  expect(code).toBeTruthy();
  const form = {
    resource,
    grant_type: "authorization_code",
    client_id: clientId,
    code: code!,
    redirect_uri: redirectUri,
    code_verifier: verifier,
  };
  const exchanged = await request.post(discovery.token_endpoint, {
    form,
    headers: { origin: "http://localhost:13001" },
  });
  expect(exchanged.status(), await exchanged.text()).toBe(200);
  const tokens = await exchanged.json();
  const jwks = await (await request.get(discovery.jwks_uri)).json();
  const verified = await jwtVerify(tokens.id_token, createLocalJWKSet(jwks), {
    issuer,
    audience: clientId,
  });
  expect(verified.payload.nonce).toBe(nonce);
  expect(verified.payload.email).toBe(email);
  const info = await request.get(discovery.userinfo_endpoint, {
    headers: { authorization: `Bearer ${tokens.access_token}` },
  });
  expect(info.status()).toBe(200);
  expect((await info.json()).sub).toBe(verified.payload.sub);
  const replay = await request.post(discovery.token_endpoint, {
    form,
    headers: { origin: "http://localhost:13001" },
  });
  expect(replay.status(), await replay.text()).toBe(401);
  expect((await replay.json()).error).toBe("invalid_grant");
  const admin = await request.post(`${endpoints.iam}/internal/admin-context/resolve`, {
    headers: { authorization: `Bearer ${endpoints.resolverToken}` },
    data: { accessToken: tokens.access_token, requestId: randomUUID() },
  });
  expect(admin.status()).toBe(401);
  expect(await admin.json()).toEqual({ code: "ADMIN_CONTEXT_INVALID" });
});
