import { decodeJwt } from "jose";
import { randomUUID } from "node:crypto";
import { testSmtp } from "../../../../../services/iam/src/__tests__/support/smtp.js";
import {
  ApplicationAuthMethodCapability as Capability,
  ApplicationAuthProviderName,
  ApplicationAuthProviderOperationAction as ProviderAction,
} from "../../../../codegen/graphql.js";
import { test } from "../../../../fixtures/api.js";
import {
  applicationRealm,
  CLIENT_ORIGIN,
  endUserIp,
  LOGIN_SCOPE,
  mailingRealm,
  type ApplicationRealm,
} from "../../../../fixtures/application-realm.js";
import { query } from "../../../../fixtures/database.js";
import { platformOAuth } from "../../../../fixtures/platform-oauth.js";
import { expect, httpRequest, zaytraTest } from "../../../../fixtures/testing.js";

const API = "/auth/applications/{applicationId}";

const fromNewAddress = () => ({ "zaytra-end-user-ip": endUserIp() });

/** Repeats a wrong password in one transaction and returns its last ID. */
async function failSignIn(
  { step }: ApplicationRealm,
  transaction: string,
  email: string,
  attempts: number,
) {
  let current = transaction;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const response = await step(
      current,
      "password/sign-in",
      { email, password: "Wrong!" + randomUUID() },
      fromNewAddress(),
    );
    expect(response.status()).toBe(400);
    const body = await response.json();
    expect(body.error).toBe("invalid_grant");
    expect(body.transaction_id).not.toBe(current);
    current = body.transaction_id;
  }
  return current;
}

const setEmailVerified = (database: string, email: string) =>
  query(database, "UPDATE iam.auth_user SET email_verified=true WHERE email=$1", [email]);

const isEmailVerified = async (database: string, email: string) =>
  (await query(database, "SELECT email_verified FROM iam.auth_user WHERE email=$1", [email]))[0]
    .email_verified;

zaytraTest(
  {
    sc: ["SC-k4h2", "SC-k4h4", "SC-7zrf"],
    surfaces: [
      "POST /auth/applications/{applicationId}/headless/v1/transactions",
      "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/password/sign-in",
    ],
    aspects: ["auth-unauthenticated", "auth-forbidden", "validation"],
    title: "only the server of the client application starts and continues a transaction",
  },
  async ({ request, endpoints }) => {
    const database = endpoints.databases.business;
    const realm = await applicationRealm(request, endpoints);
    const { fields } = realm.authorization();
    const start = (headers: Record<string, string>) =>
      realm.post("/headless/v1/transactions", fields, headers);
    const rows = async () =>
      (
        await query(
          database,
          `SELECT (SELECT count(*)::int FROM iam.auth_authorization_context c WHERE c.realm_id=r.id) AS transactions,
                  (SELECT count(*)::int FROM iam.auth_session s WHERE s.realm_id=r.id) AS sessions
           FROM iam.auth_realm r WHERE r.application_id=$1`,
          [realm.applicationId],
        )
      )[0];

    const { authorization: _secret, ...withoutSecret } = {
      ...realm.headers,
      ...realm.clientHeaders,
    };
    const platform = await platformOAuth(request, endpoints.iam);
    for (const headers of [withoutSecret, platform.headers]) {
      const rejected = await start(headers);
      expect(rejected.status()).toBe(401);
      expect((await rejected.json()).error).toBe("invalid_client");
    }
    expect((await start({ ...realm.headers, origin: CLIENT_ORIGIN })).status()).toBe(403);
    expect(await rows()).toEqual({ transactions: 0, sessions: 0 });

    const user = realm.newUser();
    await realm.authenticate("sign-up", user);
    const transaction = await realm.start();
    const path = `/headless/v1/transactions/${transaction.id}/password/sign-in`;
    const withoutAddress = await realm.post(
      path,
      user,
      realm.clientHeaders,
      "/headless/v1/transactions/{transaction}/password/sign-in",
    );
    expect(withoutAddress.status()).toBe(400);
    expect((await withoutAddress.json()).error).toBe("invalid_request");
    // The same transaction ID is still accepted and has no failed attempt.
    expect(
      await query(
        database,
        `SELECT c.failed_attempts FROM iam.auth_authorization_context c
         JOIN iam.auth_realm r ON r.id=c.realm_id
         WHERE r.application_id=$1 AND c.consumed_at IS NULL`,
        [realm.applicationId],
      ),
    ).toEqual([{ failed_attempts: 0 }]);
    const completed = await realm.step(transaction.id, "password/sign-in", user);
    expect((await completed.json()).status).toBe("completed");
  },
);

