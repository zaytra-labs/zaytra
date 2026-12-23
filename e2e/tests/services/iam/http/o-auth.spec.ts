import { createLocalJWKSet, jwtVerify } from "jose";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  ApplicationAuthMethodCapability,
  ApplicationCreateDocument,
  ApplicationRegistrationMode,
  ApplicationUpdateDocument,
} from "../../../../codegen/graphql.js";
import { graphql, graphqlResponse } from "../../../../fixtures/graphql.js";
import { session } from "../../../../fixtures/session.js";
import { expect, httpRequest, zaytraTest } from "../../../../fixtures/testing.js";

zaytraTest(
  {
    sc: ["SC-h97a", "SC-k4w8", "SC-kame"],
    surfaces: [
      "POST /auth/applications/{applicationId}/oauth2/token",
      "POST /auth/applications/{applicationId}/oauth2/revoke",
      "GET /auth/applications/{applicationId}/oauth2/userinfo",
      "POST /auth/applications/{applicationId}/headless/v1/transactions",
      "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/password/sign-up",
      "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/password/sign-in",
      "POST /auth/applications/{applicationId}/headless/v1/logout",
      "applicationHeadlessAccountProfileUpdate",
      "applicationHeadlessAccountPasswordSet",
    ],
    aspect: "happy-path",
    title:
      "Headless sign-up and sign-in across registered origins, PKCE, refresh, revocation and logout",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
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
    ).applicationCreate;
    expect(created.userErrors).toEqual([]);
    const app = created.application!;
    const redirectUri = "http://localhost:13001/callback";
    const secondRedirectUri = "http://127.0.0.1:13002/callback";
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
              redirectUris: [redirectUri, secondRedirectUri],
              registrationMode: ApplicationRegistrationMode.Open,
              emailVerificationRequired: false,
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
          },
        },
        owner.headers,
      )
    ).applicationUpdate;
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
    ).applicationUpdate;
    expect(enabled.userErrors).toEqual([]);
    const clientId = configured.operationResults.find((r) => r.oauthClient)!.oauthClient!.clientId;
    expect(clientId).toBeTruthy();
    const issuer = app.auth.protocolUrls.issuer;
    const resource = `urn:zaytra:application:${new URL(issuer).pathname.split("/").at(-1)}`;
    const clientSecret = configured.operationResults.find((r) => r.oauthClient)!.clientSecret;
    expect(Boolean(clientSecret)).toBe(true);
    const headers = {
      authorization: "Basic " + Buffer.from(clientId + ":" + clientSecret).toString("base64"),
    };
    const userHeaders = {
      ...headers,
      "zaytra-end-user-ip": "203.0.113.10",
      "zaytra-end-user-agent": "Zaytra E2E",
    };
    for (const path of [
      "/login",
      "/signup",
      "/consent",
      "/logout",
      "/error",
      "/verified",
      "/account/connections",
      "/oauth2/authorize",
      "/oauth2/end-session",
      "/.well-known/openid-configuration",
      "/.well-known/oauth-authorization-server",
      "/list-sessions",
    ]) {
      const removed = await request.get(issuer + path, {
        headers: { accept: "text/html" },
        maxRedirects: 0,
      });
      expect(removed.status(), path).toBe(404);
      expect(removed.headers().location).toBeUndefined();
      expect(removed.headers()["content-type"]).toContain("application/json");
    }
    for (const path of [
      "/signup/password",
      "/oauth2/consent",
      "/oauth2/continue",
      "/oauth2/end-session",
      "/revoke-session",
      "/sign-out",
    ]) {
      const removed = await request.post(issuer + path, { form: {}, maxRedirects: 0 });
      expect(removed.status(), path).toBe(404);
    }
    const email = `realm-${randomUUID()}@example.com`;
    const password = "Realm!" + randomUUID();
    // Neither registered callback is a trusted browser origin for this server-side client.
    async function authenticate(
      operation: "sign-in" | "sign-up",
      callback: string,
      scope = "openid profile email offline_access",
    ) {
      const verifier = randomBytes(32).toString("base64url");
      const nonce = randomUUID();
      const state = randomUUID();
      const start = await httpRequest(
        request,
        issuer + "/headless/v1/transactions",
        "/auth/applications/{applicationId}/headless/v1/transactions",
        {
          method: "POST",
          headers: userHeaders,
          data: {
            resource,
            redirect_uri: callback,
            scope,
            state,
            nonce,
            code_challenge: createHash("sha256").update(verifier).digest("base64url"),
            code_challenge_method: "S256",
          },
        },
      );
      expect(start.status()).toBe(201);
      const transaction = (await start.json()).transaction_id;
      const response = await httpRequest(
        request,
        issuer + "/headless/v1/transactions/" + transaction + "/password/" + operation,
        `/auth/applications/{applicationId}/headless/v1/transactions/{transaction}/password/${operation}`,
        {
          method: "POST",
          headers: userHeaders,
          data: { email, password, ...(operation === "sign-up" ? { firstName: "Realm" } : {}) },
        },
      );
      expect(response.status()).toBe(200);
      expect(response.headers()["set-cookie"]).toBeUndefined();
      const completed = await response.json();
      expect(completed).toMatchObject({ status: "completed", state, iss: issuer });
      const code = completed.code;
      expect(Boolean(code)).toBe(true);
      const form = {
        resource,
        grant_type: "authorization_code",
        client_id: clientId,
        code: code!,
        redirect_uri: callback,
        code_verifier: verifier,
      };
      const exchanged = await httpRequest(
        request,
        issuer + "/oauth2/token",
        "/auth/applications/{applicationId}/oauth2/token",
        { method: "POST", form, headers },
      );
      expect(exchanged.status()).toBe(200);
      const tokens = await exchanged.json();
      return { tokens, nonce, form };
    }
    const { tokens, nonce, form } = await authenticate("sign-up", redirectUri);
    const jwks = await (
      await httpRequest(request, issuer + "/jwks", "/auth/applications/{applicationId}/jwks", {
        method: "GET",
      })
    ).json();
    const verified = await jwtVerify(tokens.id_token, createLocalJWKSet(jwks), {
      issuer,
      audience: clientId,
    });
    expect(verified.payload.nonce).toBe(nonce);
    expect(verified.payload.actor_type).toBe("application_user");
    expect(verified.payload.application_id).toBe(new URL(issuer).pathname.split("/").at(-1));
    expect(verified.payload.sub).toBeTruthy();
    const info = await httpRequest(
      request,
      issuer + "/oauth2/userinfo",
      "/auth/applications/{applicationId}/oauth2/userinfo",
      { method: "GET", headers: { authorization: `Bearer ${tokens.access_token}` } },
    );
    expect(info.status()).toBe(200);
    expect(await info.json()).toMatchObject({ sub: verified.payload.sub, email });
    const admin = await request.post(`${endpoints.iam}/internal/admin-context/resolve`, {
      headers: { authorization: `Bearer ${endpoints.resolverToken}` },
      data: { accessToken: tokens.access_token, requestId: randomUUID() },
    });
    expect(admin.status()).toBe(401);
    expect(await admin.json()).toEqual({ code: "TOKEN_INVALID" });
    const adminRequest = (
      await graphqlResponse(
        request,
        endpoints.gateway,
        "{ currentUser { id } }",
        {},
        { authorization: `Bearer ${tokens.access_token}` },
      )
    ).response;
    expect(adminRequest.status()).toBe(401);
    expect((await adminRequest.json()).errors[0].extensions.code).toBe("TOKEN_INVALID");
    const refreshed = await httpRequest(
      request,
      issuer + "/oauth2/token",
      "/auth/applications/{applicationId}/oauth2/token",
      {
        method: "POST",
        headers,
        form: { grant_type: "refresh_token", refresh_token: tokens.refresh_token, resource },
      },
    );
    expect(refreshed.status()).toBe(200);
    const next = await refreshed.json();
    expect(Boolean(next.access_token && next.refresh_token)).toBe(true);
    const active = await httpRequest(
      request,
      issuer + "/oauth2/userinfo",
      "/auth/applications/{applicationId}/oauth2/userinfo",
      { method: "GET", headers: { authorization: "Bearer " + next.access_token } },
    );
    expect(active.status()).toBe(200);
    for (const endpoint of ["introspect", "revoke"]) {
      const unauthenticated = await httpRequest(
        request,
        issuer + "/oauth2/" + endpoint,
        `/auth/applications/{applicationId}/oauth2/${endpoint}`,
        { method: "POST", form: { client_id: clientId, token: next.access_token } },
      );
      expect(unauthenticated.status(), endpoint).toBe(401);
    }
    const unsupported = await httpRequest(
      request,
      issuer + "/oauth2/revoke",
      "/auth/applications/{applicationId}/oauth2/revoke",
      {
        method: "POST",
        form: { client_id: clientId, token_type_hint: "access_token", token: next.access_token },
        headers,
      },
    );
    expect(unsupported.status()).toBe(400);
    expect((await unsupported.json()).error).toBe("unsupported_token_type");
    expect(
      (
        await httpRequest(
          request,
          issuer + "/oauth2/userinfo",
          "/auth/applications/{applicationId}/oauth2/userinfo",
          { method: "GET", headers: { authorization: "Bearer " + next.access_token } },
        )
      ).status(),
    ).toBe(200);
    const revoked = await httpRequest(
      request,
      issuer + "/oauth2/revoke",
      "/auth/applications/{applicationId}/oauth2/revoke",
      {
        method: "POST",
        form: { client_id: clientId, token_type_hint: "refresh_token", token: next.refresh_token },
        headers,
      },
    );
    expect(revoked.status()).toBe(200);
    const closed = await httpRequest(
      request,
      issuer + "/oauth2/userinfo",
      "/auth/applications/{applicationId}/oauth2/userinfo",
      { method: "GET", headers: { authorization: `Bearer ${next.access_token}` } },
    );
    expect(closed.status()).toBe(401);
    const replay = await httpRequest(
      request,
      issuer + "/oauth2/token",
      "/auth/applications/{applicationId}/oauth2/token",
      { method: "POST", form, headers },
    );
    expect(replay.status()).toBe(400);
    expect((await replay.json()).error).toBe("invalid_grant");

    // The web client that Admin creates holds the account scopes (SC-8qp1).
    const login = await authenticate(
      "sign-in",
      secondRedirectUri,
      "openid profile email offline_access account.profile.write account.credentials.write",
    );
    const identity = await jwtVerify(login.tokens.id_token, createLocalJWKSet(jwks), {
      issuer,
      audience: clientId,
    });
    expect(identity.payload.sub).toBe(verified.payload.sub);
    expect(identity.payload.nonce).toBe(login.nonce);
    expect(identity.payload.sid).toBeTruthy();
    const userInfo = () =>
      httpRequest(
        request,
        issuer + "/oauth2/userinfo",
        "/auth/applications/{applicationId}/oauth2/userinfo",
        { method: "GET", headers: { authorization: "Bearer " + login.tokens.access_token } },
      );
    expect((await userInfo()).status()).toBe(200);
    // SC-8qp6: the user renames themselves through the account API.
    const account = (path: string, data: object) =>
      httpRequest(
        request,
        issuer + "/headless/v1/account/" + path,
        "/auth/applications/{applicationId}/headless/v1/account/" + path,
        {
          method: "POST",
          headers: { ...userHeaders, "zaytra-end-user-access-token": login.tokens.access_token },
          data,
        },
      );
    const renamed = await account("profile/update", { firstName: "Anna", lastName: null });
    expect(renamed.status()).toBe(200);
    expect(await renamed.json()).toEqual({ status: "profile_updated" });
    expect(await (await userInfo()).json()).toMatchObject({ given_name: "Anna" });
    expect((await account("profile/update", { firstName: " ", lastName: null })).status()).toBe(
      400,
    );
    // SC-8qp3: an account with a password cannot add another one.
    const set = await account("password/set", { newPassword: "Another!" + password });
    expect(set.status()).toBe(409);
    expect((await set.json()).error).toBe("password_exists");
    const logout = await httpRequest(
      request,
      issuer + "/headless/v1/logout",
      "/auth/applications/{applicationId}/headless/v1/logout",
      { method: "POST", headers: userHeaders, data: { id_token_hint: login.tokens.id_token } },
    );
    expect(logout.status()).toBe(200);
    expect(await logout.json()).toEqual({ status: "logged_out" });
    expect((await userInfo()).status()).toBe(401);
  },
);
