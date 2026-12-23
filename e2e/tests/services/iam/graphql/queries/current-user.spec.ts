import { randomUUID } from "node:crypto";
import { graphql, graphqlResponse } from "../../../../../fixtures/graphql.js";
import { platformOAuth } from "../../../../../fixtures/platform-oauth.js";
import { expect, httpRequest, zaytraTest } from "../../../../../fixtures/testing.js";
import { platformUser } from "../../../../../fixtures/session.js";
import { query } from "../../../../../fixtures/database.js";
import {
  CurrentDocument,
  UserProfileCurrentDocument,
  UserProfileUpdateDocument,
} from "../../../../../codegen/graphql.js";

zaytraTest(
  {
    sc: ["SC-lv43", "SC-lv51"],
    surfaces: ["Query.currentUser", "POST /auth/platform/oauth2/revoke"],
    aspect: "auth-unauthenticated",
    title: "Gateway denies a revoked grant on the first request after commit",
  },
  async ({ request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    const { tokens } = await account.register();
    const current = (value: string, base = endpoints.gateway, selection?: string) =>
      graphqlResponse(
        request,
        base,
        "{ currentUser { id email } }",
        {},
        {
          authorization: `Bearer ${value}`,
          ...(selection ? { "x-project-name": selection } : {}),
        },
      ).then(({ response }) => response);
    const denied = async (value: string, status: number, code: string, selection?: string) => {
      const response = await current(value, endpoints.gateway, selection);
      expect(response.status()).toBe(status);
      expect((await response.json()).errors[0].extensions.code).toBe(code);
      expect(response.headers()["set-cookie"]).toBeUndefined();
    };
    for (const token of [tokens.id_token, tokens.refresh_token, randomUUID()]) {
      await denied(token, 401, "TOKEN_INVALID");
    }
    expect((await current(tokens.access_token, endpoints.iam)).status()).toBe(401);
    await denied(
      tokens.access_token,
      403,
      "ADMIN_CONTEXT_SCOPE_INVALID",
      "unknown-" + randomUUID(),
    );
    for (let count = 0; count < 2; count++) {
      const response = await current(tokens.access_token);
      expect(response.status()).toBe(200);
      expect((await response.json()).data.currentUser.email).toBe(account.email);
    }
    const revoke = (token: string) =>
      httpRequest(request, account.discovery.revocation_endpoint, "/auth/platform/oauth2/revoke", {
        method: "POST",
        headers: account.headers,
        form: { token },
      });
    const rejected = await revoke(tokens.access_token);
    expect(rejected.status()).toBe(400);
    expect((await rejected.json()).error).toBe("unsupported_token_type");
    expect((await current(tokens.access_token)).status()).toBe(200);
    expect((await revoke(tokens.refresh_token)).status()).toBe(200);
    await denied(tokens.access_token, 401, "GRANT_REVOKED");
    const failed = await httpRequest(
      request,
      account.discovery.token_endpoint,
      "/auth/platform/oauth2/token",
      {
        method: "POST",
        headers: account.headers,
        form: {
          grant_type: "refresh_token",
          resource: account.resource,
          refresh_token: tokens.refresh_token,
        },
      },
    );
    expect(failed.status()).toBe(400);
    expect((await failed.json()).error).toBe("invalid_grant");
    expect((await revoke(tokens.refresh_token)).status()).toBe(200);
  },
);

zaytraTest(
  {
    sc: "SC-bzqg",
    aspect: "auth-unauthenticated",
    surface: "Query.currentUser",
    title: "anonymous current query does not reveal the user",
  },
  async ({ request, endpoints }) => {
    const data = await graphql(request, endpoints.gateway, CurrentDocument, {});
    expect(data).toEqual({ currentUser: null });
  },
);

zaytraTest(
  {
    sc: ["SC-qrm8", "SC-0ntl", "SC-r6bh"],
    surfaces: ["Query.currentUser", "Mutation.userUpdate"],
    aspect: "happy-path",
    title: "the profile starts empty, is complete with both names and follows changes at once",
  },
  async ({ request, endpoints }) => {
    const { auth, user } = await platformUser(request, endpoints);
    const read = async () =>
      (await graphql(request, endpoints.gateway, UserProfileCurrentDocument, {}, auth))
        .currentUser!;
    const update = async (profile: { firstName?: string; lastName?: string }) => {
      const { userErrors } = (
        await graphql(request, endpoints.gateway, UserProfileUpdateDocument, { profile }, auth)
      ).userUpdate;
      expect(userErrors).toEqual([]);
    };
    const empty = await read();
    expect(empty).toEqual({
      id: user.id,
      email: user.email,
      emailVerified: expect.any(Boolean),
      firstName: null,
      lastName: null,
      avatar: null,
      locale: null,
      isForbidden: false,
      isDeleted: false,
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
      isProfileComplete: false,
    });
    await update({ firstName: "Ada" });
    expect(await read()).toMatchObject({
      firstName: "Ada",
      lastName: null,
      isProfileComplete: false,
    });
    await update({ lastName: "Lovelace" });
    expect(await read()).toMatchObject({
      id: user.id,
      firstName: "Ada",
      lastName: "Lovelace",
      isProfileComplete: true,
    });
    await query(
      endpoints.databases.business,
      `UPDATE iam.platform_user p SET last_name='  ' FROM iam.auth_user u
       WHERE u.realm_id=p.realm_id AND u.id=p.id AND u.email=$1`,
      [user.email],
    );
    expect(await read()).toMatchObject({ firstName: "Ada", isProfileComplete: false });
  },
);