zaytraTest(
  {
    sc: ["SC-k4hb", "SC-k4hc", "SC-k4h7"],
    surfaces: [
      "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/password/sign-in",
      "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/password/sign-up",
    ],
    aspect: "validation",
    title: "failed attempts do not reveal an account and exhaust the transaction",
  },
  async ({ request, endpoints }) => {
    const realm = await applicationRealm(request, endpoints);
    const user = realm.newUser();
    await realm.authenticate("sign-up", user);
    const fail = async (email: string) => {
      const { id } = await realm.start();
      const response = await realm.step(id, "password/sign-in", {
        email,
        password: "Wrong!" + randomUUID(),
      });
      const { transaction_id: _id, ...body } = await response.json();
      return { status: response.status(), body };
    };
    const unknown = await fail(realm.newUser().email);
    expect(unknown).toMatchObject({ status: 400, body: { error: "invalid_grant" } });
    expect(await fail(user.email)).toEqual(unknown);

    /** The fifth failure ends the transaction, so the right password no longer helps. */
    const expectLastAttempt = async (transaction: string) => {
      const last = await realm.step(
        transaction,
        "password/sign-in",
        { email: user.email, password: "Wrong!" + randomUUID() },
        fromNewAddress(),
      );
      expect(last.status()).toBe(400);
      const next = (await last.json()).transaction_id ?? transaction;
      const late = await realm.step(next, "password/sign-in", user, fromNewAddress());
      expect(late.status()).toBe(400);
      expect((await late.json()).error).toBe("transaction_expired");
    };
    await expectLastAttempt(await failSignIn(realm, (await realm.start()).id, user.email, 4));

    // A sign-up with a taken email is the first of the five attempts.
    const taken = await realm.step((await realm.start()).id, "password/sign-up", {
      ...user,
      firstName: "Ada",
    });
    expect(taken.status()).toBe(409);
    const body = await taken.json();
    expect(body.error).toBe("user_exists");
    await expectLastAttempt(await failSignIn(realm, body.transaction_id, user.email, 3));
  },
);

zaytraTest(
  {
    sc: "SC-k4hr",
    surfaces: [
      "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/password/sign-in",
    ],
    aspect: "idempotency",
    title: "a concurrent duplicate of a password step runs once",
  },
  async ({ request, endpoints }) => {
    const realm = await applicationRealm(request, endpoints);
    const user = realm.newUser();
    await realm.authenticate("sign-up", user);
    const sessions = () =>
      query(
        endpoints.databases.business,
        `SELECT s.id FROM iam.auth_session s
         JOIN iam.auth_user u ON u.realm_id=s.realm_id AND u.id=s.user_id WHERE u.email=$1`,
        [user.email],
      );
    const twice = async (password: string) => {
      const { id } = await realm.start();
      const responses = await Promise.all(
        [1, 2].map(() => realm.step(id, "password/sign-in", { email: user.email, password })),
      );
      const bodies = await Promise.all(responses.map((response) => response.json()));
      const expired = bodies.filter(({ error }) => error === "transaction_expired");
      expect(expired).toHaveLength(1);
      expect(expired[0].code).toBeUndefined();
      return { id, executed: bodies.find(({ error }) => error !== "transaction_expired") };
    };
    const failed = await twice("Wrong!" + randomUUID());
    expect(failed.executed.error).toBe("invalid_grant");
    expect(failed.executed.transaction_id).toBeTruthy();
    expect(failed.executed.transaction_id).not.toBe(failed.id);

    const before = (await sessions()).length;
    const { executed } = await twice(user.password);
    expect(executed.status).toBe("completed");
    expect(Boolean(executed.code)).toBe(true);
    expect(await sessions()).toHaveLength(before + 1);
  },
);

