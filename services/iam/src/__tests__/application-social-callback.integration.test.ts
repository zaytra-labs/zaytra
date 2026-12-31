import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { seedOrganizationPolicy } from "./support/organizationPolicy.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import { createHash, randomBytes } from "node:crypto";
import { get, type IncomingMessage } from "node:http";
import { text } from "node:stream/consumers";
import Fastify from "fastify";
import { decodeJwt } from "jose";
import { accountLinkReturnCookie } from "../api/http/application-auth/headless/accountLinkReturnCookie.js";
import { applicationAuthHttpPlugin } from "../api/http/application-auth/applicationAuthHttpPlugin.js";
import type { ApplicationAuthRuntime } from "../auth/AuthRealmFactory.js";
import { testMail, testRealmFactory } from "./support/realmFactory.js";
import { ApplicationAuthLiveStateInvalidationBus } from "../events/application-auth/index.js";
import { createDatabase, iamTransactions } from "../infrastructure/db/database.js";
import type { Kernel } from "../kernel/Kernel.js";
import { ApplicationAuthAdminMutationRepository } from "../repositories/ApplicationAuthAdminMutationRepository.js";
import { ApplicationAuthConfigurationRepository } from "../repositories/ApplicationAuthConfigurationRepository.js";
import { ApplicationAuthorizationContextRepository } from "../repositories/ApplicationAuthorizationContextRepository.js";
import { ApplicationOAuthClientRepository } from "../repositories/ApplicationOAuthClientRepository.js";
import { consoleLogger } from "@zaytra/service-runtime";
import {
  ApplicationAuthAuditService,
  type ApplicationAuthAuditEvent,
} from "../services/ApplicationAuthAuditService.js";
import {
  ApplicationAuthKeyring,
  EnvironmentApplicationAuthRootKeyProvider,
} from "../services/ApplicationAuthKeyring.js";
import {
  ApplicationAuthRateLimiter,
  InMemoryApplicationAuthRateLimitAdapter,
} from "../services/ApplicationAuthRateLimiter.js";
import { ApplicationAuthSecretService } from "../services/ApplicationAuthSecretService.js";
import { OAuthClientSecretCodec } from "../services/OAuthClientSecretCodec.js";
import { bootstrapPlatform } from "../auth/platformBootstrap.js";
import { auditReceiver } from "./support/auditReceiver.js";
import { BrokerApplicationAuthAuditAdapter } from "../infrastructure/audit/BrokerApplicationAuthAuditAdapter.js";
import { platformSettings, realmDatabase, type RealmDatabase } from "./support/realmDatabase.js";
import { oauth, realmHttp, type AuthServer, type Client } from "./support/realmHttp.js";

const databaseUrl = process.env.IAM_REALM_TEST_DATABASE_URL;
const integration = databaseUrl ? describe : describe.skip;
const random = () => randomBytes(32).toString("base64url");
const publicBaseUrl = "https://iam.example.test";
const origin = "https://client.example.test";
const redirectUri = origin + "/callback";
const verifyUri = origin + "/account/verify?lang=en";
const email = "social@example.test";

