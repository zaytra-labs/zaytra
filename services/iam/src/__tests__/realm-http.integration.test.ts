import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import { OAuthClientSecretCodec } from "../services/OAuthClientSecretCodec.js";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { decodeJwt } from "jose";
import { sessionCookie } from "../auth/providerSession.js";
import { iamTransactions } from "../infrastructure/db/database.js";
import { provePassword } from "../repositories/AuthAccountRepository.js";
import { bootstrapOperator } from "../repositories/user/operatorAccess.js";
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { APPLICATION_AUTH_FORBIDDEN_ROUTES } from "../auth/applicationAuthRouteManifest.js";
import { ADMIN_SCOPES } from "../auth/applicationOAuthPolicy.js";
import { realmDatabase, type RealmDatabase } from "./support/realmDatabase.js";
import {
  oauth,
  origin,
  random,
  realmHttp,
  type AuthServer,
  type Client,
  type Tokens,
} from "./support/realmHttp.js";

const url = process.env.IAM_REALM_TEST_DATABASE_URL;
const integration = url ? describe : describe.skip;
jest.setTimeout(30000);

integration("Public realm routes and account authority", () => {
  let fixture: RealmDatabase;
  let server: AuthServer;
  let clients: Record<"application" | "platform", Client>;
  const password = random();
  const email = "same@example.test";
  const grants = new Map<string, Tokens>();
  beforeAll(async () => {
    fixture = await realmDatabase(url!);
    server = await realmHttp(fixture);
    clients = { platform: server.platform, application: await server.provision() };
  });
  afterAll(async () => {
    await server?.close();
    await fixture?.close();
  });

  it("SC-f2zt SC-f2zu SC-f2zx binds enrollment to one session and consumes each backup code once", async () => {
    const api = oauth(server.app, clients.platform);
    const address = "authenticator@example.test";
    const current = await api.signIn(address, password, true);
    const otherDevice = oauth(server.app, clients.platform);
    const other = await otherDevice.signIn(address, password);
    const manage = (tokens: Tokens, operation: string, fields: object) =>
      api.headless("/account/two-factor/" + operation, fields, tokens.access_token);
    const setup = await manage(current, "enable", { password });
    expect(setup.statusCode).toBe(200);
    const { totpURI, backupCodes } = setup.json();
    const key = new URL(totpURI).searchParams.get("secret")!;
    const otp = createOTP(new TextDecoder().decode(base32.decode(key)));
    const pending = await otherDevice.signIn(address, password);
    const proof = { code: await otp.totp() };
    expect((await manage(other, "confirm", proof)).statusCode).toBe(400);
    expect((await manage(current, "confirm", proof)).json()).toEqual({ status: "factor_enabled" });
    for (const tokens of [current, other, pending]) {
      expect(
        (await api.headless("/account/sessions", undefined, tokens.access_token)).statusCode,
      ).toBe(401);
    }

    async function challenge() {
      const attempt = await api.start();
      const response = await api.step(attempt.id, "password/sign-in", { email: address, password });
      expect(response.headers["set-cookie"]).toBeUndefined();
      expect(response.json()).toEqual({
        status: "two_factor_required",
        transaction_id: expect.any(String),
      });
      return { id: response.json().transaction_id, verifier: attempt.verifier };
    }
    const verify = "two-factor/verify";
    const switched = await challenge();
    const wrong = await api.step(switched.id, "password/sign-in", {
      email: "different@example.test",
      password,
    });
    expect(wrong.json().error).toBe("invalid_grant");
    expect(
      (
        await api.step(wrong.json().transaction_id, verify, {
          method: "totp",
          code: await otp.totp(),
        })
      ).json().error,
    ).toBe("transaction_expired");
    const expired = await challenge();
    await fixture.pool.query("DELETE FROM iam.auth_verification WHERE user_id=$1", [
      decodeJwt(current.access_token).sub,
    ]);
    expect(
      (await api.step(expired.id, verify, { method: "totp", code: await otp.totp() })).json().error,
    ).toBe("transaction_expired");
    const first = await challenge();
    const malformed = await api.step(first.id, verify, { method: "totp", code: "short" });
    expect(malformed.statusCode).toBe(400);
    const result = await api.step(first.id, verify, { method: "totp", code: await otp.totp() });
    expect(result.json().status).toBe("completed");
    const device = await api.tokens(result.json().code, first.verifier);
    const backup = { method: "backup", code: backupCodes[0] };
    expect((await api.step(first.id, verify, backup)).statusCode).toBe(400);
    const recovery = await challenge();
    const recovered = await api.step(recovery.id, verify, backup);
    expect(recovered.json().status).toBe("completed");
    const grant = await api.tokens(recovered.json().code, recovery.verifier);
    expect((await api.step((await challenge()).id, verify, backup)).json().error).toBe(
      "invalid_grant",
    );
    expect((await manage(grant, "disable", { password })).json()).toEqual({
      status: "factor_disabled",
    });
    for (const tokens of [grant, device]) {
      expect(
        (await api.headless("/account/sessions", undefined, tokens.access_token)).statusCode,
      ).toBe(401);
    }
    await otherDevice.signIn(address, password);
  });

  it("SC-f2zx ends verification when the challenge expires or runs out of attempts", async () => {
    const api = oauth(server.app, clients.platform);
    const address = "challenge-limits@example.test";
    const current = await api.signIn(address, password, true);
    const manage = (operation: string, fields: object) =>
      api.headless("/account/two-factor/" + operation, fields, current.access_token);
    const setup = await manage("enable", { password });
    const key = new URL(setup.json().totpURI).searchParams.get("secret")!;
    const otp = createOTP(new TextDecoder().decode(base32.decode(key)));
    expect((await manage("confirm", { code: await otp.totp() })).statusCode).toBe(200);
    const challenge = async () => {
      const response = await api.step((await api.start()).id, "password/sign-in", {
        email: address,
        password,
      });
      expect(response.json().status).toBe("two_factor_required");
      return response.json().transaction_id as string;
    };
    const verify = async (id: string, code: string) =>
      (await api.step(id, "two-factor/verify", { method: "totp", code })).json();

    const expired = await challenge();
    const aged = await fixture.pool.query(
      "UPDATE iam.auth_verification SET expires_at=now()-interval '1 second' WHERE user_id=$1",
      [decodeJwt(current.access_token).sub],
    );
    expect(aged.rowCount).toBeGreaterThan(0);
    expect((await verify(expired, await otp.totp())).error).toBe("transaction_expired");

    const valid = await otp.totp();
    const wrong = valid.startsWith("9") ? "0" + valid.slice(1) : "9" + valid.slice(1);
    let id = await challenge();
    const outcomes: string[] = [];
    while (outcomes.length < 5 && outcomes.at(-1) !== "transaction_expired") {
      const rejected = await verify(id, wrong);
      outcomes.push(rejected.error);
      id = rejected.transaction_id ?? id;
    }
    expect(outcomes).toEqual([
      ...Array.from({ length: 4 }, () => "invalid_grant"),
      "transaction_expired",
    ]);
    expect((await verify(id, await otp.totp())).error).toBe("transaction_expired");
  });

  it("SC-f2vd requires a fresh platform session for each factor change", async () => {
    const api = oauth(server.app, clients.platform);
    const current = await api.signIn("stale-factor@example.test", password, true);
    await fixture.pool.query(
      "UPDATE iam.auth_session SET created_at=now()-interval '11 minutes' WHERE id=$1",
      [decodeJwt(current.access_token).sid],
    );
    const app = oauth(server.app, clients.application);
    for (const action of ["enable", "confirm", "disable"]) {
      const path = "/account/two-factor/" + action;
      const fields = action === "confirm" ? { code: "123456" } : { password };
      expect((await api.headless(path, fields, current.access_token)).json().error).toBe(
        "reauthentication_required",
      );
      expect((await app.headless(path, fields, current.access_token)).statusCode).toBe(404);
    }
    // The factor storage fails, while the account and its session stay available.
    const fresh = await api.signIn("stale-factor@example.test", password);
    await fixture.pool.query(`
      CREATE FUNCTION iam.test_factor_outage() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN RAISE EXCEPTION 'factor storage outage'; END $$;
      CREATE TRIGGER test_factor_outage BEFORE INSERT ON iam.auth_two_factor
        FOR EACH ROW EXECUTE FUNCTION iam.test_factor_outage();
    `);
    try {
      const failed = await api.headless(
        "/account/two-factor/enable",
        { password },
        fresh.access_token,
      );
      expect(failed.statusCode).toBe(503);
      expect(failed.json().error).toBe("temporarily_unavailable");
    } finally {
      await fixture.pool.query("DROP FUNCTION iam.test_factor_outage() CASCADE");
    }
    expect(
      (
        await app.step((await app.start()).id, "two-factor/verify", {
          method: "totp",
          code: "123456",
        })
      ).statusCode,
    ).toBe(404);
  });

  for (const kind of ["platform", "application"] as const) {
    it(
      kind +
        " publishes the registered issuer, public keys and methods without exposing native endpoints",
      async () => {
        const client = clients[kind];
        const api = oauth(server.app, client);
        for (const path of [
          client.base + "/.well-known/openid-configuration",
          client.base + "/.well-known/oauth-authorization-server",
          "/.well-known/oauth-authorization-server" + client.base,
        ]) {
          const metadata = await server.app.send({
            method: "GET",
            url: path,
            headers: { host: "private-host.invalid" },
          });
          if (kind === "application") {
            expect(metadata.statusCode).toBe(404);
            continue;
          }
          expect(metadata.statusCode).toBe(200);
          expect(metadata.json()).toMatchObject({
            issuer: api.issuer,
            token_endpoint: api.issuer + "/oauth2/token",
            revocation_endpoint: api.issuer + "/oauth2/revoke",
            zaytra_revocation_token_types_supported: ["refresh_token"],
            jwks_uri: api.issuer + "/jwks",
            code_challenge_methods_supported: ["S256"],
            scopes_supported: ADMIN_SCOPES,
          });
          expect(metadata.json().authorization_endpoint).toBeUndefined();
          expect(metadata.json().end_session_endpoint).toBeUndefined();
          expect(metadata.json().zaytra_headless_transaction_endpoint).toBe(
            api.issuer + "/headless/v1/transactions",
          );
          expect(metadata.json().registration_endpoint).toBeUndefined();
          if (kind === "platform") {
            for (const endpoint of ["token", "introspection", "revocation"]) {
              expect(metadata.json()[endpoint + "_endpoint_auth_methods_supported"]).toEqual([
                "client_secret_basic",
              ]);
            }
          }
        }
        const keys = await server.app.send({ method: "GET", url: client.base + "/jwks" });
        expect(keys.statusCode).toBe(200);
        expect(keys.json().keys.length).toBeGreaterThan(0);
        for (const key of keys.json().keys) {
          expect(key.d).toBeUndefined();
          expect(key.k).toBeUndefined();
          expect(key.kty).toBe("OKP");
        }
        const config = await api.headless("/configuration");
        expect(config.statusCode).toBe(200);
        expect(config.json()).toMatchObject({
          requireFirstName: kind === "application",
          methods: {
            password: { signIn: true, signUp: true, reset: false },
            emailOtp: { signIn: false },
            phoneOtp: { signIn: false },
          },
        });
        const browserCall = await api.headless("/configuration", undefined, undefined, { origin });
        expect(browserCall.statusCode).toBe(403);
        expect(browserCall.headers["access-control-allow-origin"]).toBeUndefined();
        expect(
          (
            await api.headless("/configuration", undefined, undefined, {
              authorization:
                clients[kind === "platform" ? "application" : "platform"].authorization,
            })
          ).statusCode,
        ).toBe(401);
        const tx = await api.start();
        for (const disabled of ["phone-otp/send", "email-otp/send", "password/forgot"]) {
          expect((await api.step(tx.id, disabled, { email })).statusCode).toBe(404);
        }
      },
    );

    it(
      kind + " runs headless PKCE, rotates steps once and projects only public session fields",
      async () => {
        const client = clients[kind];
        const api = oauth(server.app, client);
        const registration = await api.signIn(email, password, true);
        grants.set(kind, registration);
        const second = await api.signIn(email, password);
        const primary = decodeJwt(registration.access_token);
        expect(decodeJwt(second.access_token).sub).toBe(primary.sub);
        expect(decodeJwt(second.access_token).sid).not.toBe(primary.sid);
        expect(primary.actor_type).toBe(kind + "_user");
        const list = await api.headless("/account/sessions", undefined, registration.access_token);
        expect(list.statusCode).toBe(200);
        expect(list.json().sessions).toHaveLength(2);
        const [other, me] = list.json().sessions;
        expect(me.isCurrent).toBe(true);
        expect(other.isCurrent).toBe(false);
        expect(Object.keys(me).toSorted()).toEqual([
          "createdAt",
          "expiresAt",
          "id",
          "ipAddress",
          "isCurrent",
          "updatedAt",
          "userAgent",
        ]);
        expect(me.id).toBe(encodeGlobalIdByType(String(primary.sid), GlobalIdEntity.Session));
        const secrets = await fixture.pool.query(
          "SELECT token FROM iam.auth_session WHERE user_id=$1",
          [primary.sub],
        );
        for (const row of secrets.rows) {
          expect(list.body.includes(row.token)).toBe(false);
        }
        for (const { method, path } of APPLICATION_AUTH_FORBIDDEN_ROUTES) {
          expect((await server.app.send({ method, url: client.base + path })).statusCode).toBe(404);
        }
        for (const [method, paths] of [
          [
            "GET",
            [
              "/account",
              "/login",
              "/oauth2/authorize",
              "/consent",
              "/signup",
              "/oauth2/end-session",
              "/logout",
              "/password/reset",
              "/email-otp",
              "/phone-otp",
              "/verify-email",
              "/account/sessions",
            ],
          ],
          [
            "POST",
            [
              "/login/password",
              "/signup/password",
              "/consent",
              "/oauth2/consent",
              "/oauth2/continue",
              "/account/logout",
              "/account/sessions/revoke-others",
            ],
          ],
        ] as const) {
          for (const path of paths) {
            const response = await server.app.send({
              method,
              url: client.base + path,
              headers: { accept: "text/html" },
            });
            expect(response.statusCode).toBe(404);
            expect(response.headers["content-type"]).not.toContain("text/html");
            expect(response.headers["set-cookie"]).toBeUndefined();
          }
        }
      },
    );

    it(`SC-8qs4 SC-k4hn ${kind} rejects login-only authority and cross-realm replay, and never refreshes authentication time`, async () => {
      const client = clients[kind];
      const api = oauth(server.app, client);
      const address = "authority@example.test";
      const ordinary = await api.signIn(address, password, true, "openid profile");
      for (const [path, body] of [
        ["sessions", undefined],
        ["connections", undefined],
        [
          "connections/link",
          { provider: "google", return_uri: new URL("/account", client.redirect).href },
        ],
        ["connections/unlink", { provider: "google" }],
        ["sessions/revoke-all", {}],
        ["password/change", { currentPassword: password, newPassword: random() }],
        [
          "email/change",
          {
            currentPassword: password,
            newEmail: "cannot-change@example.test",
            confirm_uri: new URL("/confirm", client.redirect).href,
          },
        ],
        ["email/confirm", { ticket: random() }],
        ["email/cancel", {}],
        ["password/set", { newPassword: random() }],
        ["profile/update", { firstName: "Ann", lastName: null }],
      ] as const) {
        const denied = await api.headless("/account/" + path, body, ordinary.access_token);
        if (kind === "platform" && (path.startsWith("connections") || path === "profile/update")) {
          expect(denied.statusCode).toBe(404);
          continue;
        }
        expect(denied.statusCode).toBe(403);
        expect(denied.json().error).toBe("insufficient_scope");
        expect(denied.headers["www-authenticate"]).toContain("insufficient_scope");
      }
      const { id, verifier } = await api.start();
      const different = oauth(
        server.app,
        clients[kind === "platform" ? "application" : "platform"],
      );
      const body = { email: address, password };
      expect((await different.step(id, "password/sign-in", body)).statusCode).toBe(400);
      const responses = await Promise.all([
        api.step(id, "password/sign-in", body),
        api.step(id, "password/sign-in", body),
      ]);
      expect(responses.map((r) => r.statusCode).toSorted()).toEqual([200, 400]);
      const grant = await api.tokens(
        responses.find((r) => r.statusCode === 200)!.json().code,
        verifier,
      );
      expect(
        (await different.headless("/account/sessions", undefined, grant.access_token)).statusCode,
      ).toBe(401);
      const { sid } = decodeJwt(grant.access_token);
      await fixture.pool.query(
        "UPDATE iam.auth_session SET created_at=now()-interval '11 minutes' WHERE id=$1",
        [sid],
      );
      const rotated = await api.refresh(grant.refresh_token);
      expect(rotated.statusCode).toBe(200);
      const current = rotated.json<Tokens>();
      const stale = await api.headless("/account/sessions/revoke-others", {}, current.access_token);
      expect(stale.statusCode).toBe(403);
      expect(stale.json().error).toBe("reauthentication_required");
      expect(
        (await api.headless("/account/sessions", undefined, current.access_token)).json()
          .reauthentication_required,
      ).toBe(true);
      for (const proof of [
        { id_token_hint: ordinary.id_token },
        { refresh_token: current.refresh_token },
      ]) {
        for (let i = 0; i < 2; i++) {
          const closed = await api.headless("/logout", proof);
          expect(closed.statusCode).toBe(200);
          expect(closed.json()).toEqual({ status: "logged_out" });
          if ("refresh_token" in proof) {
            expect((await api.refresh(proof.refresh_token!)).json().error).toBe("invalid_grant");
          }
        }
      }
      expect(
        (await api.headless("/account/sessions", undefined, current.access_token)).statusCode,
      ).toBe(401);
      expect(
        (await api.headless("/account/sessions", undefined, ordinary.access_token)).statusCode,
      ).toBe(401);
    });

    it(kind + " lets a passwordless account set a password once", async () => {
      const api = oauth(server.app, clients[kind]);
      const address = "set-password@example.test";
      const current = await api.signIn(address, password, true);
      const other = await api.signIn(address, password);
      const { sub, sid } = decodeJwt(current.access_token);
      // Model an identity created by a social provider or an email code.
      await fixture.pool.query(
        "DELETE FROM iam.auth_account WHERE user_id=$1 AND provider_id='credential'",
        [sub],
      );
      const listed = await api.headless("/account/sessions", undefined, current.access_token);
      expect(listed.json()).toMatchObject({ canChangePassword: false, canSetPassword: true });
      const before = await fixture.pool.query(
        "SELECT credentials_version FROM iam.auth_user WHERE id=$1",
        [sub],
      );
      const next = random();
      const set = await api.headless(
        "/account/password/set",
        { newPassword: next },
        current.access_token,
      );
      expect(set.json()).toEqual({ status: "password_set" });
      const after = await fixture.pool.query(
        "SELECT credentials_version FROM iam.auth_user WHERE id=$1",
        [sub],
      );
      expect(after.rows[0].credentials_version).toBe(before.rows[0].credentials_version + 1);
      // Adding a credential keeps the other devices signed in.
      expect((await api.refresh(other.refresh_token)).statusCode).toBe(200);
      expect(
        (await api.headless("/account/sessions", undefined, current.access_token)).json(),
      ).toMatchObject({ canChangePassword: true, canSetPassword: false });
      const again = await api.headless(
        "/account/password/set",
        { newPassword: random() },
        current.access_token,
      );
      expect(again.statusCode).toBe(409);
      expect(again.json().error).toBe("password_exists");
      const reopened = await api.signIn(address, next);
      expect(reopened.access_token).toBeTruthy();
      await fixture.pool.query(
        "DELETE FROM iam.auth_account WHERE user_id=$1 AND provider_id='credential'",
        [sub],
      );
      await fixture.pool.query(
        "UPDATE iam.auth_session SET created_at=now()-interval '11 minutes' WHERE id=$1",
        [sid],
      );
      const stale = await api.headless(
        "/account/password/set",
        { newPassword: random() },
        current.access_token,
      );
      expect(stale.statusCode).toBe(403);
      expect(stale.json().error).toBe("reauthentication_required");
      const credentials = await fixture.pool.query(
        "SELECT count(*)::int AS count FROM iam.auth_account WHERE user_id=$1 AND provider_id='credential'",
        [sub],
      );
      expect(credentials.rows[0].count).toBe(0);
    });

    it(`SC-8qp6 ${kind} edits the profile name only in application realms`, async () => {
      const client = clients[kind];
      const api = oauth(server.app, client);
      const current = await api.signIn("profile@example.test", password, true);
      const update = (body: object, token = current.access_token) =>
        api.headless("/account/profile/update", body, token);
      if (kind === "platform") {
        expect((await update({ firstName: "Anna", lastName: null })).statusCode).toBe(404);
        return;
      }
      expect((await update({ firstName: "  ", lastName: null })).json().error).toBe(
        "invalid_request",
      );
      expect((await update({ firstName: "Anna", lastName: "Lee", extra: true })).statusCode).toBe(
        400,
      );
      expect((await update({ firstName: "Ann", lastName: "Lee" })).statusCode).toBe(200);
      const published = jest.spyOn(server.kernel.applicationUserLifecycle, "projectionChanged");
      try {
        expect((await update({ firstName: " Anna ", lastName: null })).json()).toEqual({
          status: "profile_updated",
        });
        expect(published.mock.calls).toEqual([
          [
            expect.objectContaining({
              applicationId: client.base.split("/").at(-1),
              applicationUserId: decodeJwt(current.access_token).sub,
              changedFields: ["firstName", "lastName"],
            }),
          ],
        ]);
      } finally {
        published.mockRestore();
      }
      const userinfo = await server.app.send({
        method: "GET",
        url: client.base + "/oauth2/userinfo",
        headers: { authorization: "Bearer " + current.access_token },
      });
      expect(userinfo.statusCode).toBe(200);
      expect(userinfo.json()).toMatchObject({ name: "Anna", given_name: "Anna" });
      expect(userinfo.json()).not.toHaveProperty("family_name");
      const { sub } = decodeJwt(current.access_token);
      const stored = await fixture.pool.query(
        "SELECT first_name,last_name FROM iam.application_user WHERE id=$1",
        [sub],
      );
      expect(stored.rows[0]).toEqual({ first_name: "Anna", last_name: null });
      const limited = await api.signIn("profile@example.test", password, false, "openid profile");
      const denied = await update({ firstName: "Eve", lastName: null }, limited.access_token);
      expect(denied.statusCode).toBe(403);
      expect(denied.json().error).toBe("insufficient_scope");
    });

    it(
      kind + " changes credentials under a live session and revokes other grants atomically",
      async () => {
        const api = oauth(server.app, clients[kind]);
        const address = "credentials@example.test";
        const current = await api.signIn(address, password, true);
        const other = await api.signIn(address, password);
        const next = random();
        const call = (op: string, params: object) =>
          api.headless("/account/" + op, params, current.access_token);
        expect(
          (await call("password/change", { currentPassword: random(), newPassword: next }))
            .statusCode,
        ).toBe(403);
        expect(
          (await api.headless("/account/sessions", undefined, other.access_token)).statusCode,
        ).toBe(200);
        expect(
          (await call("password/change", { currentPassword: password, newPassword: next })).json(),
        ).toEqual({ status: "password_changed" });
        expect((await api.refresh(other.refresh_token)).statusCode).toBe(400);
        const reopened = await api.signIn(address, next);
        expect(
          (
            await call("email/change", { currentPassword: next, newEmail: "  NEW@EXAMPLE.TEST " })
          ).json(),
        ).toEqual({ status: "email_changed" });
        expect((await api.refresh(reopened.refresh_token)).statusCode).toBe(400);
        const { sub } = decodeJwt(current.access_token);
        const owner = await fixture.pool.query(
          "SELECT email,email_verified,pending_email,credentials_version FROM iam.auth_user WHERE id=$1",
          [sub],
        );
        expect(owner.rows[0]).toMatchObject({
          email: "new@example.test",
          email_verified: false,
          pending_email: null,
          credentials_version: 3,
        });
        expect((await api.refresh(current.refresh_token)).statusCode).toBe(200);
        expect((await call("sessions/revoke-all", {})).json()).toEqual({
          status: "revoked",
          revoked: 1,
        });
        expect(
          (await api.headless("/account/sessions", undefined, current.access_token)).statusCode,
        ).toBe(401);
      },
    );
  }

  /** The signed provider cookie of a live session, as a browser of the library would hold it. */
  async function signedCookie(client: Client, tokens: Tokens) {
    const runtime = await server.kernel.authRealms.resolve(
      client === clients.platform
        ? { kind: "platform" }
        : { kind: "application", applicationId: client.base.split("/").at(-1)! },
    );
    const session = await server.contexts.findSession(
      runtime.realm,
      String(decodeJwt(tokens.access_token).sid),
    );
    const cookie = await sessionCookie(runtime, session!);
    const live = await runtime.auth.api.getSession({ headers: new Headers({ cookie }) });
    expect(live?.session.id).toBe(session!.id);
    return cookie;
  }

  for (const kind of ["platform", "application"] as const) {
    it(`SC-8qs2 ${kind} ignores a valid session cookie on library routes and account changes`, async () => {
      const client = clients[kind];
      const api = oauth(server.app, client);
      const current = await api.signIn("library-cookie@example.test", password, true);
      const cookie = await signedCookie(client, current);
      for (const [method, path] of [
        ["GET", "/get-session"],
        ["GET", "/list-sessions"],
        ["POST", "/revoke-session"],
        ["POST", "/sign-out"],
      ] as const) {
        const response = await server.app.send({
          method,
          url: client.base + path,
          headers: { cookie },
          ...(method === "POST" ? { payload: {} } : {}),
        });
        expect({ path, status: response.statusCode }).toEqual({ path, status: 404 });
      }
      for (const [path, body] of [
        ["sessions/revoke-all", {}],
        ["password/change", { currentPassword: password, newPassword: random() }],
        ["email/change", { currentPassword: password, newEmail: "cookie-only@example.test" }],
      ] as const) {
        const url = client.base + "/headless/v1/account/" + path;
        const bare = await server.app.send({
          method: "POST",
          url,
          headers: { cookie },
          payload: body,
        });
        expect(bare.statusCode).toBe(401);
        const trusted = await api.headless("/account/" + path, body, undefined, { cookie });
        expect(trusted.statusCode).toBe(401);
      }
      const { sessions } = (
        await api.headless("/account/sessions", undefined, current.access_token)
      ).json();
      expect(sessions).toHaveLength(1);
      expect((await api.signIn("library-cookie@example.test", password)).access_token).toBeTruthy();
    });

    it(`SC-8qsc ${kind} serves no sign-in page to a registered origin with a session cookie`, async () => {
      const client = clients[kind];
      const api = oauth(server.app, client);
      const cookie = await signedCookie(
        client,
        await api.signIn("page-cookie@example.test", password, true),
      );
      const origin = new URL(client.redirect).origin;
      for (const path of [
        "/login",
        "/signup",
        "/consent",
        "/account",
        "/oauth2/authorize",
        "/oauth2/end-session",
      ]) {
        for (const method of ["GET", "OPTIONS"] as const) {
          const response = await server.app.send({
            method,
            url: client.base + path,
            headers: {
              origin,
              cookie,
              ...(method === "OPTIONS" ? { "access-control-request-method": "GET" } : {}),
            },
          });
          expect({ path, method, status: response.statusCode }).toEqual({
            path,
            method,
            status: 404,
          });
          expect(response.headers["access-control-allow-origin"]).toBeUndefined();
          expect(response.headers["access-control-allow-credentials"]).toBeUndefined();
        }
      }
      const keys = await server.app.send({
        method: "GET",
        url: client.base + "/jwks",
        headers: { origin, cookie },
      });
      expect(keys.statusCode).toBe(200);
      expect(keys.headers["access-control-allow-origin"]).toBe(origin);
      expect(keys.headers["access-control-allow-credentials"]).toBeUndefined();
    });

    it(`SC-k4hs ${kind} ends a transaction 30 minutes after its start despite recent steps`, async () => {
      const api = oauth(server.app, clients[kind]);
      const address = "absolute-lifetime@example.test";
      await api.signIn(address, password, true);
      const { id } = await api.start();
      const attempt = async (transaction: string, secret: string) =>
        (
          await api.step(transaction, "password/sign-in", { email: address, password: secret })
        ).json();
      const first = await attempt(id, random());
      expect(first.error).toBe("invalid_grant");
      const age = async (transaction: string, minutes: number) => {
        const { rowCount } = await fixture.pool.query(
          "UPDATE iam.auth_authorization_context SET started_at=now()-make_interval(mins=>$2) WHERE id=$1",
          [createHash("sha256").update(transaction).digest("base64url"), minutes],
        );
        expect(rowCount).toBe(1);
      };
      await age(first.transaction_id, 29);
      const second = await attempt(first.transaction_id, random());
      expect(second.error).toBe("invalid_grant");
      await age(second.transaction_id, 30);
      expect((await attempt(second.transaction_id, password)).error).toBe("transaction_expired");
    });
  }

  it("SC-k4w7 keeps a token active when a caller sends only its client id", async () => {
    const client = await server.provision();
    const api = oauth(server.app, client);
    const grant = await api.signIn("public-client@example.test", password, true);
    const forms = [
      { client_id: client.clientId, token: grant.access_token },
      { client_id: client.clientId, token: grant.refresh_token },
    ];
    for (const path of ["introspect", "revoke"]) {
      for (const form of forms) {
        const denied = await server.app.send({
          method: "POST",
          url: client.base + "/oauth2/" + path,
          headers: { "content-type": "application/x-www-form-urlencoded" },
          payload: new URLSearchParams(form).toString(),
        });
        expect(denied.statusCode).toBe(401);
        expect(denied.json().error).toBe("invalid_client");
      }
    }
    expect((await api.protocol("introspect", { token: grant.access_token })).json().active).toBe(
      true,
    );
    expect((await api.refresh(grant.refresh_token)).statusCode).toBe(200);
  });

  it("SC-8qs1 hides unknown Application discovery and Platform connections", async () => {
    const base = "/auth/applications/01949cd0-0792-7b00-b992-71ae4a424786";
    for (const url of [
      base + "/.well-known/openid-configuration",
      base + "/.well-known/oauth-authorization-server",
      "/.well-known/oauth-authorization-server" + base,
      "/auth/platform/account/connections",
      "/auth/platform/headless/v1/account/connections/return",
      "/auth/platform/headless/v1/account/connections/launch",
    ]) {
      expect((await server.app.send({ method: "GET", url })).statusCode).toBe(404);
    }
  });

  it("limits CORS to cookie-free browser protocol calls for both realms", async () => {
    for (const client of Object.values(clients)) {
      const origin = new URL(client.redirect).origin;
      for (const [path, method, allowed] of [
        ["/account", "GET", false],
        ["/account/logout", "POST", false],
        ["/consent", "POST", false],
        ["/oauth2/authorize", "GET", false],
        ["/oauth2/introspect", "POST", false],
        ["/oauth2/revoke", "POST", false],
        ["/headless/v1/configuration", "GET", false],
        ["/jwks", "GET", true],
        ["/.well-known/openid-configuration", "GET", client === clients.platform],
        ["/oauth2/token", "POST", true],
        ["/oauth2/userinfo", "GET", true],
      ] as const) {
        const response = await server.app.send({
          method: "OPTIONS",
          url: client.base + path,
          headers: { origin, "access-control-request-method": method },
        });
        expect(response.statusCode).toBe(allowed ? 204 : 404);
        expect(response.headers["access-control-allow-origin"]).toBe(allowed ? origin : undefined);
        expect(response.headers["access-control-allow-credentials"]).toBeUndefined();
      }
      const keys = await server.app.send({
        method: "GET",
        url: client.base + "/%6awks",
        headers: { origin },
      });
      expect(keys.statusCode).toBe(200);
      expect(keys.json().keys.length).toBeGreaterThan(0);
      expect(keys.headers["access-control-allow-origin"]).toBe(origin);
      expect(keys.headers["access-control-allow-credentials"]).toBeUndefined();
    }
  });

  it("SC-8qse counts failed protocol authentication before any disclosure about the client", async () => {
    const client = await server.provision();
    const limiter = jest.spyOn(
      server.kernel.applicationAuthRateLimiter,
      "assertClientAuthenticationFailure",
    );
    try {
      for (const target of [server.platform, client]) {
        for (const path of ["token", "introspect", "revoke"]) {
          const denied = await server.app.send({
            method: "POST",
            url: target.base + "/oauth2/" + path,
            headers: { "content-type": "application/x-www-form-urlencoded" },
            payload: "token=unknown",
          });
          expect(denied.statusCode).toBe(401);
          expect(denied.json().error).toBe("invalid_client");
          expect(denied.headers["www-authenticate"]).toContain("Basic");
        }
      }
      const api = oauth(server.app, client);
      const unauthorized = () =>
        api.protocol(
          "introspect",
          { token: "unknown" },
          {
            authorization:
              "Basic " + Buffer.from(client.clientId + ":" + random()).toString("base64"),
          },
        );
      const wrong = await unauthorized();
      await fixture.pool.query("UPDATE iam.oauth_client SET disabled=true WHERE client_id=$1", [
        client.clientId,
      ]);
      const absent = await server.app.send({
        method: "POST",
        url: client.base + "/oauth2/introspect",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        payload: "token=unknown",
      });
      for (const reply of [
        wrong,
        await unauthorized(),
        await api.protocol("introspect", { token: "unknown" }),
        absent,
      ]) {
        expect(reply.statusCode).toBe(401);
        expect(reply.json().error).toBe("invalid_client");
        expect({ ...reply.json(), request_id: null }).toEqual({
          ...wrong.json<object>(),
          request_id: null,
        });
        expect(reply.headers["www-authenticate"]).toBe(wrong.headers["www-authenticate"]);
      }
      expect(limiter).toHaveBeenCalledTimes(10);
    } finally {
      limiter.mockRestore();
    }
  });

  it("SC-lv42 applies the platform token limit to the authenticated end user and supplies a retry interval", async () => {
    const client = oauth(server.app, server.platform);
    const wrong = random();
    for (let count = 0; count < 10; count++) {
      expect((await client.refresh(wrong)).json().error).toBe("invalid_grant");
    }
    const limited = await client.refresh(wrong);
    expect(limited.statusCode).toBe(429);
    expect(limited.json().error).toBe("slow_down");
    expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0);
    const next = oauth(server.app, server.platform);
    expect((await next.refresh(wrong)).json().error).toBe("invalid_grant");
  });

  it("SC-8qse uses independent client and peer limits for introspection and revocation", async () => {
    const api = oauth(server.app, await server.provision());
    for (const path of ["introspect", "revoke"]) {
      for (let count = 0; count < 10; count++) {
        const result = await api.protocol(path, { token: "unknown" });
        expect({ path, status: result.statusCode, error: result.json().error }).toEqual({
          path,
          status: 200,
          error: undefined,
        });
      }
      const denied = await api.protocol(path, { token: "unknown" });
      expect(denied.statusCode).toBe(429);
      expect(Number(denied.headers["retry-after"])).toBeGreaterThan(0);
    }
  });

  it("decodes one Basic identity across the policy, provider and revocation steps", async () => {
    const client = await server.provision();
    const api = oauth(server.app, client);
    const grant = await api.signIn("protocol@example.test", password, true);
    const decoded = Buffer.from(client.authorization.slice(6), "base64").toString("utf8");
    const authorization =
      "basic " +
      Buffer.from("%" + decoded.charCodeAt(0).toString(16) + decoded.slice(1)).toString("base64");
    const scope = await api.protocol(
      "%74oken",
      {
        grant_type: "refresh_token",
        refresh_token: grant.refresh_token,
        resource: client.resource,
        scope: "unregistered",
      },
      { authorization },
    );
    expect(scope.statusCode).toBe(400);
    expect(scope.json().error).toBe("invalid_scope");
    const token = grant.access_token;
    expect((await api.protocol("introspect", { token }, { authorization })).json().active).toBe(
      true,
    );
    const revoked = await api.protocol(
      "re%76oke",
      { token, token_type_hint: "refresh_token" },
      { authorization },
    );
    expect(revoked.statusCode).toBe(400);
    expect(revoked.json()).toEqual({ error: "unsupported_token_type" });
    expect((await api.protocol("introspect", { token })).json().active).toBe(true);
    const close = () =>
      api.protocol(
        "revoke",
        { token: grant.refresh_token, token_type_hint: "access_token" },
        { authorization },
      );
    expect((await close()).statusCode).toBe(200);
    expect((await close()).statusCode).toBe(200);
    expect((await api.protocol("introspect", { token })).json()).toEqual({ active: false });
    expect((await api.refresh(grant.refresh_token)).statusCode).toBe(400);
  });

  it("SC-8qsf SC-lv44 handles JWTs and opaque tokens at the same IAM revocation boundary", async () => {
    const client = await server.provision();
    const api = oauth(server.app, client);
    const original = await api.signIn("direct-revoke@example.test", password, true);
    const runtime = await server.kernel.authRealms.resolve({
      kind: "application",
      applicationId: client.base.split("/").at(-1)!,
    });
    const handler = jest.spyOn(runtime.auth, "handler");
    try {
      const wrongClient = await api.protocol(
        "revoke",
        { token: original.access_token },
        { authorization: "Basic invalid" },
      );
      expect(wrongClient.statusCode).toBe(401);
      const revoke = (token: string) => api.protocol("revoke", { token });
      const unsupported = await revoke(original.access_token);
      expect(unsupported.statusCode).toBe(400);
      expect(unsupported.json()).toEqual({ error: "unsupported_token_type" });
      expect(unsupported.headers["cache-control"]).toBe("no-store");
      expect(unsupported.headers.pragma).toBe("no-cache");
      expect(unsupported.headers["set-cookie"]).toBeUndefined();
      const expectAcknowledged = async (token: string) => {
        const response = await revoke(token);
        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual({});
        expect(response.headers["cache-control"]).toBe("no-store");
      };
      await expectAcknowledged("unknown.with.dots");
      await expectAcknowledged(random());
      await expectAcknowledged(original.refresh_token);
      await expectAcknowledged(original.access_token);
      expect(handler).not.toHaveBeenCalled();
    } finally {
      handler.mockRestore();
    }
    expect((await api.refresh(original.refresh_token)).json().error).toBe("invalid_grant");
  });

  it("SC-8qs5 filters expired sessions and requires recent authentication to revoke a device", async () => {
    const client = clients.platform;
    const api = oauth(server.app, client);
    const address = "sessions@example.test";
    const original = await api.signIn(address, password, true);
    const expired = await api.signIn(address, password);
    const active = await api.signIn(address, password);
    const { sid } = decodeJwt(active.access_token);
    const old = decodeJwt(expired.access_token);
    const {
      rows: [row],
    } = await fixture.pool.query(
      "UPDATE iam.auth_session SET expires_at=now()-interval '1 second' WHERE id=$1 RETURNING realm_id",
      [old.sid],
    );
    const sessions = (
      await api.headless("/account/sessions", undefined, original.access_token)
    ).json().sessions;
    expect(sessions).toHaveLength(2);
    expect(sessions.map((s: { id: string }) => s.id)).not.toContain(
      encodeGlobalIdByType(String(old.sid), GlobalIdEntity.Session),
    );
    await expect(
      provePassword(
        fixture.db,
        { realmId: row.realm_id, sessionId: String(old.sid), userId: old.sub! },
        { currentPassword: password },
      ),
    ).rejects.toMatchObject({ status: 401, code: "invalid_token" });
    const path = "/account/sessions/revoke-others";
    await fixture.pool.query(
      "UPDATE iam.auth_session SET created_at=now()-interval '11 minutes' WHERE id=$1",
      [sid],
    );
    expect((await api.headless(path, {}, active.access_token)).statusCode).toBe(403);
    expect(
      (await api.headless("/account/sessions", undefined, original.access_token)).statusCode,
    ).toBe(200);
  });

  it("SC-8qs8 hides password changes after password removal and rejects an outstanding command", async () => {
    const client = clients.platform;
    const api = oauth(server.app, client);
    const address = "passwordless@example.test";
    await api.signIn(address, password, true);
    const current = await api.signIn(address, password);
    const path = "/account/password/change";
    await fixture.pool.query(
      "DELETE FROM iam.auth_account WHERE user_id=$1 AND provider_id='credential'",
      [decodeJwt(current.access_token).sub],
    );
    const page = await api.headless("/account/sessions", undefined, current.access_token);
    expect(page.json().canChangePassword).toBe(false);
    expect(
      (
        await api.headless(
          path,
          { currentPassword: password, newPassword: random() },
          current.access_token,
        )
      ).statusCode,
    ).toBe(403);
    const { sid, sub } = decodeJwt(current.access_token);
    const {
      rows: [owner],
    } = await fixture.pool.query(
      "UPDATE iam.auth_user SET status='blocked' WHERE id=$1 RETURNING realm_id",
      [sub],
    );
    await expect(
      provePassword(
        fixture.db,
        { realmId: owner.realm_id, sessionId: String(sid), userId: sub! },
        { currentPassword: password },
      ),
    ).rejects.toMatchObject({ status: 401, code: "invalid_token" });
  });

  it("SC-8qsa rechecks operator status for an existing token without platform mail", async () => {
    const client = clients.platform;
    const api = oauth(server.app, client);
    const address = "operator@example.test";
    const grant = await api.signIn(address, password, true);
    const userId = decodeJwt(grant.access_token).sub!;
    const manager = iamTransactions(fixture.db);
    const settings = async () =>
      (await api.headless("/account/sessions", undefined, grant.access_token)).json();
    const change = () =>
      api.headless(
        "/account/email/change",
        {
          newEmail: "operator-new@example.test",
          currentPassword: password,
          confirm_uri: new URL("/confirm", client.redirect).href,
        },
        grant.access_token,
      );
    await fixture.pool.query("UPDATE iam.auth_user SET email_verified=true WHERE id=$1", [userId]);
    expect((await settings()).canChangeEmail).toBe(true);
    expect(await bootstrapOperator(manager, userId, "test")).toBe(true);
    expect(await settings()).toMatchObject({
      canChangeEmail: false,
      emailConfirmationRequired: true,
    });
    const rejected = await change();
    expect(rejected.statusCode).toBe(503);
    expect(rejected.json().error).toBe("delivery_unavailable");
    expect(
      (
        await fixture.pool.query(
          "SELECT email,email_verified,pending_email FROM iam.auth_user WHERE id=$1",
          [userId],
        )
      ).rows,
    ).toEqual([{ email: address, email_verified: true, pending_email: null }]);
  });

  it("SC-8qs3 only grants opt-in account scopes", async () => {
    const app = await server.provision([]);
    const plain = oauth(server.app, app);
    const unprivileged = await plain.signIn(email, password, true);
    expect(
      (await plain.headless("/account/sessions", undefined, unprivileged.access_token)).statusCode,
    ).toBe(403);
    const forged = plain.startFields("openid account.sessions.read");
    expect((await plain.headless("/transactions", forged.fields)).statusCode).toBe(400);
  });

  it("SC-lv46 deleting and recreating a resource and its client link leaves old grants closed", async () => {
    const client = await server.provision();
    const api = oauth(server.app, client);
    const original = await api.signIn(email, password, true);
    const grantId = decodeJwt(original.access_token).token_family_id;
    const introspect = async (token: string) =>
      (await api.protocol("introspect", { token })).json();
    expect((await introspect(original.access_token)).active).toBe(true);
    const {
      rows: [removed],
    } = await fixture.pool.query(
      `DELETE FROM iam.oauth_resource WHERE identifier=$1
       RETURNING realm_id, identifier, name, allowed_scopes`,
      [client.resource],
    );
    const history = await fixture.pool.query(
      `SELECT g.revoked_at IS NOT NULL AS closed, t.revoked IS NOT NULL AS ended, t.end_reason
       FROM iam.oauth_grant g JOIN iam.oauth_refresh_token t ON t.grant_id=g.id WHERE g.id=$1`,
      [grantId],
    );
    expect(history.rows).toEqual([{ closed: true, ended: true, end_reason: "policy" }]);
    await fixture.pool.query(
      `INSERT INTO iam.oauth_resource(id,realm_id,identifier,name,allowed_scopes)
       VALUES (uuidv7()::text,$1,$2,$3,$4)`,
      [removed.realm_id, removed.identifier, removed.name, removed.allowed_scopes],
    );
    await fixture.pool.query(
      `INSERT INTO iam.oauth_client_resource(id,realm_id,client_id,resource_id)
       VALUES (uuidv7()::text,$1,$2,$3)`,
      [removed.realm_id, client.clientId, removed.identifier],
    );
    expect(await introspect(original.access_token)).toEqual({ active: false });
    expect((await api.refresh(original.refresh_token)).json().error).toBe("invalid_grant");
    const fresh = await api.signIn(email, password);
    expect((await introspect(fresh.access_token)).active).toBe(true);
  });

  it.each(["oauth_client", "oauth_resource", "oauth_consent"] as const)(
    "SC-lv46 closes only the affected grants after narrowing %s even if the scope returns",
    async (table) => {
      const client = await server.provision();
      const api = oauth(server.app, client);
      const full = await api.signIn(email, password, true);
      const sibling = await api.signIn(email, password, false, "openid offline_access");
      const claims = decodeJwt(full.access_token);
      const {
        rows: [row],
      } = await fixture.pool.query("SELECT realm_id,id FROM iam.oauth_grant WHERE id=$1", [
        claims.token_family_id,
      ]);
      const sessions = () => api.headless("/account/sessions", undefined, full.access_token);
      if (table === "oauth_consent") {
        await fixture.pool.query(
          `WITH approval AS (
            INSERT INTO iam.oauth_consent(id,realm_id,client_id,user_id,scopes,resources,created_at,updated_at)
            SELECT uuidv7()::text,realm_id,client_id,user_id,scopes,resources,now(),now()
            FROM iam.oauth_grant WHERE id=$1 RETURNING id)
           UPDATE iam.oauth_grant SET consent_id=approval.id FROM approval WHERE oauth_grant.id=$1`,
          [row.id],
        );
      }
      expect((await sessions()).statusCode).toBe(200);
      const column = table === "oauth_resource" ? "allowed_scopes" : "scopes";
      await fixture.pool.query(
        `UPDATE iam.${table} SET ${column}=array_remove(${column},'account.sessions.read') WHERE realm_id=$1`,
        [row.realm_id],
      );
      expect((await sessions()).statusCode).toBe(401);
      await fixture.pool.query(
        `UPDATE iam.${table} SET ${column}=array_append(${column},'account.sessions.read') WHERE realm_id=$1`,
        [row.realm_id],
      );
      expect((await sessions()).statusCode).toBe(401);
      expect((await api.protocol("introspect", { token: full.access_token })).json()).toEqual({
        active: false,
      });
      expect((await api.refresh(full.refresh_token)).json().error).toBe("invalid_grant");
      expect((await api.refresh(sibling.refresh_token)).statusCode).toBe(200);
      const { rows } = await fixture.pool.query(
        `SELECT g.revoked_at IS NOT NULL AS closed, t.end_reason
          FROM iam.oauth_grant g JOIN iam.oauth_refresh_token t ON t.grant_id=g.id WHERE g.id=$1`,
        [row.id],
      );
      expect(rows).toEqual([{ closed: true, end_reason: "policy" }]);
    },
  );

  it("refuses unknown, foreign and current session ids and invalidates codes when the source session closes", async () => {
    const api = oauth(server.app, server.platform);
    const current = await api.signIn("owner@example.test", password, true);
    const other = await api.signIn("owner@example.test", password);
    const foreign = await api.signIn("stranger@example.test", password, true);
    const revoke = (id: string) =>
      api.headless(
        "/account/sessions/revoke",
        { sessionId: encodeGlobalIdByType(id, GlobalIdEntity.Session) },
        current.access_token,
      );
    const unknown = await revoke(random());
    expect(unknown.statusCode).toBe(404);
    const hidden = await revoke(String(decodeJwt(foreign.access_token).sid));
    expect(hidden.statusCode).toBe(404);
    expect(hidden.json()).toEqual(unknown.json());
    expect((await revoke(String(decodeJwt(current.access_token).sid))).statusCode).toBe(400);
    expect((await revoke(String(decodeJwt(other.access_token).sid))).json()).toEqual({
      status: "revoked",
      revoked: 1,
    });
    const { id, verifier } = await api.start();
    const code = await api.step(id, "password/sign-in", { email: "owner@example.test", password });
    expect(code.statusCode).toBe(200);
    const closed = await api.headless("/account/sessions/revoke-others", {}, current.access_token);
    expect(closed.json()).toEqual({ status: "revoked", revoked: 1 });
    expect((await api.exchange(code.json().code, verifier)).statusCode).toBe(400);
    expect(
      (await api.headless("/account/sessions", undefined, foreign.access_token)).statusCode,
    ).toBe(200);
  });

  it("closes just the new session when the final step crosses the absolute deadline", async () => {
    const client = await server.provision();
    const api = oauth(server.app, client);
    const address = "expiry@example.test";
    const baseline = await api.signIn(address, password, true);
    const { id, fields } = await api.start();
    const consume = server.contexts.consume.bind(server.contexts);
    const intercept = jest
      .spyOn(server.contexts, "consume")
      .mockImplementationOnce(async (realm, opaque) => {
        // The OAuth provider has created a session and returned a code. Advance
        // the original start time without expiring the rotated ten-minute window.
        const result = await fixture.pool.query(
          "UPDATE iam.auth_authorization_context SET started_at=now()-interval '31 minutes' WHERE realm_id=$1 AND state=$2 AND consumed_at IS NULL RETURNING id",
          [realm.id, fields.state],
        );
        expect(result.rowCount).toBe(1);
        const sessions = await fixture.pool.query(
          "SELECT id FROM iam.auth_session WHERE realm_id=$1",
          [realm.id],
        );
        expect(sessions.rowCount).toBe(2);
        return consume(realm, opaque);
      });
    try {
      const late = await api.step(id, "password/sign-in", { email: address, password });
      expect(intercept).toHaveBeenCalledTimes(1);
      expect(late.statusCode).toBe(400);
      expect(late.json().error).toBe("transaction_expired");
      expect(late.json().code).toBeUndefined();
      const list = await api.headless("/account/sessions", undefined, baseline.access_token);
      expect(list.statusCode).toBe(200);
      expect(list.json().sessions).toHaveLength(1);
      expect(list.json().sessions[0].isCurrent).toBe(true);
    } finally {
      intercept.mockRestore();
    }
  });

  it("enforces one web client and rejects grants from another realm with identical privileges", async () => {
    const client = await server.provision();
    const api = oauth(server.app, client);
    const tokens = await api.signIn("other-client@example.test", password, true);
    const secret = random(),
      clientId = random();
    const applicationId = client.base.split("/").at(-1)!;
    const duplicate = await server.clients.createManaged({
      applicationId,
      resource: client.resource,
      clientId,
      clientSecretHash: new OAuthClientSecretCodec().hash(secret),
      environment: "production",
      name: "Second client",
      actorId: "fixture",
      redirectUris: [client.redirect],
    });
    expect(duplicate).toBeNull();
    const sibling = oauth(server.app, await server.provision());
    expect((await sibling.headless("/configuration")).statusCode).toBe(200);
    for (const token of [tokens.refresh_token, tokens.access_token, random()]) {
      expect((await sibling.protocol("revoke", { token })).statusCode).toBe(200);
      expect((await sibling.protocol("introspect", { token })).json()).toEqual({ active: false });
    }
    expect((await sibling.refresh(tokens.refresh_token)).json().error).toBe("invalid_grant");
    expect(
      (await sibling.headless("/logout", { refresh_token: tokens.refresh_token })).statusCode,
    ).toBe(200);
    expect((await api.protocol("introspect", { token: tokens.access_token })).json().active).toBe(
      true,
    );
    for (const [path, body] of [
      ["sessions", undefined],
      ["sessions/revoke-all", {}],
      ["connections", undefined],
    ] as const) {
      const response = await sibling.headless("/account/" + path, body, tokens.access_token);
      expect(response.statusCode).toBe(401);
      expect(response.json().error).toBe("invalid_token");
    }
    expect(
      (await api.headless("/account/sessions", undefined, tokens.access_token)).statusCode,
    ).toBe(200);
  });

  it("only audits opaque identifiers, realm, channel, method and outcome", () => {
    const log = JSON.stringify(server.audit);
    for (const [kind, tokens] of grants) {
      expect(
        server.audit.some(
          (event) => event.realmKind === kind && event.action === "sessions_read" && event.actorId,
        ),
      ).toBe(true);
      for (const value of [
        email,
        password,
        tokens.access_token,
        tokens.refresh_token,
        tokens.id_token,
        String(decodeJwt(tokens.access_token).sub),
      ]) {
        expect(log.includes(value)).toBe(false);
      }
    }
  });
});