zaytraTest(
  {
    sc: "SC-k4hq",
    surfaces: [
      "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/password/sign-in",
    ],
    aspect: "validation",
    title: "twenty wrong passwords lock the email for every address, successful sign-ins do not",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(60_000);
    const realm = await applicationRealm(request, endpoints);
    const user = realm.newUser();
    await realm.authenticate("sign-up", user);
    const signIn = async (password: string) =>
      realm.step(
        (await realm.start()).id,
        "password/sign-in",
        { email: user.email, password },
        fromNewAddress(),
      );
    for (let count = 0; count < 3; count++) {
      expect((await signIn(user.password)).status()).toBe(200);
    }
    for (let count = 0; count < 20; count++) {
      const failed = await signIn("Wrong!" + randomUUID());
      expect(failed.status(), `failure ${count + 1}`).toBe(400);
      expect((await failed.json()).error).toBe("invalid_grant");
    }
    const locked = await signIn(user.password);
    expect(locked.status()).toBe(429);
    const body = await locked.json();
    expect(body.error).toBe("slow_down");
    expect(body.retry_after).toBeGreaterThan(0);
    expect(body.code).toBeUndefined();
  },
);

zaytraTest(
  {
    sc: ["SC-k4hw", "SC-k4hz"],
    surfaces: [
      "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/password/sign-in",
      "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/password/sign-up",
    ],
    aspect: "validation",
    title: "a realm with password sign-up only creates the user and never issues a code",
  },
  async ({ request, endpoints }) => {
    const smtp = await testSmtp();
    try {
      // A realm needs one method to sign in with. Here it is the code from an email.
      const realm = await mailingRealm(request, endpoints, smtp, {
        passwordCapabilities: [Capability.SignUp],
        methods: [{ methodId: "email_otp", enabledCapabilities: [Capability.SignIn] }],
      });
      const user = realm.newUser();
      const { id } = await realm.start();
      const signedUp = await realm.step(id, "password/sign-up", { ...user, firstName: "Ada" });
      expect(signedUp.status()).toBe(200);
      const { transaction_id: next, ...result } = await signedUp.json();
      expect(result).toEqual({ status: "sign_in_required" });
      expect(next).toBeTruthy();
      expect(next).not.toBe(id);
      const signIn = await realm.step(next, "password/sign-in", user);
      expect(signIn.status()).toBe(404);
      const denied = await signIn.json();
      expect(denied.error).toBe("not_found");
      expect(denied.code).toBeUndefined();
    } finally {
      await smtp.close();
    }
  },
);

zaytraTest(
  {
    sc: "SC-k4hj",
    surfaces: [
      "POST /auth/applications/{applicationId}/headless/v1/transactions",
      "POST /auth/applications/{applicationId}/oauth2/token",
      "Mutation.applicationUpdate",
    ],
    aspects: ["auth-forbidden", "validation"],
    title: "browser and provider routes are closed, one confidential client signs users in",
  },
  async ({ request, endpoints }) => {
    const realm = await applicationRealm(request, endpoints);
    for (const [method, paths] of [
      [
        "GET",
        [
          "/login",
          "/signup",
          "/consent",
          "/oauth2/authorize",
          "/oauth2/end-session",
          "/get-session",
          "/list-sessions",
          "/.well-known/openid-configuration",
          "/.well-known/oauth-authorization-server",
        ],
      ],
      [
        "POST",
        [
          "/sign-in/email",
          "/sign-up/email",
          "/sign-in/email-otp",
          "/email-otp/send-verification-otp",
          "/phone-number/send-otp",
          "/phone-number/verify",
          "/sign-in/social",
          "/request-password-reset",
          "/reset-password",
          "/send-verification-email",
          "/oauth2/end-session",
          "/revoke-session",
          "/sign-out",
        ],
      ],
    ] as const) {
      for (const path of paths) {
        const response = await request.fetch(realm.issuer + path, {
          method,
          maxRedirects: 0,
          ...(method === "POST" ? { data: realm.newUser() } : {}),
        });
        expect(response.status(), path).toBe(404);
        expect(response.headers()["set-cookie"], path).toBeUndefined();
        expect(response.headers().location, path).toBeUndefined();
      }
    }

    const clients = () =>
      query(
        endpoints.databases.business,
        `SELECT c.client_id, c.redirect_uris, c.token_endpoint_auth_method, c.require_pkce, c.public
         FROM iam.oauth_client c JOIN iam.auth_realm r ON r.id=c.realm_id WHERE r.application_id=$1`,
        [realm.applicationId],
      );
    const original = await clients();
    expect(original).toEqual([
      {
        client_id: realm.clientId,
        redirect_uris: [CLIENT_ORIGIN + "/callback"],
        token_endpoint_auth_method: "client_secret_basic",
        require_pkce: true,
        public: false,
      },
    ]);
    const repeated = await realm.update({
      authentication: { redirectUris: ["http://localhost:13009/callback"] },
    });
    expect(repeated.operationResults.some(({ applied }) => applied)).toBe(false);
    expect([
      ...repeated.userErrors,
      ...repeated.operationResults.flatMap(({ errors }) => errors),
    ]).toContainEqual(expect.objectContaining({ code: "INVALID_INPUT" }));
    expect(await clients()).toEqual(original);
    expect((await realm.tokens("sign-up", realm.newUser())).access_token).toBeTruthy();
  },
);