integration("Headless social callbacks with Better Auth and PostgreSQL", () => {
  const app = Fastify();
  const clientId = random();
  const secret = random();
  const callbacks: Array<
    Pick<ApplicationAuthAuditEvent, "outcome" | "reasonCategory"> & { provider?: string }
  > = [];
  const notifications: string[] = [];
  let profile = { id: "facebook-user", email, emailVerified: false };
  let fixture: RealmDatabase;
  let receiver: Awaited<ReturnType<typeof auditReceiver>>;
  let contexts: ApplicationAuthorizationContextRepository;
  let server: string;
  let runtime: ApplicationAuthRuntime;
  let closeFactory: (() => void) | undefined;

  beforeAll(async () => {
    fixture = await realmDatabase(databaseUrl!);
    const db = createDatabase(fixture.pool);
    await bootstrapPlatform(db, platformSettings());
    receiver = await auditReceiver(fixture.pool);
    const writer = new BrokerApplicationAuthAuditAdapter(receiver, db, "test");
    const manager = iamTransactions(db);
    const keyring = new ApplicationAuthKeyring(
      new EnvironmentApplicationAuthRootKeyProvider({
        activeVersion: 1,
        keys: new Map([[1, randomBytes(32)]]),
      }),
    );
    const secrets = new ApplicationAuthSecretService(keyring);
    const liveStateInvalidation = new ApplicationAuthLiveStateInvalidationBus();
    const configs = new ApplicationAuthConfigurationRepository(
      db,
      manager,
      keyring,
      liveStateInvalidation,
    );
    const [{ id: organizationId, application_id: applicationId }] = (
      await fixture.pool.query(
        "INSERT INTO iam.organization(name,display_name) VALUES('social','Social') RETURNING id, uuidv7() AS application_id",
      )
    ).rows;
    await seedOrganizationPolicy(db, organizationId);
    await new ApplicationAuthAdminMutationRepository(db, manager, keyring).createApplication({
      organizationId,
      applicationId,
      name: "social",
      displayName: "Social",
      managementMode: "service",
      applicationAuth: {
        origin,
        redirectUri,
        defaultLocale: "en",
        emailVerificationRequired: false,
        clientId,
        accountScopes: ["account.connections.write"],
        clientSecretHash: new OAuthClientSecretCodec().hash(secret),
        actorId: "fixture",
      },
    });
    await configs.upsertDeliveryProfile(applicationId, {
      transportProfile: "test",
      senderIdentity: "mail@example.test",
      emailVerificationTemplateId: "verify",
      passwordResetTemplateId: "reset",
      emailOtpSignInTemplateId: "otp",
      updatedBy: "fixture",
    });
    await configs.upsertProvider(applicationId, {
      provider: "facebook",
      enabled: true,
      clientId: "test-app",
      clientSecret: random(),
      scopes: ["email", "public_profile"],
      updatedBy: "fixture",
    });
    await configs.update(applicationId, {
      passwordSignInEnabled: true,
      passwordSignUpEnabled: true,
      emailVerificationRequired: true,
    });

    const factory = testRealmFactory(db, {
      keyring,
      secrets,
      configurations: configs,
      publicBaseUrl,
      liveStateInvalidation,
      delivery: testMail(async (recipient, link) => {
        if (recipient === email) {
          notifications.push(link);
        }
      }),
    });
    closeFactory = () => factory.close();
    contexts = new ApplicationAuthorizationContextRepository(db, manager);
    const kernel = {
      repository: {
        applicationAuthConfiguration: configs,
        applicationOAuthClient: new ApplicationOAuthClientRepository(db, manager),
        applicationAuthorizationContext: contexts,
      },
      authRealms: factory,
      applicationAuthSecrets: secrets,
      applicationAuthRateLimiter: new ApplicationAuthRateLimiter(
        new InMemoryApplicationAuthRateLimitAdapter(),
      ),
      applicationAuthAudit: new ApplicationAuthAuditService(secrets, consoleLogger, {
        assertReady: () => writer.assertReady(),
        async append(event, tx) {
          await writer.append(event, tx);
          if (event.action === "provider_callback" && event.phase === "result") {
            callbacks.push({
              provider: event.safeDiff.provider,
              outcome: event.outcome,
              reasonCategory: event.reasonCategory,
            });
          }
        },
      }),
    } as unknown as Kernel;
    await app.register(applicationAuthHttpPlugin, { kernel, publicBaseUrl });
    server = await app.listen({ host: "127.0.0.1", port: 0 });
    runtime = await factory.resolve({ kind: "application", applicationId });
    // Keep the real provider state, cookies, account creation and notification delivery.
    const provider = (await runtime.auth.$context).socialProviders.find(
      (p) => p.id === "facebook",
    )!;
    provider.validateAuthorizationCode = async () => ({
      accessToken: random(),
      scopes: ["email", "public_profile"],
    });
    provider.getUserInfo = async () => ({
      user: { name: "Example", ...profile },
      data: { id: profile.id, name: "Example", email: profile.email },
    });
  });
  beforeEach(() => {
    callbacks.length = 0;
    notifications.length = 0;
    profile = { id: "facebook-user", email, emailVerified: false };
  });
  afterAll(async () => {
    closeFactory?.();
    await app.close();
    await receiver?.close();
    await fixture?.close();
  });

  async function navigate(url: URL, cookie?: string) {
    // Node fetch overrides Sec-Fetch-Mode, so send the navigation with the HTTP client.
    const response = await new Promise<IncomingMessage>((resolve, reject) => {
      get(
        server + url.pathname + url.search,
        {
          headers: {
            accept: "text/html",
            "sec-fetch-mode": "navigate",
            ...(cookie ? { cookie } : {}),
          },
        },
        resolve,
      ).on("error", reject);
    });
    return {
      headers: response.headers,
      statusCode: response.statusCode,
      body: await text(response),
    };
  }
  async function start(verify_uri?: string) {
    const headers = {
      "content-type": "application/json",
      authorization: "Basic " + Buffer.from(clientId + ":" + secret).toString("base64"),
      "zaytra-end-user-ip": "203.0.113.10",
    };
    const path = new URL(runtime.issuer).pathname + "/headless/v1/transactions";
    const state = random();
    const created = await fetch(server + path, {
      method: "POST",
      headers,
      body: JSON.stringify({
        resource: runtime.resource,
        redirect_uri: redirectUri,
        scope: "openid profile email offline_access",
        state,
        nonce: random(),
        code_challenge: createHash("sha256").update(random()).digest("base64url"),
        code_challenge_method: "S256",
      }),
    });
    expect(created.status).toBe(201);
    const { transaction_id: id } = (await created.json()) as { transaction_id: string };
    const response = await fetch(server + path + "/" + id + "/social/start", {
      method: "POST",
      headers,
      body: JSON.stringify({ provider: "facebook", verify_uri }),
    });
    const body = (await response.json()) as { url: string; transaction_id: string };
    return { response, body, id, state };
  }
  async function launch() {
    const { response, body, state } = await start(verifyUri);
    expect(response.status).toBe(200);
    const launched = await navigate(new URL(body.url));
    expect(launched.statusCode).toBe(303);
    const provider = new URL(launched.headers.location!);
    const cookie = launched.headers["set-cookie"]!.map((c) => c.split(";")[0]).join("; ");
    const callback = new URL(provider.searchParams.get("redirect_uri")!);
    callback.searchParams.set("state", provider.searchParams.get("state")!);
    return { callback, cookie, state };
  }

  it("SC-s7au SC-k4hg records a consumed social ticket as expired without entering the provider", async () => {
    const { response, body } = await start(verifyUri);
    expect(response.status).toBe(200);
    const url = new URL(body.url);
    expect((await navigate(url)).statusCode).toBe(303);
    const replay = await navigate(url);
    expect(replay.statusCode).toBe(400);
    expect(replay.headers.location).toBeUndefined();
    expect(JSON.parse(replay.body).error).toBe("transaction_expired");
    const result = await fixture.pool.query(
      "SELECT reason, provider_entered FROM audit.iam_security_attempts WHERE realm_id=$1 AND action='social_launch' ORDER BY started_at DESC LIMIT 1",
      [runtime.realm.id],
    );
    expect(result.rows).toEqual([{ reason: "transaction_expired", provider_entered: false }]);
  });

  it.each([undefined, "https://other.example.test/verify"])(
    "requires a same-origin verification page before issuing a launch ticket (%s)",
    async (page) => {
      const { response, body, id } = await start(page);
      expect(response.status).toBe(400);
      expect(body).toMatchObject({ error: "invalid_request", transaction_id: expect.any(String) });
      expect(body.transaction_id).not.toBe(id);
      expect(notifications).toHaveLength(0);
    },
  );

  it("SC-ia2k sends a signed verification link for a new unverified Facebook email and waits for verification before issuing a code", async () => {
    const { callback, cookie, state } = await launch();
    callback.searchParams.set("code", "test-provider-code");
    const result = await navigate(callback, cookie);
    const failure = new URL(result.headers.location!);
    expect(failure.searchParams.get("error")).toBe("email_not_verified");
    const bounced = await navigate(failure);
    const client = new URL(bounced.headers.location!);
    expect(client.origin + client.pathname).toBe(redirectUri);
    expect(client.searchParams.get("state")).toBe(state);
    expect(client.searchParams.has("code")).toBe(false);
    expect(callbacks).toEqual([
      expect.objectContaining({ provider: "facebook", outcome: "failure" }),
    ]);
    expect(notifications).toHaveLength(1);
    const link = new URL(notifications[0]!);
    expect(link.origin + link.pathname).toBe(
      runtime.issuer + "/headless/v1/email-verification/link",
    );
    const { internalAdapter } = await runtime.auth.$context;
    expect((await internalAdapter.findUserByEmail(email))?.user.emailVerified).toBe(false);
    const verified = await navigate(link);
    expect(verified.statusCode).toBe(303);
    expect(verified.headers.location).toBe(verifyUri + "&email_verified=true");
    expect((await internalAdapter.findUserByEmail(email))?.user.emailVerified).toBe(true);
    expect((await navigate(link)).headers.location).toBe(verifyUri + "&error=invalid_token");
    const next = await launch();
    next.callback.searchParams.set("code", "second-provider-code");
    const completed = await navigate(next.callback, next.cookie);
    const redirect = new URL(completed.headers.location!);
    expect(redirect.origin + redirect.pathname).toBe(redirectUri);
    expect(redirect.searchParams.get("code")).toBeTruthy();
    expect(redirect.searchParams.get("state")).toBe(next.state);
  });

  it.each(["cookie", "state", "unknown state"])(
    "SC-k4w9 audits invalid provider state once and returns JSON without a redirect (%s)",
    async (missing) => {
      const { callback, cookie } = await launch();
      if (missing === "state") {
        callback.searchParams.delete("state");
      }
      if (missing === "unknown state") {
        callback.searchParams.set("state", random());
      }
      callback.searchParams.set("error", "access_denied");
      const result = await navigate(callback, missing === "cookie" ? undefined : cookie);
      expect(result.statusCode).toBe(400);
      expect(result.headers["content-type"]).toContain("application/json");
      expect(result.headers.location).toBeUndefined();
      expect(JSON.parse(result.body)).toMatchObject({ error: "invalid_request" });
      expect(callbacks).toEqual([
        expect.objectContaining({
          provider: "facebook",
          outcome: "failure",
          reasonCategory: "callback_state_invalid",
        }),
      ]);
    },
  );

  it("SC-k4jr retains the original failure audit when the account link return ticket is available", async () => {
    const { internalAdapter } = await runtime.auth.$context;
    const user = await internalAdapter.createUser(
      {
        name: "Account",
        email: "linked@example.test",
        emailVerified: true,
      },
      { method: "email-password" },
    );
    const session = await internalAdapter.createSession(user.id);
    const returnUri = origin + "/connections";
    const {
      rows: [grant],
    } = await fixture.pool.query(
      "INSERT INTO iam.oauth_grant(realm_id, client_id,user_id,session_id,authorization_code_id,resources,scopes,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,now()+interval '10 minutes') RETURNING id",
      [
        runtime.realm.id,
        clientId,
        user.id,
        session.id,
        random(),
        [runtime.resource],
        ["openid", "account.connections.write"],
      ],
    );
    const reference = await contexts.createAccountTicket(runtime.realm, {
      grantId: grant.id,
      tokenExpiresAt: fromEpochMilliseconds(Date.now() + 60_000),
      clientId,
      userId: user.id,
      sessionId: session.id,
      kind: "return",
      provider: "facebook",
      returnUri,
      ttlSeconds: 60,
    });
    const cookie = accountLinkReturnCookie(runtime, reference).split(";")[0]!;
    const callback = new URL(runtime.issuer + "/callback/facebook?error=access_denied");
    const result = await navigate(callback, cookie);
    expect(result.statusCode).toBe(302);
    expect(callbacks).toEqual([
      expect.objectContaining({ outcome: "failure", reasonCategory: "callback_state_invalid" }),
    ]);
    const returned = await navigate(new URL(result.headers.location!));
    expect(returned.statusCode).toBe(303);
    expect(returned.headers.location).toBe(
      returnUri + "?provider=facebook&connection_error=linking_failed",
    );
  });

  it("SC-k4i1 refuses a social sign-in for an email registered with a password", async () => {
    const { internalAdapter, password } = await runtime.auth.$context;
    const taken = "password-owner@example.test";
    const user = await internalAdapter.createUser(
      { name: "Owner", email: taken, emailVerified: true },
      { method: "email-password" },
    );
    await internalAdapter.linkAccount({
      userId: user.id,
      providerId: "credential",
      accountId: user.id,
      password: await password.hash(random()),
    });
    const accounts = () =>
      fixture.pool.query("SELECT provider_id FROM iam.auth_account WHERE user_id=$1", [user.id]);
    for (const emailVerified of [false, true]) {
      profile = { id: "facebook-stranger", email: taken, emailVerified };
      const { callback, cookie, state } = await launch();
      callback.searchParams.set("code", "taken-email-code");
      const result = await navigate(callback, cookie);
      expect(result.statusCode).toBe(302);
      const returned = await navigate(new URL(result.headers.location!, runtime.issuer));
      expect(returned.statusCode).toBe(303);
      const client = new URL(returned.headers.location!);
      expect(client.origin + client.pathname).toBe(redirectUri);
      expect(Object.fromEntries(client.searchParams)).toEqual({
        error: "account_not_linked",
        state,
        iss: runtime.issuer,
      });
      expect((await accounts()).rows).toEqual([{ provider_id: "credential" }]);
      const sessions = await fixture.pool.query(
        "SELECT id FROM iam.auth_session WHERE user_id=$1",
        [user.id],
      );
      expect(sessions.rows).toEqual([]);
    }
  });

  it("SC-k4hh returns a legitimate provider cancellation to the registered callback", async () => {
    const { callback, cookie, state } = await launch();
    callback.searchParams.set("error", "access_denied");
    const result = await navigate(callback, cookie);
    expect(result.statusCode).toBe(302);
    expect(callbacks).toEqual([
      expect.objectContaining({ outcome: "failure", reasonCategory: "provider_error" }),
    ]);
    const returned = await navigate(new URL(result.headers.location!, runtime.issuer));
    expect(returned.statusCode).toBe(303);
    const client = new URL(returned.headers.location!);
    expect(client.origin + client.pathname).toBe(redirectUri);
    expect(Object.fromEntries(client.searchParams)).toEqual({
      error: "access_denied",
      state,
      iss: runtime.issuer,
    });
  });
});

