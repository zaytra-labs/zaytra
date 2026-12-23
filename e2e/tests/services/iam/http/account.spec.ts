import { query } from "../../../../fixtures/database.js";
import { platformOAuth } from "../../../../fixtures/platform-oauth.js";
import { expect, httpRequest, zaytraTest } from "../../../../fixtures/testing.js";

zaytraTest(
  {
    sc: "SC-zx15",
    surfaces: [
      "platformHeadlessAccountSessions",
      "POST /auth/platform/oauth2/token",
      "POST /auth/platform/headless/v1/logout",
    ],
    aspect: "happy-path",
    title:
      "Platform Headless uses one Admin grant for account, refresh and logout without an organization",
  },
  async ({ request, endpoints }) => {
    const auth = await platformOAuth(request, endpoints.iam);
    const { tokens } = await auth.register();
    const first = await auth.sessions(tokens.access_token);
    expect(first.status()).toBe(200);
    const state = await first.json();
    expect(state.sessions).toHaveLength(1);
    expect(state.sessions[0].isCurrent).toBe(true);
    expect(state.sessions[0].token).toBeUndefined();
    const refresh = await httpRequest(
      request,
      auth.discovery.token_endpoint,
      "/auth/platform/oauth2/token",
      {
        method: "POST",
        headers: auth.headers,
        form: {
          grant_type: "refresh_token",
          refresh_token: tokens.refresh_token,
          resource: auth.resource,
        },
      },
    );
    expect(refresh.status()).toBe(200);
    const rotated = await refresh.json();
    const current = await auth.sessions(rotated.access_token);
    expect((await current.json()).sessions[0].id).toBe(state.sessions[0].id);
    for (let n = 0; n < 2; n++) {
      const logout = await httpRequest(
        request,
        auth.api + "/logout",
        "/auth/platform/headless/v1/logout",
        {
          method: "POST",
          headers: auth.headers,
          data: { refresh_token: rotated.refresh_token ?? tokens.refresh_token },
        },
      );
      expect(logout.status()).toBe(200);
    }
    expect((await auth.sessions(rotated.access_token)).status()).toBe(401);
  },
);

zaytraTest(
  {
    sc: ["SC-lv49", "SC-8qs6"],
    surfaces: [
      "platformHeadlessAccountSessions",
      "POST /auth/platform/headless/v1/account/sessions/revoke",
      "POST /auth/platform/headless/v1/account/sessions/revoke-others",
      "POST /auth/platform/headless/v1/account/sessions/revoke-all",
    ],
    aspect: "auth-forbidden",
    title: "Admin accepts a new device revocation decision after reauthentication",
  },
  async ({ request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    const original = await account.register();
    const stale = original.tokens.access_token;
    const target = (await account.signIn()).tokens.access_token;
    await query(
      endpoints.databases.business,
      "UPDATE iam.auth_session SET created_at=now()-interval '11 minutes' WHERE id=$1",
      [original.payload.sid],
    );

    const listed = await (await account.sessions(stale)).json();
    expect(listed.reauthentication_required).toBe(true);
    expect(listed.sessions).toHaveLength(2);
    const device = listed.sessions.find((row: { isCurrent: boolean }) => !row.isCurrent);
    expect(device.id).toBeTruthy();
    for (const action of ["revoke-all", "revoke-others", "revoke"] as const) {
      const response = await account.revoke(
        stale,
        action,
        action === "revoke" ? device.id : undefined,
      );
      expect(response.status()).toBe(403);
      expect((await response.json()).error).toBe("reauthentication_required");
    }
    expect((await account.sessions(stale)).status()).toBe(200);
    const fresh = (await account.signIn()).tokens.access_token;
    expect((await account.sessions(target)).status()).toBe(200);
    expect(await (await account.revoke(fresh, "revoke", device.id)).json()).toEqual({
      status: "revoked",
      revoked: 1,
    });
    expect((await account.sessions(target)).status()).toBe(401);
    expect((await account.logout(original.tokens.refresh_token)).status()).toBe(200);
    expect((await account.sessions(stale)).status()).toBe(401);
    expect(await (await account.revoke(fresh, "revoke-others")).json()).toEqual({
      status: "revoked",
      revoked: 0,
    });
    const limited = await account.signIn("openid offline_access");
    const denied = await account.revoke(limited.tokens.access_token, "revoke-all");
    expect(denied.status()).toBe(403);
    expect((await denied.json()).error).toBe("insufficient_scope");
    expect((await account.logout(limited.tokens.refresh_token)).status()).toBe(200);
    expect(await (await account.revoke(fresh, "revoke-all")).json()).toEqual({
      status: "revoked",
      revoked: 1,
    });
    expect((await account.sessions(fresh)).status()).toBe(401);
  },
);

zaytraTest(
  {
    sc: "SC-8qp3",
    surfaces: ["platformHeadlessAccountSessions", "platformHeadlessAccountPasswordSet"],
    aspect: "validation",
    title: "a platform user with a password cannot set another one",
  },
  async ({ request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    const { tokens } = await account.register();
    const listed = await (await account.sessions(tokens.access_token)).json();
    expect(listed.canChangePassword).toBe(true);
    expect(listed.canSetPassword).toBe(false);
    const response = await httpRequest(
      request,
      account.api + "/account/password/set",
      "/auth/platform/headless/v1/account/password/set",
      {
        method: "POST",
        headers: { ...account.headers, "zaytra-end-user-access-token": tokens.access_token },
        data: { newPassword: "Another!" + account.password },
      },
    );
    expect(response.status()).toBe(409);
    expect((await response.json()).error).toBe("password_exists");
    expect((await account.sessions(tokens.access_token)).status()).toBe(200);
  },
);

const route = "/auth/platform/headless/v1/account/sessions";
zaytraTest(
  {
    sc: "SC-a5d1",
    aspect: "auth-unauthenticated",
    surface: "platformHeadlessAccountSessions",
    title: "device management requires a platform grant",
  },
  async ({ request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    const response = await httpRequest(request, account.api + "/account/sessions", route, {
      headers: account.headers,
    });
    expect(new URL(response.url()).pathname).toBe(route);
    expect(response.status()).toBe(401);
    expect((await response.json()).sessions).toBeUndefined();
  },
);