zaytraTest(
  {
    sc: "SC-k4h9",
    surfaces: [
      "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/password/sign-in",
      "POST /auth/applications/{applicationId}/oauth2/token",
      "GET /auth/applications/{applicationId}/oauth2/userinfo",
      "POST /auth/applications/{applicationId}/oauth2/revoke",
    ],
    aspects: ["happy-path", "idempotency"],
    title: "a code is exchanged once and its replay closes the authorization",
  },
  async ({ request, endpoints }) => {
    const realm = await applicationRealm(request, endpoints);
    const user = realm.newUser();
    await realm.authenticate("sign-up", user);
    await setEmailVerified(endpoints.databases.business, user.email);
    const signedIn = await realm.authenticate("sign-in", user, "openid profile email");
    expect(signedIn.result).toMatchObject({ state: signedIn.state, iss: realm.issuer });
    const exchanged = await realm.exchange(signedIn.code, signedIn.verifier);
    expect(exchanged.status()).toBe(200);
    const tokens = await exchanged.json();
    expect(tokens.refresh_token).toBeUndefined();

    const revoked = await httpRequest(
      request,
      realm.issuer + "/oauth2/revoke",
      `${API}/oauth2/revoke`,
      {
        method: "POST",
        headers: realm.clientHeaders,
        form: { token: tokens.access_token, token_type_hint: "access_token" },
      },
    );
    expect(revoked.status()).toBe(400);
    expect((await revoked.json()).error).toBe("unsupported_token_type");
    expect((await realm.userInfo(tokens.access_token)).status()).toBe(200);

    const replayed = await realm.exchange(signedIn.code, signedIn.verifier);
    expect(replayed.status()).toBe(400);
    expect((await replayed.json()).error).toBe("invalid_grant");
    expect((await realm.userInfo(tokens.access_token)).status()).toBe(401);
  },
);

zaytraTest(
  {
    sc: "SC-k4i5",
    surfaces: ["POST /auth/applications/{applicationId}/oauth2/token"],
    aspect: "tenant-isolation",
    title: "one user who exhausts the exchange limit does not block another user of the client",
  },
  async ({ request, endpoints }) => {
    const realm = await applicationRealm(request, endpoints);
    const [first, second] = [
      await realm.authenticate("sign-up", realm.newUser()),
      await realm.authenticate("sign-up", realm.newUser()),
    ];
    const exchangeFor = (ip: string, { code, verifier }: { code: string; verifier: string }) =>
      realm.exchange(code, verifier, { ...realm.clientHeaders, "zaytra-end-user-ip": ip });
    const [firstIp, secondIp] = [endUserIp(), endUserIp()];
    const invalid = { code: randomUUID(), verifier: first.verifier };
    const attempts = await Promise.all(
      Array.from({ length: 10 }, () => exchangeFor(firstIp, invalid)),
    );
    expect(attempts.map((response) => response.status())).toEqual(Array(10).fill(400));
    const limited = await exchangeFor(firstIp, first);
    expect(limited.status()).toBe(429);
    expect(Number(limited.headers()["retry-after"])).toBeGreaterThan(0);
    expect((await exchangeFor(secondIp, second)).status()).toBe(200);
  },
);