integration("Linking a social account of an application user in PostgreSQL", () => {
  let fixture: RealmDatabase;
  let auth: AuthServer;
  let client: Client;
  let profile: { id: string; email: string };
  const returnUri = () => new URL("/account", client.redirect).href;

  beforeAll(async () => {
    fixture = await realmDatabase(databaseUrl!);
    auth = await realmHttp(fixture);
    client = await auth.provision();
    const applicationId = client.base.split("/").at(-1)!;
    await new ApplicationAuthConfigurationRepository(
      fixture.db,
      iamTransactions(fixture.db),
      auth.kernel.applicationAuthKeyring,
      new ApplicationAuthLiveStateInvalidationBus(),
    ).upsertProvider(applicationId, {
      provider: "google",
      enabled: true,
      clientId: "test-app",
      clientSecret: random(),
      scopes: ["openid", "email", "profile"],
      updatedBy: "fixture",
    });
    const linked = await auth.kernel.authRealms.resolve({ kind: "application", applicationId });
    // Only the calls to Google are replaced. State, cookies, tickets and storage are real.
    const provider = (await linked.auth.$context).socialProviders.find(
      ({ id }) => id === "google",
    )!;
    provider.validateAuthorizationCode = async () => ({
      accessToken: random(),
      scopes: ["openid", "email", "profile"],
    });
    provider.getUserInfo = async () => ({
      user: { id: profile.id, name: "Example", email: profile.email, emailVerified: true },
      data: { sub: profile.id, name: "Example", email: profile.email },
    });
  });
  afterAll(async () => {
    await auth?.close();
    await fixture?.close();
  });

  async function account(email: string, verified = true) {
    const api = oauth(auth.app, client);
    const password = random();
    const { sub } = decodeJwt((await api.signIn(email, password, true)).access_token);
    await fixture.pool.query("UPDATE iam.auth_user SET email_verified=$2 WHERE id=$1", [
      sub,
      verified,
    ]);
    const { access_token } = await api.signIn(email, password);
    const link = () =>
      api.headless(
        "/account/connections/link",
        { provider: "google", return_uri: returnUri() },
        access_token,
      );
    const google = async () => {
      const response = await api.headless("/account/connections", undefined, access_token);
      return response
        .json<{ providers: { provider: string; status: string }[] }>()
        .providers.find(({ provider }) => provider === "google")!.status;
    };
    const stored = async () =>
      (
        await fixture.pool.query(
          "SELECT provider_id,account_id FROM iam.auth_account WHERE user_id=$1 ORDER BY provider_id",
          [sub],
        )
      ).rows;
    return { link, google, stored };
  }
  const visit = (target: string, cookie?: string) => {
    const { pathname, search } = new URL(target, publicBaseUrl);
    return auth.app.send({
      method: "GET",
      url: pathname + search,
      headers: { accept: "text/html", ...(cookie ? { cookie } : {}) },
    });
  };
  /** Opens a link URL, signs in at the provider and follows the return to the client page. */
  async function complete(url: string) {
    const launched = await visit(url);
    expect(launched.statusCode).toBe(303);
    const provider = new URL(launched.headers.location!);
    expect(provider.origin).toBe("https://accounts.google.com");
    const cookies = launched.headers["set-cookie"]!.map((value) => value.split(";")[0]);
    expect(cookies.some((value) => value!.includes("session_token"))).toBe(false);
    const callback = new URL(provider.searchParams.get("redirect_uri")!);
    callback.searchParams.set("state", provider.searchParams.get("state")!);
    callback.searchParams.set("code", "test-provider-code");
    const returned = await visit(callback.href, cookies.join("; "));
    expect(returned.statusCode).toBe(302);
    const finished = await visit(returned.headers.location!);
    expect(finished.statusCode).toBe(303);
    return finished.headers.location;
  }

  it("SC-k4jg SC-k4jh links Google once and refuses to reopen the launch link", async () => {
    const email = "link-owner@example.test";
    const owner = await account(email);
    expect(await owner.google()).toBe("not_connected");
    const { url } = (await owner.link()).json();
    profile = { id: "google-owner", email };
    expect(await complete(url)).toBe(returnUri() + "?provider=google&connection=linked");
    expect(await owner.google()).toBe("connected");
    const linked = await owner.stored();
    expect(linked).toEqual([
      expect.objectContaining({ provider_id: "credential" }),
      { provider_id: "google", account_id: "google-owner" },
    ]);

    profile = { id: "google-attacker", email };
    const replay = await visit(url);
    expect(replay.statusCode).toBe(400);
    expect(replay.headers.location).toBeUndefined();
    expect(replay.headers["set-cookie"]).toBeUndefined();
    expect(await owner.stored()).toEqual(linked);
  });

  it("SC-k4ji reports a Google account that another user already linked", async () => {
    const first = await account("conflict-first@example.test");
    profile = { id: "google-shared", email: "conflict-first@example.test" };
    await complete((await first.link()).json().url);
    const second = await account("conflict-second@example.test");
    const before = [await first.stored(), await second.stored()];
    profile = { id: "google-shared", email: "conflict-second@example.test" };
    expect(await complete((await second.link()).json().url)).toBe(
      returnUri() + "?provider=google&connection_error=account_conflict",
    );
    expect([await first.stored(), await second.stored()]).toEqual(before);
    expect(await second.google()).toBe("not_connected");
  });

  it("SC-k4js issues no launch link to a user without a verified email", async () => {
    const attacker = await account("unverified-link@example.test", false);
    const before = await attacker.stored();
    const refused = await attacker.link();
    expect(refused.statusCode).toBe(403);
    expect(refused.json().error).toBe("verification_required");
    expect(refused.json()).not.toHaveProperty("url");
    const tickets = await fixture.pool.query(
      "SELECT count(*)::int AS count FROM iam.auth_headless_account_ticket t JOIN iam.auth_user u ON u.id=t.user_id WHERE u.email=$1",
      ["unverified-link@example.test"],
    );
    expect(tickets.rows).toEqual([{ count: 0 }]);
    expect(await attacker.stored()).toEqual(before);
  });
});