zaytraTest(
  {
    sc: "SC-k4i9",
    surfaces: [
      "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/password/sign-in",
      "POST /auth/applications/{applicationId}/oauth2/token",
      "GET /auth/applications/{applicationId}/oauth2/userinfo",
    ],
    aspect: "auth-unauthenticated",
    title: "a refresh never extends the session, and a platform login does not replace it",
  },
  async ({ request, endpoints }) => {
    const database = endpoints.databases.business;
    const platform = await platformOAuth(request, endpoints.iam);
    const login = await platform.register();
    const realm = await applicationRealm(request, endpoints);
    const user = { ...realm.newUser(), email: platform.email };
    const tokens = await realm.tokens("sign-up", user);
    const session = decodeJwt(tokens.id_token).sid;
    const readSession = async () =>
      (
        await query(
          database,
          `SELECT s.expires_at, c.session_ttl_seconds AS ttl,
                  EXTRACT(EPOCH FROM s.expires_at - s.created_at)::float AS lifetime
           FROM iam.auth_session s JOIN iam.auth_realm r ON r.id=s.realm_id
           JOIN iam.auth_configuration c ON c.realm_id=r.id
           WHERE s.id=$1`,
          [session],
        )
      )[0];
    const original = await readSession();
    expect(Math.abs(original.lifetime - original.ttl)).toBeLessThan(5);
    const refreshed = await realm.refresh(tokens.refresh_token);
    expect(refreshed.status()).toBe(200);
    const next = await refreshed.json();
    expect(await readSession()).toEqual(original);

    await query(
      database,
      "UPDATE iam.auth_session SET expires_at=now()-interval '1 second' WHERE id=$1",
      [session],
    );
    const rejected = await realm.refresh(next.refresh_token);
    expect(rejected.status()).toBe(400);
    expect((await rejected.json()).error).toBe("invalid_grant");
    expect((await realm.userInfo(next.access_token)).status()).toBe(401);
    expect((await platform.sessions(login.tokens.access_token)).status()).toBe(200);

    const renewed = await realm.tokens("sign-in", user);
    expect(decodeJwt(renewed.id_token).sid).not.toBe(session);
    expect((await realm.userInfo(renewed.access_token)).status()).toBe(200);
  },
);

zaytraTest(
  {
    sc: ["SC-k4jb", "SC-k4jc", "SC-k4je", "SC-k4jk"],
    surfaces: [
      "GET /auth/applications/{applicationId}/headless/v1/account/connections",
      "POST /auth/applications/{applicationId}/headless/v1/account/connections/unlink",
    ],
    aspects: ["happy-path", "tenant-isolation", "auth-forbidden"],
    title: "a user lists and unlinks a provider after a recent sign-in and keeps the last method",
  },
  async ({ request, endpoints }) => {
    const database = endpoints.databases.business;
    const provider = ApplicationAuthProviderName.Google;
    const realm = await applicationRealm(request, endpoints);
    await realm.apply({
      authenticationProviders: [
        {
          action: ProviderAction.Configure,
          configure: {
            provider,
            clientId: "e2e-client.apps.example.test",
            clientSecret: "e2e-" + randomUUID(),
            scopes: ["openid", "profile", "email"],
          },
        },
        { action: ProviderAction.Update, update: { provider, enabled: true } },
      ],
    });
    const scope = LOGIN_SCOPE + " account.connections.read account.connections.write";
    const connections = async (accessToken: string) => {
      const response = await realm.account("connections", accessToken);
      expect(response.status()).toBe(200);
      return response.json();
    };
    const unlink = (accessToken: string) =>
      realm.account("connections/unlink", accessToken, { provider: "google" });
    // Google itself is not reachable from the stand, so the saved link is arranged.
    const linkGoogle = (userId: string) =>
      query(
        database,
        `INSERT INTO iam.auth_account(id,realm_id,user_id,account_id,provider_id)
         SELECT $1,realm_id,id,$2,'google' FROM iam.auth_user WHERE id=$3`,
        [randomUUID(), "google-" + randomUUID(), userId],
      );

    const user = realm.newUser();
    const first = await realm.tokens("sign-up", user, scope);
    const { sub, sid } = decodeJwt(first.id_token);
    expect(await connections(first.access_token)).toEqual({
      providers: [{ provider: "google", enabled: true, status: "not_connected" }],
      reauthentication_required: false,
    });

    const other = await applicationRealm(request, endpoints, { owner: realm.owner });
    const foreign = await other.tokens("sign-up", user, scope);
    const denied = await realm.account("connections", foreign.access_token);
    expect(denied.status()).toBe(401);
    expect((await denied.json()).error).toBe("invalid_token");

    await linkGoogle(sub!);
    await query(
      database,
      "UPDATE iam.auth_session SET created_at=now()-interval '11 minutes' WHERE id=$1",
      [sid],
    );
    const stale = await unlink(first.access_token);
    expect(stale.status()).toBe(403);
    expect((await stale.json()).error).toBe("reauthentication_required");
    expect(await connections(first.access_token)).toEqual({
      providers: [{ provider: "google", enabled: true, status: "connected" }],
      reauthentication_required: true,
    });
    const recent = await realm.tokens("sign-in", user, scope);
    const unlinked = await unlink(recent.access_token);
    expect(unlinked.status()).toBe(200);
    expect(await unlinked.json()).toEqual({ status: "unlinked" });
    expect((await connections(recent.access_token)).providers[0].status).toBe("not_connected");

    const social = await realm.tokens("sign-up", realm.newUser(), scope);
    const socialUser = decodeJwt(social.id_token).sub!;
    await linkGoogle(socialUser);
    await query(
      database,
      "DELETE FROM iam.auth_account WHERE user_id=$1 AND provider_id='credential'",
      [socialUser],
    );
    const last = await unlink(social.access_token);
    expect(last.status()).toBe(400);
    expect((await last.json()).error).toBe("last_login_method");
    expect((await connections(social.access_token)).providers[0].status).toBe("connected");
  },
);

zaytraTest(
  {
    sc: "SC-k4hp",
    surfaces: [
      "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/password/sign-in",
    ],
    aspect: "auth-unauthenticated",
    title: "a failed password sign-in is audited without the email and the password",
  },
  async ({ request, endpoints }) => {
    const realm = await applicationRealm(request, endpoints);
    const { email, password } = realm.newUser();
    const { id } = await realm.start();
    const failed = await realm.step(id, "password/sign-in", { email, password });
    expect((await failed.json()).error).toBe("invalid_grant");
    const events = () =>
      query(
        endpoints.databases.business,
        `SELECT * FROM audit.platform_audit_entries
         WHERE caller='iam' AND security->>'applicationId'=$1 AND security->>'action'='sign_in'`,
        [realm.applicationId],
      );
    const result = async () =>
      (await events()).filter(({ security }) => security.phase === "result");
    await expect.poll(async () => (await result()).length).toBe(1);
    expect((await result())[0].security).toMatchObject({
      outcome: "failure",
      reasonCategory: "invalid_credentials",
      safeDiff: { channel: "headless", method: "password" },
    });
    const stored = JSON.stringify(await events());
    expect(stored.includes(email) || stored.includes(password)).toBe(false);
  },
);

zaytraTest(
  {
    sc: ["SC-k4he", "SC-k4jm", "SC-k4jq", "SC-k4jn", "SC-k4j9"],
    surfaces: [
      "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/password/sign-in",
      "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/password/sign-up",
      "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/email-verification/resend",
      "GET /auth/applications/{applicationId}/headless/v1/email-verification/link",
    ],
    aspects: ["happy-path", "validation"],
    title: "a user verifies the email on the page of the client application before signing in",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(90_000);
    const database = endpoints.databases.business;
    const smtp = await testSmtp();
    try {
      const realm = await mailingRealm(request, endpoints, smtp, {
        authentication: { emailVerificationRequired: true },
      });
      const verify_uri = CLIENT_ORIGIN + "/account/verify-email";
      const user = realm.newUser();
      const signUp = { ...user, firstName: "Ada" };
      for (const page of [{}, { verify_uri: "https://foreign.example.test/verify-email" }]) {
        const { id } = await realm.start();
        const rejected = await realm.step(id, "password/sign-up", { ...signUp, ...page });
        expect(rejected.status()).toBe(400);
        const body = await rejected.json();
        expect(body.error).toBe("invalid_request");
        expect(body.transaction_id).toBeTruthy();
        expect(body.transaction_id).not.toBe(id);
      }

      const signedUp = await realm.step((await realm.start()).id, "password/sign-up", {
        ...signUp,
        verify_uri,
      });
      expect(signedUp.status()).toBe(200);
      const pending = await signedUp.json();
      expect(pending).toMatchObject({ status: "verification_required", method: "link" });
      expect(pending.code).toBeUndefined();
      // The rejected requests sent nothing: this is the only message.
      const original = await realm.link(user.email, 1);

      const resent = await realm.step(pending.transaction_id, "email-verification/resend", {
        email: user.email,
        verify_uri,
      });
      expect(resent.status()).toBe(200);
      const { transaction_id: rotated, ...answer } = await resent.json();
      expect(answer).toEqual({ status: "verification_sent" });
      expect(rotated).toBeTruthy();
      expect(rotated).not.toBe(pending.transaction_id);
      const link = await realm.link(user.email, 2);
      expect(link.pathname).toBe(original.pathname);

      const open = async (url: URL) => {
        const response = await httpRequest(
          request,
          url.href,
          `${API}/headless/v1/email-verification/link`,
        );
        expect(response.status()).toBe(303);
        return response.headers().location;
      };
      const withoutToken = new URL(link);
      withoutToken.searchParams.delete("token");
      expect(await open(withoutToken)).toBe(verify_uri + "?error=invalid_token");
      expect(await isEmailVerified(database, user.email)).toBe(false);
      expect(await open(link)).toBe(verify_uri + "?email_verified=true");
      expect(await isEmailVerified(database, user.email)).toBe(true);
      expect(await open(link)).toBe(verify_uri + "?error=invalid_token");

      const signedIn = await realm.step((await realm.start()).id, "password/sign-in", {
        ...user,
        verify_uri,
      });
      const completed = await signedIn.json();
      expect(completed.status).toBe("completed");
      expect(Boolean(completed.code)).toBe(true);
    } finally {
      await smtp.close();
    }
  },
);

zaytraTest(
  {
    sc: ["SC-k4j2", "SC-k4j3", "SC-k4j4", "SC-k4j6", "SC-k4j7"],
    surfaces: [
      "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/password/sign-in",
      "POST /auth/applications/{applicationId}/oauth2/token",
      "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/password/forgot",
      "GET /auth/applications/{applicationId}/headless/v1/password/reset-link",
      "POST /auth/applications/{applicationId}/headless/v1/password/reset",
    ],
    aspects: ["happy-path", "validation", "idempotency"],
    title: "a user sets a new password once through the page of the client application",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(90_000);
    const smtp = await testSmtp();
    try {
      const realm = await mailingRealm(request, endpoints, smtp, {
        passwordCapabilities: [Capability.SignIn, Capability.SignUp, Capability.PasswordReset],
      });
      const reset_uri = CLIENT_ORIGIN + "/account/reset-password";
      const user = realm.newUser();
      const stranger = realm.newUser();
      const before = await realm.tokens("sign-up", user);
      const forgot = async (email: string, page = reset_uri) => {
        const { id } = await realm.start();
        const response = await realm.step(id, "password/forgot", { email, reset_uri: page });
        const { transaction_id, ...body } = await response.json();
        expect(transaction_id).toBeTruthy();
        expect(transaction_id).not.toBe(id);
        return { status: response.status(), body };
      };
      expect(await forgot(user.email, "https://foreign.example.test/reset-password")).toMatchObject(
        { status: 400, body: { error: "invalid_request" } },
      );
      const unknown = await forgot(stranger.email);
      expect(unknown).toEqual({ status: 200, body: { status: "reset_link_sent" } });
      expect(await forgot(user.email)).toEqual(unknown);

      // The foreign page and the unknown email sent nothing.
      const link = await realm.link(user.email, 1);
      expect(realm.messages(stranger.email)).toHaveLength(0);
      const opened = await httpRequest(
        request,
        link.href,
        `${API}/headless/v1/password/reset-link`,
      );
      expect(opened.status()).toBe(303);
      const page = new URL(opened.headers().location!);
      expect(page.origin + page.pathname).toBe(reset_uri);
      expect(page.searchParams.get("error")).toBeNull();
      const token = page.searchParams.get("token");
      expect(Boolean(token)).toBe(true);

      const reset = (password: string) =>
        realm.post("/headless/v1/password/reset", { token, password });
      const { password } = realm.newUser();
      const changed = await reset(password);
      expect(changed.status()).toBe(200);
      expect(await changed.json()).toEqual({ status: "password_reset" });
      expect((await realm.refresh(before.refresh_token)).status()).toBe(400);
      expect((await realm.userInfo(before.access_token)).status()).toBe(401);

      const other = realm.newUser().password;
      const repeated = await reset(other);
      expect(repeated.status()).toBe(400);
      expect((await repeated.json()).error).toBe("invalid_grant");
      for (const rejected of [other, user.password]) {
        const { id } = await realm.start();
        const denied = await realm.step(id, "password/sign-in", {
          email: user.email,
          password: rejected,
        });
        expect(denied.status()).toBe(400);
        expect((await denied.json()).error).toBe("invalid_grant");
      }
      const signedIn = await realm.authenticate("sign-in", { email: user.email, password });
      expect(Boolean(signedIn.code)).toBe(true);
    } finally {
      await smtp.close();
    }
  },
);

zaytraTest(
  {
    sc: ["SC-k4i7", "SC-k4ht", "SC-k4u2"],
    surfaces: [
      "GET /auth/applications/{applicationId}/headless/v1/configuration",
      "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/email-otp/send",
      "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/email-otp/verify",
      "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/password/sign-in",
    ],
    aspects: ["happy-path", "recovery"],
    title: "an email code signs in, and the settings follow the availability of the delivery",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(90_000);
    const database = endpoints.databases.business;
    const smtp = await testSmtp();
    try {
      const realm = await mailingRealm(request, endpoints, smtp, {
        authentication: { emailVerificationRequired: true },
        passwordCapabilities: [Capability.SignIn, Capability.SignUp, Capability.PasswordReset],
        methods: [{ methodId: "email_otp", enabledCapabilities: [Capability.SignIn] }],
      });
      const verify_uri = CLIENT_ORIGIN + "/account/verify-email";
      const [user, verified, unverified] = [realm.newUser(), realm.newUser(), realm.newUser()];
      for (const credentials of [user, verified, unverified]) {
        const { id } = await realm.start();
        const response = await realm.step(id, "password/sign-up", {
          ...credentials,
          firstName: "Ada",
          verify_uri,
        });
        expect((await response.json()).status).toBe("verification_required");
        await realm.message(credentials.email, 1);
      }

      const { id, state } = await realm.start();
      const sent = await realm.step(id, "email-otp/send", { email: user.email });
      expect(sent.status()).toBe(200);
      const challenge = await sent.json();
      expect(challenge).toMatchObject({
        status: "otp_sent",
        channel: "email",
        resend_after: expect.any(Number),
        expires_in: expect.any(Number),
      });
      expect(challenge.transaction_id).not.toBe(id);
      const otp = (await realm.message(user.email, 2)).match(
        /sign-in code for .+ is (\d{6})/u,
      )?.[1];
      expect(Boolean(otp)).toBe(true);
      const signedIn = await realm.step(challenge.transaction_id, "email-otp/verify", {
        email: user.email,
        otp,
      });
      const completed = await signedIn.json();
      expect(completed).toMatchObject({ status: "completed", state, iss: realm.issuer });
      expect(Boolean(completed.code)).toBe(true);
      expect(await isEmailVerified(database, user.email)).toBe(true);
      // The password was set before anyone proved the address.
      const earlier = await realm.step((await realm.start()).id, "password/sign-in", {
        ...user,
        verify_uri,
      });
      expect(earlier.status()).toBe(400);
      expect((await earlier.json()).error).toBe("invalid_grant");
      const owners = await query(
        database,
        `SELECT p.first_name,(SELECT count(*)::int FROM iam.auth_account a
           WHERE a.realm_id=u.realm_id AND a.user_id=u.id) AS accounts
         FROM iam.auth_user u JOIN iam.application_user p USING (realm_id,id) WHERE u.email=$1`,
        [user.email],
      );
      expect(owners).toEqual([{ first_name: "Ada", accounts: 0 }]);

      const configuration = "/headless/v1/configuration";
      const available = await realm.get(configuration);
      expect(available.status()).toBe(200);
      expect(await available.json()).toMatchObject({
        emailVerificationRequired: true,
        methods: {
          password: { signIn: true, signUp: true, reset: true },
          emailOtp: { signIn: true },
        },
      });
      const { etag } = available.headers();
      expect(etag).toBeTruthy();
      const unchanged = await realm.get(configuration, { "if-none-match": etag! });
      expect(unchanged.status()).toBe(304);
      expect(await unchanged.text()).toBe("");

      // An inactive sender project cannot deliver messages of the realm.
      await query(database, "UPDATE iam.project SET status='inactive' WHERE id=$1", [
        realm.projectId,
      ]);
      const limited = await realm.get(configuration, { "if-none-match": etag! });
      expect(limited.status()).toBe(200);
      expect(await limited.json()).toMatchObject({
        emailVerificationRequired: true,
        methods: {
          password: { signIn: true, signUp: false, reset: false },
          emailOtp: { signIn: false },
        },
      });
      await setEmailVerified(database, verified.email);
      expect((await realm.authenticate("sign-in", verified)).result.status).toBe("completed");
      const denied = await realm.step((await realm.start()).id, "password/sign-in", unverified);
      const body = await denied.json();
      expect(body.status).not.toBe("completed");
      expect(body.code).toBeUndefined();
    } finally {
      await smtp.close();
    }
  },
);
