import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { consoleLogger } from "@zaytra/service-runtime";
import { auditReceiver } from "./support/auditReceiver.js";
import { ApplicationAuthAuditService } from "../services/ApplicationAuthAuditService.js";
import { BrokerApplicationAuthAuditAdapter } from "../infrastructure/audit/BrokerApplicationAuthAuditAdapter.js";
import { seedOrganizationPolicy } from "./support/organizationPolicy.js";
import { RedisApplicationAuthRateLimitAdapter } from "../services/RedisApplicationAuthRateLimitAdapter.js";
import {
  ApplicationAuthRateLimiter,
  InMemoryApplicationAuthRateLimitAdapter,
} from "../services/ApplicationAuthRateLimiter.js";
import { testMail } from "./support/realmFactory.js";
import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { decodeJwt, decodeProtectedHeader } from "jose";
import { symmetricDecrypt, symmetricEncrypt, makeSignature } from "better-auth/crypto";
import { runWithRequestState, runWithTransaction } from "@better-auth/core/context";
import { listConnections, unlinkConnection } from "../auth/socialOperations.js";
import Fastify from "fastify";
import { ApplicationTokenValidationService } from "../services/ApplicationTokenValidationService.js";
import { platformEmailPlugin } from "../api/http/platformEmail.js";
import type { Kernel } from "../kernel/Kernel.js";
import { testRealmFactory, testKeyring } from "./support/realmFactory.js";
import { bootstrapPlatform, ADMIN_CLIENT_ID, ADMIN_RESOURCE } from "../auth/platformBootstrap.js";
import {
  RealmChangedError,
  type AuthRealmFactory,
  type ApplicationAuthRuntime,
  type AuthRealmRuntime,
} from "../auth/AuthRealmFactory.js";
import { createDatabase, iamTransactions } from "../infrastructure/db/database.js";
import { ApplicationAuthLiveStateInvalidationBus } from "../events/application-auth/index.js";
import { ApplicationAuthConfigurationRepository } from "../repositories/ApplicationAuthConfigurationRepository.js";
import { ApplicationOAuthClientAuthenticator } from "../services/ApplicationOAuthClientAuthenticator.js";
import { callAuthProvider } from "../auth/AuthOperations.js";
import { tokenKey } from "../auth/tokenKey.js";
import { ApplicationOAuthClientRepository } from "../repositories/ApplicationOAuthClientRepository.js";
import { ApplicationAuthorizationContextRepository } from "../repositories/ApplicationAuthorizationContextRepository.js";
import { ApplicationAuthorizationContextService } from "../api/http/application-auth/headless/ApplicationAuthorizationContextService.js";
import { ApplicationTokenValidationRepository } from "../repositories/ApplicationTokenValidationRepository.js";
import { UserRepository } from "../repositories/user/UserRepository.js";
import { authPayloadContext } from "../services/ApplicationAuthKeyring.js";
import { ApplicationAuthSecretService } from "../services/ApplicationAuthSecretService.js";
import { OAuthClientSecretCodec } from "../services/OAuthClientSecretCodec.js";
import type { ApplicationUserProjectionChangedInput } from "../services/ApplicationUserLifecyclePort.js";
import { PlatformEmailVerification } from "../services/PlatformEmailVerification.js";
import { platformSettings, realmDatabase, type RealmDatabase } from "./support/realmDatabase.js";

const url = process.env.IAM_REALM_TEST_DATABASE_URL;
const integration = url ? describe : describe.skip;
const random = () => randomBytes(32).toString("base64url");
const digest = (value: string) => createHash("sha256").update(value).digest("base64url");
const keyring = testKeyring();
const secrets = new ApplicationAuthSecretService(keyring);
const publicBaseUrl = "https://iam.example.test";
const redirectUri = "https://client.example.test/callback";
const email = "registered@example.test";
const password = random();
const clientId = random();
const secret = random();

integration("Better Auth with real IAM storage", () => {
  let fixture: RealmDatabase;
  let receiver: Awaited<ReturnType<typeof auditReceiver>>;
  let applicationAuthAudit: ApplicationAuthAuditService;
  let runtime: ApplicationAuthRuntime;
  let clients: ApplicationOAuthClientRepository;
  let contexts: ApplicationAuthorizationContextRepository;
  let tokens: ApplicationTokenValidationRepository;
  const settings = platformSettings();
  let factory: AuthRealmFactory;
  let platformRuntime: AuthRealmRuntime;
  let configurations: ApplicationAuthConfigurationRepository;
  let resetToken = "";
  let emailCode = "";
  let phoneCode = "";
  const committedSessions = new Set<string>();
  const updates: ApplicationUserProjectionChangedInput[] = [];
  const completed: Array<{
    applicationId: string;
    organizationId: string;
    applicationUserId: string;
    sessionId: string;
  }> = [];
  const liveStateInvalidation = new ApplicationAuthLiveStateInvalidationBus();
  const invalidated = new Set<string>();
  beforeAll(async () => {
    liveStateInvalidation.subscribe((event) => {
      if (event.kind === "token_family" && event.tokenFamilyId) {
        invalidated.add(event.tokenFamilyId);
      }
    });
    fixture = await realmDatabase(url!);
    receiver = await auditReceiver(fixture.pool);
    applicationAuthAudit = new ApplicationAuthAuditService(
      secrets,
      consoleLogger,
      new BrokerApplicationAuthAuditAdapter(receiver, fixture.db, "test"),
    );
    const db = createDatabase(fixture.pool);
    const manager = iamTransactions(db);
    const platformId = await bootstrapPlatform(db, settings);
    expect(await bootstrapPlatform(fixture.second, settings)).toBe(platformId);
    clients = new ApplicationOAuthClientRepository(db, manager);
    contexts = new ApplicationAuthorizationContextRepository(db, manager);
    tokens = new ApplicationTokenValidationRepository(db, manager);
    const configs = new ApplicationAuthConfigurationRepository(
      db,
      manager,
      keyring,
      liveStateInvalidation,
    );
    configurations = configs;
    const [{ id: organizationId }] = (
      await fixture.pool.query(
        "INSERT INTO iam.organization(name,display_name) VALUES('issuer','Issuer') RETURNING id",
      )
    ).rows;
    await seedOrganizationPolicy(db, organizationId);
    const {
      application: { id: applicationId },
    } = await configs.provisionApplication({
      organizationId,
      name: "client",
      displayName: "Client",
      configuration: {
        registrationMode: "open",
        passwordSignInEnabled: true,
        passwordSignUpEnabled: true,
        passwordResetEnabled: true,
        emailOtpSignInEnabled: true,
        phoneOtpSignInEnabled: true,
        phoneOtpSignUpEnabled: true,
        emailVerificationRequired: false,
      },
    });
    await configs.addOrigin(applicationId, publicBaseUrl, { allowInsecureLocalhost: false });
    await configs.upsertDeliveryProfile(applicationId, {
      transportProfile: "fixture",
      senderIdentity: "sender@example.test",
      emailVerificationTemplateId: "verify",
      passwordResetTemplateId: "reset",
      emailOtpSignInTemplateId: "otp",
      updatedBy: "fixture",
    });
    await configs.enableRealm(applicationId);
    factory = testRealmFactory(db, {
      keyring,
      secrets,
      configurations: configs,
      delivery: {
        available: async (realm) => realm.kind === "application",
        async enqueue(_tx, request) {
          if (request.purpose === "email_otp") {
            emailCode = request.secret;
          }
          if (request.purpose === "phone_otp") {
            phoneCode = request.secret;
          }
          if (request.purpose === "recovery") {
            resetToken = new URL(request.secret).searchParams.get("token")!;
          }
        },
      },
      publicBaseUrl,
      liveStateInvalidation,
      applicationUserLifecycle: {
        provisioningRequired: async () => {},
        projectionChanged: async (event) => {
          updates.push(event);
        },
        statusChanged: async () => {},
        registrationCompleted: async (event) => {
          const { rowCount } = await fixture.pool.query(
            "SELECT 1 FROM iam.auth_session s JOIN iam.application_user p ON (s.realm_id,s.user_id)=(p.realm_id,p.id) WHERE s.id=$1 AND s.user_id=$2",
            [event.sessionId, event.applicationUserId],
          );
          if (rowCount === 1) {
            committedSessions.add(event.sessionId);
          }
          completed.push(event);
        },
      },
    });
    platformRuntime = await factory.resolve({ kind: "platform" });
    runtime = await factory.resolve({ kind: "application", applicationId });
    await clients.createManaged({
      applicationId,
      resource: runtime.resource,
      clientId,
      clientSecretHash: new OAuthClientSecretCodec().hash(secret),
      clientType: "confidential",
      skipConsent: true,
      environment: "production",
      name: "Web",
      redirectUris: [redirectUri],
      actorId: "fixture",
    });
    await runtime.auth.api.signUpEmail({ body: { email, password, name: "Application User" } });
  });
  afterAll(async () => {
    factory?.close();
    await receiver?.close();
    await fixture?.close();
  });

  it("signs a platform user in before onboarding and joins the correct account and session", async () => {
    const db = fixture.db;
    const manager = iamTransactions(db);
    const auth = platformRuntime.auth;
    const users = new UserRepository(db, manager);
    const signup = await auth.api.signUpEmail({ body: { email, password, name: "" } });
    const id = signup.user.id;
    expect(await users.findById(id)).toMatchObject({
      name: "",
      email,
      emailVerified: false,
    });
    const replica = await testRealmFactory(fixture.second, { keyring }).resolve({
      kind: "platform",
    });
    const login = await exchange(await authorize(true, replica, email), replica);
    expect(login.status).toBe(200);
    const validate = new ApplicationTokenValidationService(
      tokens,
      liveStateInvalidation,
      publicBaseUrl,
      platformRuntime.realm.id,
    );
    const current = () => validate.validateAdminAccessToken(login.access_token);
    expect(await current()).toMatchObject({ status: "active", userId: id });
    const { internalAdapter } = await auth.$context;
    const account = await internalAdapter.findUserByEmail(email, { includeAccounts: true });
    expect(account?.accounts[0]?.userId).toBe(id);
    const avatar = { fileId: randomUUID(), attachmentId: randomUUID() };
    expect(
      await manager.run(() =>
        users.updateProfile(id, { firstName: "First", lastName: "Last", avatar }),
      ),
    ).toMatchObject({ name: "First Last" });
    expect(await manager.run(() => users.updateProfile(id, { firstName: "New" }))).toMatchObject({
      name: "New Last",
    });
    expect(await users.findProfileAvatar(id)).toEqual({ found: true, avatar });
    await manager.run(() => users.updateProfile(id, { avatar: null }));
    expect(await users.findProfileAvatar(id)).toEqual({ found: true, avatar: null });
    expect((await internalAdapter.findUserByEmail(email))?.user.name).toBe("New Last");
    expect(await users.setStatus(id, "blocked")).toBe(true);
    expect((await current()).status).not.toBe("active");
    expect(await users.setStatus(id, "active")).toBe(true);
    expect((await current()).status).not.toBe("active");
    expect(
      (await exchange({ grant_type: "refresh_token", refresh_token: login.refresh_token }, replica))
        .status,
    ).toBe(400);
  });

  it.each(["platform", "application"] as const)(
    "checks %s credentials separately from the enrollment minimum",
    async (kind) => {
      const target = kind === "platform" ? platformRuntime : runtime;
      const address = "credential-bounds@example.test";
      const signUp = (value: string) =>
        target.auth.api.signUpEmail({
          body: { email: address, name: "Bounds", password: value },
        });
      const signIn = (value: string) =>
        target.auth.api.signInEmail({ body: { email: address, password: value } });
      const { minLength, maxLength } = target.policy.methods.password;
      await expect(signUp("x".repeat(minLength - 1))).rejects.toThrow();
      const owner = await signUp("x".repeat(minLength));
      const ctx = await target.auth.$context;
      const store = async (value: string) =>
        ctx.internalAdapter.updatePassword(owner.user.id, await ctx.password.hash(value));
      await store("old");
      // Better Auth may project the user before loading the account and credentials.
      const lookup = ctx.internalAdapter.findUserByEmail.bind(ctx.internalAdapter);
      const projected = jest
        .spyOn(ctx.internalAdapter, "findUserByEmail")
        .mockImplementationOnce(async (loginEmail, options) => {
          await ctx.adapter.findOne({
            model: "user",
            where: [{ field: "email", value: loginEmail }],
            select: ["email"],
          });
          return lookup(loginEmail, options);
        });
      try {
        expect((await signIn("old")).user.id).toBe(owner.user.id);
        expect(projected).toHaveBeenCalled();
      } finally {
        projected.mockRestore();
      }
      const oversized = "x".repeat(maxLength + 1);
      await store(oversized);
      await expect(signIn(oversized)).rejects.toMatchObject({ statusCode: 401 });
    },
  );

  it("isolates platform verification from concurrent application grants", async () => {
    const verify = new ApplicationTokenValidationService(
      tokens,
      liveStateInvalidation,
      publicBaseUrl,
      platformRuntime.realm.id,
    );
    const local = await exchange(await authorize(true, platformRuntime, email), platformRuntime);
    const other = await exchange(await authorize());
    expect([local.status, other.status]).toEqual([200, 200]);
    const statuses = await Promise.all(
      [local, other, local, other].map(
        async (item) => (await verify.validateAdminAccessToken(item.access_token)).status,
      ),
    );
    expect(statuses.map((status) => status === "active")).toEqual([true, false, true, false]);
  });

  it("keeps a bulk write and a disjunctive count within the selected realm", async () => {
    const app = await runtime.auth.$context;
    const platform = await platformRuntime.auth.$context;
    const address = "bulk-scope@example.test";
    const body = { email: address, password, name: "Original Name" };
    const first = await runtime.auth.api.signUpEmail({ body });
    const second = await platformRuntime.auth.api.signUpEmail({ body });
    const where = [
      { field: "id", value: first.user.id },
      { field: "id", value: second.user.id, connector: "OR" as const },
    ];
    expect(await app.adapter.count({ model: "user", where })).toBe(1);
    await expect(
      app.adapter.updateMany({
        model: "user",
        where,
        update: { realmId: platformRuntime.realm.id },
      }),
    ).rejects.toThrow();
    expect(
      await app.adapter.updateMany({ model: "user", where, update: { firstName: "Changed" } }),
    ).toBe(1);
    expect((await platform.internalAdapter.findUserById(second.user.id))?.name).toBe(body.name);
    expect(await app.adapter.deleteMany({ model: "user", where })).toBe(1);
    expect(await app.internalAdapter.findUserById(first.user.id)).toBeNull();
    expect((await platform.internalAdapter.findUserById(second.user.id))?.id).toBe(second.user.id);
  });

  it("SC-au12 SC-au16 reports only the fields that a committed provider write changed", async () => {
    const { adapter, internalAdapter } = await runtime.auth.$context;
    const transactionAdapter = adapter as Parameters<typeof runWithTransaction>[0];
    const { user } = (await internalAdapter.findUserByEmail(email))!;
    const update = async (fields: Record<string, unknown>) => {
      updates.length = 0;
      await internalAdapter.updateUser(user.id, fields);
      return updates.map(({ changedFields }) => changedFields);
    };
    expect(await update({ firstName: "Grace", lastName: "Hopper" })).toEqual([
      ["firstName", "lastName"],
    ]);
    expect(await update({ firstName: "Grace", lastName: "Hopper" })).toEqual([]);
    expect(await update({ firstName: "Grace", lastName: "Murray" })).toEqual([["lastName"]]);
    const { rows } = await fixture.pool.query("SELECT updated_at FROM iam.auth_user WHERE id=$1", [
      user.id,
    ]);
    expect(updates).toEqual([
      {
        applicationId: runtime.realm.applicationId,
        organizationId: runtime.realm.organizationId,
        applicationUserId: user.id,
        changedFields: ["lastName"],
        updatedAt: rows[0].updated_at,
      },
    ]);

    updates.length = 0;
    await expect(
      runWithTransaction(transactionAdapter, async () => {
        await internalAdapter.updateUser(user.id, { firstName: "Ada" });
        expect(updates).toEqual([]);
        throw new Error("rollback the profile");
      }),
    ).rejects.toThrow("rollback the profile");
    expect(updates).toEqual([]);
    expect(await update({ firstName: "Application", lastName: "User" })).toHaveLength(1);
  });

  it("publishes lifecycle and session invalidations only for committed provider writes", async () => {
    const { adapter, internalAdapter } = await runtime.auth.$context;
    // Better Auth and the IAM workspace resolve separate copies of the same core version.
    const transactionAdapter = adapter as Parameters<typeof runWithTransaction>[0];
    const owner = await internalAdapter.findUserByEmail(email);
    const existing = await internalAdapter.createSession(owner!.user.id);
    const registrations = completed.length;
    const deleted: string[] = [];
    const stop = liveStateInvalidation.subscribe((event) => {
      if (event.kind === "session" && event.sessionId) {
        deleted.push(event.sessionId);
      }
    });
    try {
      await expect(
        runWithTransaction(transactionAdapter, async () => {
          await internalAdapter.createSession(owner!.user.id);
          await internalAdapter.deleteSession(existing.token);
          throw new Error("rollback provider writes");
        }),
      ).rejects.toThrow("rollback provider writes");
      expect(completed).toHaveLength(registrations);
      expect(deleted).toEqual([]);
      expect((await internalAdapter.findSession(existing.token))?.session.id).toBe(existing.id);
      await runWithTransaction(transactionAdapter, async () => {
        await internalAdapter.deleteSession(existing.token);
        expect(deleted).toEqual([]);
      });
      expect(deleted).toEqual([existing.id]);
      expect(await internalAdapter.findSession(existing.token)).toBeNull();
    } finally {
      stop();
    }
  });

  it("creates the application profile in a social callback and keeps a remote image out of Media", async () => {
    const { internalAdapter } = await runtime.auth.$context;
    const image = "https://images.example.test/photo.png";
    const social = await internalAdapter.createOAuthUser(
      { name: "Social User", email: "social@example.test", emailVerified: true, image },
      { providerId: "google", accountId: random() },
    );
    const profile = await fixture.pool.query(
      `SELECT u.email,p.first_name,p.last_name,a.provider_id
       FROM iam.auth_user u JOIN iam.application_user p USING (realm_id,id)
       JOIN iam.auth_account a ON a.realm_id=u.realm_id AND a.user_id=u.id
       WHERE u.id=$1`,
      [social.user.id],
    );
    expect(profile.rows).toEqual([
      {
        email: "social@example.test",
        first_name: "Social",
        last_name: "User",
        provider_id: "google",
      },
    ]);
    expect((await internalAdapter.findUserById(social.user.id))?.image).toBe(image);
  });

  it("verifies an unverified social address even when password enrollment is disabled", async () => {
    const {
      application: { id: applicationId },
    } = await configurations.provisionApplication({
      organizationId: runtime.realm.organizationId,
      name: "social",
      displayName: "Social",
      configuration: { registrationMode: "open", emailVerificationRequired: true },
    });
    await configurations.addOrigin(applicationId, publicBaseUrl, { allowInsecureLocalhost: false });
    await configurations.upsertDeliveryProfile(applicationId, {
      transportProfile: "fixture",
      senderIdentity: "sender@example.test",
      emailVerificationTemplateId: "verify",
      passwordResetTemplateId: "reset",
      emailOtpSignInTemplateId: "otp",
      updatedBy: "fixture",
    });
    await configurations.upsertProvider(applicationId, {
      provider: "facebook",
      clientId: random(),
      clientSecret: random(),
      enabled: true,
      scopes: ["email", "public_profile"],
      updatedBy: "fixture",
    });
    await configurations.enableRealm(applicationId);
    let link = "";
    const replica = testRealmFactory(fixture.second, {
      keyring,
      delivery: {
        available: async () => true,
        async enqueue(_tx, request) {
          if (request.purpose === "verify") {
            link = request.secret;
          }
        },
      },
    });
    try {
      const target = await replica.resolve({ kind: "application", applicationId });
      expect(target.policy.methods.password.signUp).toBe(false);
      expect(target.policy.emailVerificationEnabled).toBe(true);
      const ctx = await target.auth.$context;
      const provider = ctx.socialProviders.find((p) => p.id === "facebook")!;
      const user = {
        id: "social-fixture",
        email: "social@example.test",
        name: "Social User",
        emailVerified: false,
      };
      Object.assign(provider, {
        validateAuthorizationCode: async () => ({ accessToken: random() }),
        getUserInfo: async () => ({ user: { ...user }, data: { id: user.id } }),
      });
      const callbackURL = target.issuer + "/headless/v1/email-verification/link?ref=" + random();
      const login = async () => {
        const start = await target.auth.handler(
          new Request(target.issuer + "/sign-in/social", {
            method: "POST",
            headers: { origin: publicBaseUrl, "content-type": "application/json" },
            body: JSON.stringify({ provider: "facebook", callbackURL }),
          }),
        );
        expect(start.status).toBe(200);
        const { url: redirect } = (await start.json()) as { url: string };
        const state = new URL(redirect).searchParams.get("state")!;
        const cookie = start.headers
          .getSetCookie()
          .map((value) => value.split(";")[0])
          .join("; ");
        const query = new URLSearchParams({ state, code: "fixture" });
        return target.auth.handler(
          new Request(target.issuer + "/callback/facebook?" + query, { headers: { cookie } }),
        );
      };
      const first = await login();
      expect(new URL(first.headers.get("location")!, publicBaseUrl).searchParams.get("error")).toBe(
        "email_not_verified",
      );
      expect(Boolean(link)).toBe(true);
      const owner = await ctx.internalAdapter.findUserByEmail(user.email);
      expect(await ctx.internalAdapter.listSessions(owner!.user.id)).toHaveLength(0);
      const proof = new URL(link);
      proof.pathname = target.basePath + "/verify-email";
      await target.auth.proofs.verifyEmail(proof);
      const second = await login();
      expect(second.headers.get("location") === callbackURL).toBe(true);
      expect(await ctx.internalAdapter.listSessions(owner!.user.id)).toHaveLength(1);
    } finally {
      replica.close();
    }
  });

  it("serializes concurrent unlinks and never removes the last usable connection", async () => {
    const {
      application: { id: applicationId },
    } = await configurations.provisionApplication({
      organizationId: runtime.realm.organizationId,
      name: "connections",
      displayName: "Connections",
      configuration: { registrationMode: "open", emailVerificationRequired: false },
    });
    await configurations.addOrigin(applicationId, publicBaseUrl, { allowInsecureLocalhost: false });
    for (const provider of ["google", "facebook"] as const) {
      await configurations.upsertProvider(applicationId, {
        provider,
        clientId: random(),
        clientSecret: random(),
        enabled: true,
        scopes:
          provider === "google" ? ["openid", "email", "profile"] : ["email", "public_profile"],
        updatedBy: "fixture",
      });
    }
    await configurations.enableRealm(applicationId);
    const target = await factory.resolve({ kind: "application", applicationId });
    const ctx = await target.auth.$context;
    const { internalAdapter } = ctx;
    const { user } = await internalAdapter.createOAuthUser(
      { name: "Connected User", email, emailVerified: true },
      { providerId: "google", accountId: random() },
    );
    const accountId = random();
    await internalAdapter.linkAccount({ providerId: "facebook", accountId, userId: user.id });
    const other = (await runtime.auth.$context).internalAdapter;
    expect(await other.findAccountByKey({ providerId: "facebook", accountId })).toBeNull();
    const session = await internalAdapter.createSession(user.id);
    const signature = await makeSignature(session.token, ctx.secret);
    const headers = new Headers({
      origin: publicBaseUrl,
      cookie: `${ctx.authCookies.sessionToken.name}=${encodeURIComponent(session.token + "." + signature)}`,
    });
    expect(await listConnections(target, headers)).toEqual(
      expect.arrayContaining([
        { provider: "google", enabled: true, status: "connected" },
        { provider: "facebook", enabled: true, status: "connected" },
      ]),
    );
    const outcomes = await Promise.all([
      unlinkConnection(
        target,
        headers,
        "facebook",
        fromEpochMilliseconds(session.createdAt.getTime()),
      ),
      unlinkConnection(
        target,
        headers,
        "google",
        fromEpochMilliseconds(session.createdAt.getTime()),
      ),
    ]);
    expect(outcomes.toSorted()).toEqual(["last_login_method", "success"]);
    expect(
      (await listConnections(target, headers))?.filter((item) => item.status === "connected"),
    ).toHaveLength(1);
    expect(await internalAdapter.findAccounts(user.id)).toHaveLength(1);
  });

  it("holds the realm lock until a phone proof update finishes and never overwrites its replacement", async () => {
    const { adapter } = await runtime.auth.$context;
    const address = "+12025550182";
    const sent = await callAuthProvider(
      runtime,
      new Headers({ origin: publicBaseUrl }),
      "/phone-number/send-otp",
      { phoneNumber: address },
    );
    expect(sent.ok).toBe(true);
    const {
      rows: [proof],
    } = await fixture.pool.query(
      "SELECT identifier FROM iam.auth_verification WHERE realm_id=$1 AND purpose='phone_otp' AND address=$2",
      [runtime.realm.id, address],
    );
    const identifier = proof.identifier;
    expect(identifier).not.toContain(address);
    const where = [{ field: "identifier", value: identifier }];
    const guard = await fixture.pool.connect();
    try {
      await guard.query("BEGIN");
      const {
        rows: [locked],
      } = await guard.query(
        "SELECT id, pg_backend_pid() AS pid FROM iam.auth_verification WHERE realm_id=$1 AND identifier=$2 FOR UPDATE",
        [runtime.realm.id, identifier],
      );
      const mutation = adapter.update({
        model: "verification",
        where,
        update: { value: "135780:1" },
      });
      try {
        const deadline = Date.now() + 5000;
        let waiting = false;
        while (!waiting && Date.now() < deadline) {
          const { rowCount } = await fixture.pool.query(
            "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND $1=ANY(pg_blocking_pids(pid))",
            [locked.pid],
          );
          waiting = !!rowCount;
        }
        expect(waiting).toBe(true);
        await expect(
          fixture.pool.query("SELECT id FROM iam.auth_realm WHERE id=$1 FOR UPDATE NOWAIT", [
            runtime.realm.id,
          ]),
        ).rejects.toMatchObject({ code: "55P03" });
        await guard.query("DELETE FROM iam.auth_verification WHERE id=$1", [locked.id]);
        const newId = randomUUID();
        const value = keyring.encrypt(
          "918643:0",
          authPayloadContext("phone-otp", runtime.realm.id, newId),
        );
        await guard.query(
          "INSERT INTO iam.auth_verification (id,realm_id,identifier,value,purpose,address,expires_at) VALUES ($1,$2,$3,$4,'phone_otp',$5,now()+interval '5 minutes')",
          [newId, runtime.realm.id, identifier, value, address],
        );
        await guard.query("COMMIT");
        expect(await mutation).toBeNull();
      } finally {
        await guard.query("ROLLBACK");
        await mutation;
      }
      const replacement = await adapter.findOne<{ value: string }>({
        model: "verification",
        where,
      });
      expect(replacement?.value === "918643:0").toBe(true);
      const updated = await adapter.update<{ value: string }>({
        model: "verification",
        where,
        update: { value: "918643:1" },
      });
      expect(updated?.value === "918643:1").toBe(true);
      const {
        rows: [current],
      } = await fixture.pool.query(
        "SELECT id,value FROM iam.auth_verification WHERE realm_id=$1 AND identifier=$2",
        [runtime.realm.id, identifier],
      );
      expect(current.id).not.toBe(locked.id);
      expect(current.value.startsWith("iam-auth-keyring.v1.")).toBe(true);
    } finally {
      await guard.query("ROLLBACK");
      guard.release();
      await adapter.deleteMany({ model: "verification", where });
    }
  });

  it("SC-i4ph SC-p7n2 creates a phone identity, application profile and session before reporting registration", async () => {
    const phoneNumber = "+12025550129";
    const post = (path: string, data: Record<string, string>) =>
      callAuthProvider(runtime, new Headers({ origin: publicBaseUrl }), "/phone-number/" + path, {
        phoneNumber,
        ...data,
      });
    const sent = await post("send-otp", {});
    expect(sent.status).toBe(200);
    expect(phoneCode.length).toBe(6);
    const verified = await post("verify", { code: phoneCode });
    expect(verified.status).toBe(200);
    const result = await fixture.pool.query(
      `SELECT u.id,u.synthetic_email,u.phone_number_verified,p.first_name,p.last_name,s.id AS sid
       FROM iam.auth_user u JOIN iam.application_user p USING (realm_id,id)
       JOIN iam.auth_session s ON s.realm_id=u.realm_id AND s.user_id=u.id
       WHERE u.phone_number=$1`,
      [phoneNumber],
    );
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      synthetic_email: true,
      phone_number_verified: true,
      first_name: "User",
      last_name: null,
    });
    expect(committedSessions.has(result.rows[0].sid)).toBe(true);
    expect(completed).toContainEqual({
      applicationId: runtime.realm.applicationId,
      organizationId: runtime.realm.organizationId,
      applicationUserId: result.rows[0].id,
      sessionId: result.rows[0].sid,
    });
    expect((await post("send-otp", {})).status).toBe(200);
    // Lower the quota after signup. An existing principal can still sign in, but a first
    // OTP for another phone cannot create an identity, profile, session or registration.
    const organizationId = runtime.realm.organizationId;
    await seedOrganizationPolicy(fixture.db, organizationId, { "iam.applicationUsers": 0 });
    const signIn = async () => {
      const grant = await exchange(
        await authorize(false, runtime, { phoneNumber, code: phoneCode }),
      );
      expect(grant.status).toBe(200);
      const registrations = completed.length;
      const deniedPhone = "+12025550183";
      const another = (path: string, extra: Record<string, string>) =>
        callAuthProvider(runtime, new Headers({ origin: publicBaseUrl }), "/phone-number/" + path, {
          phoneNumber: deniedPhone,
          ...extra,
        });
      expect((await another("send-otp", {})).status).toBe(200);
      const denied = await another("verify", { code: phoneCode });
      expect(denied.status).toBe(403);
      expect(await denied.json()).toMatchObject({ code: "LIMIT_EXCEEDED" });
      expect(completed).toHaveLength(registrations);
      expect(
        (
          await fixture.pool.query(
            "SELECT id FROM iam.auth_user WHERE realm_id=$1 AND phone_number=$2",
            [runtime.realm.id, deniedPhone],
          )
        ).rows,
      ).toHaveLength(0);
      return grant;
    };
    const grant = await signIn().finally(() => seedOrganizationPolicy(fixture.db, organizationId));
    const info = await runtime.auth.handler(
      new Request(runtime.issuer + "/oauth2/userinfo", {
        headers: { authorization: "Bearer " + grant.access_token },
      }),
    );
    expect(info.status).toBe(200);
    const userInfo = await info.json();
    expect(userInfo).toMatchObject({ name: "User", given_name: "User" });
    expect(userInfo).not.toHaveProperty("family_name");
    for (const claims of [decodeJwt(grant.id_token), userInfo]) {
      expect(claims).toMatchObject({ phone_number: phoneNumber, phone_number_verified: true });
      expect(claims).not.toHaveProperty("email");
      expect(claims).not.toHaveProperty("email_verified");
      expect(claims).not.toHaveProperty("syntheticEmail");
      expect(claims).not.toHaveProperty("realmId");
      expect(claims).not.toHaveProperty("token_family_id");
    }
  });

  it("SC-7zr5 rolls a provider signup back on profile failure and retries without an orphan session", async () => {
    const body = { email: "provider-retry@example.test", password, name: "Retry Provider" };
    const signup = () =>
      runtime.auth.handler(
        new Request(runtime.issuer + "/sign-up/email", {
          method: "POST",
          headers: { "content-type": "application/json", origin: publicBaseUrl },
          body: JSON.stringify(body),
        }),
      );
    await fixture.pool.query(
      "ALTER TABLE iam.application_user ADD CONSTRAINT fixture_failure CHECK(first_name <> 'Retry')",
    );
    try {
      expect((await signup()).ok).toBe(false);
      expect(
        (await fixture.pool.query("SELECT id FROM iam.auth_user WHERE email=$1", [body.email]))
          .rows,
      ).toHaveLength(0);
    } finally {
      await fixture.pool.query("ALTER TABLE iam.application_user DROP CONSTRAINT fixture_failure");
    }
    expect((await signup()).ok).toBe(true);
    expect(
      (
        await fixture.pool.query(
          `SELECT s.id FROM iam.auth_user u JOIN iam.application_user p USING(realm_id,id)
     JOIN iam.auth_session s ON s.realm_id=u.realm_id AND s.user_id=u.id WHERE u.email=$1`,
          [body.email],
        )
      ).rows,
    ).toHaveLength(1);
  });

  it("SC-7zrb verifies a local owner through the platform routes after mail becomes available", async () => {
    const local = platformRuntime.auth;
    const address = "local-owner@example.test";
    const registered = await local.api.signUpEmail({
      body: { email: address, password, name: "" },
    });
    expect(Boolean(registered.token)).toBe(true);
    let code = "";
    const platformEmailVerification = new PlatformEmailVerification(
      fixture.db,
      false,
      testMail(async (to, ticket) => {
        if (to === address) {
          code = ticket;
        }
      }),
    );
    const app = Fastify();
    try {
      await app.register(platformEmailPlugin, {
        kernel: {
          platformEmailVerification,
          applicationAuthAudit,
          authRealms: factory,
          applicationAuthSecrets: secrets,
          applicationAuthRateLimiter: new ApplicationAuthRateLimiter(
            new InMemoryApplicationAuthRateLimitAdapter(),
          ),
        } as Kernel,
      });
      const origin = await app.listen({ host: "127.0.0.1", port: 0 });
      const post = (path: string, payload: Record<string, string>) =>
        fetch(origin + "/auth/platform/email/" + path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        });
      const absent = await post("request", { email: "missing@example.test" });
      const sent = await post("request", { email: address });
      expect(absent.status).toBe(202);
      expect(sent.status).toBe(202);
      expect(await sent.json()).toEqual(await absent.json());
      expect(sent.headers.get("cache-control")).toBe("no-store");
      expect(code.length).toBe(43);
      for (let i = 2; i < 20; i++) {
        expect((await post("request", {})).status).toBe(202);
      }
      const limited = await post("request", { email: address });
      expect(limited.status).toBe(429);
      expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
      expect((await post("confirm", { code })).status).toBe(200);
      expect((await post("confirm", { code })).status).toBe(400);
      expect(
        (
          await fixture.pool.query("SELECT email_verified FROM iam.platform_identity WHERE id=$1", [
            registered.user.id,
          ])
        ).rows,
      ).toEqual([{ email_verified: true }]);
    } finally {
      await app.close();
    }
  });

  it("keeps sign-in closed when required verification cannot be delivered", async () => {
    const unavailable = testMail(async () => {
      throw new Error("offline");
    });
    const required = new PlatformEmailVerification(fixture.db, true, unavailable);
    const setVerification = (enabled: boolean) =>
      fixture.pool.query(
        "UPDATE iam.auth_configuration SET email_verification_required=$1,updated_at=now() WHERE realm_id=$2",
        [enabled, platformRuntime.realm.id],
      );
    await setVerification(true);
    try {
      const { auth } = await testRealmFactory(fixture.db, {
        platformVerification: required,
        delivery: unavailable,
        keyring,
      }).resolve({ kind: "platform" });
      const body = { email: "required@example.test", password, name: "" };
      const signup = await auth.api.signUpEmail({ body });
      expect(Boolean(signup.token)).toBe(false);
      await expect(auth.api.signInEmail({ body })).rejects.toThrow();
      expect(
        (
          await fixture.pool.query("SELECT id FROM iam.auth_session WHERE user_id=$1", [
            signup.user.id,
          ])
        ).rows,
      ).toHaveLength(0);
    } finally {
      await setVerification(false);
    }
  });

  async function authorize(
    offline = true,
    target: AuthRealmRuntime = runtime,
    address: string | { phoneNumber: string; code: string } = email,
  ) {
    const { resource, issuer } = target;
    const platform = target.realm.kind === "platform";
    const callback = platform ? settings.callbackUrls[0] : redirectUri;
    const verifier = random();
    const active = await contexts.create(target.realm, {
      secretKeyVersion: target.secretKeyVersion,
      channel: "headless",
      clientId: platform ? ADMIN_CLIENT_ID : clientId,
      redirectUri: callback,
      resource,
      postLoginReturnPath: "/oauth2/continue",
      state: random(),
      nonce: random(),
      codeChallenge: digest(verifier),
      codeChallengeMethod: "S256",
      scopes: ["openid", "profile", "email", ...(offline ? ["offline_access"] : [])],
    });
    const service = new ApplicationAuthorizationContextService(contexts, clients, secrets);
    const oauth_query = await service.buildSignedOAuthQuery(target, active);
    const response = await target.auth.handler(
      new Request(
        issuer + (typeof address === "string" ? "/sign-in/email" : "/phone-number/verify"),
        {
          method: "POST",
          headers: { "content-type": "application/json", origin: publicBaseUrl },
          body: JSON.stringify({
            ...(typeof address === "string" ? { email: address, password } : address),
            oauth_query,
          }),
        },
      ),
    );
    expect(response.status).toBe(200);
    const result = (await response.json()) as { url?: string };
    const code = new URL(result.url!).searchParams.get("code");
    expect(Boolean(code)).toBe(true);
    return {
      grant_type: "authorization_code",
      code: code!,
      code_verifier: verifier,
      redirect_uri: callback,
    };
  }
  async function exchange(data: Record<string, string>, target: AuthRealmRuntime = runtime) {
    const basic =
      target.realm.kind === "platform"
        ? ADMIN_CLIENT_ID + ":" + settings.clientSecret
        : clientId + ":" + secret;
    const authorization = "Basic " + Buffer.from(basic).toString("base64");
    const authentication = await new ApplicationOAuthClientAuthenticator(
      clients,
    ).authenticateConfidential(target.realm, authorization);
    const form = new URLSearchParams({ ...data, resource: target.resource });
    const response = await target.auth.exchange(
      new Request(target.issuer + "/oauth2/token", {
        method: "POST",
        headers: { authorization, "content-type": "application/x-www-form-urlencoded" },
        body: form.toString(),
      }),
      authentication!,
      form,
    );
    const payload = (await response.json()) as {
      error?: string;
      access_token: string;
      id_token: string;
      refresh_token: string;
    };
    return { status: response.status, ...payload };
  }
  const refresh = (token: string) =>
    exchange({ grant_type: "refresh_token", refresh_token: token });

  it("requires the exchange transaction on HTTP and server API and preserves a code on PKCE failure", async () => {
    const code = await authorize();
    const authorization = "Basic " + Buffer.from(clientId + ":" + secret).toString("base64");
    const headers = { authorization, "content-type": "application/x-www-form-urlencoded" };
    const body = { ...code, resource: runtime.resource };
    const raw = await runtime.auth.handler(
      new Request(runtime.issuer + "/oauth2/token", {
        method: "POST",
        headers,
        body: new URLSearchParams(body),
      }),
    );
    expect(raw.ok).toBe(false);
    const api = runtime.auth.api as unknown as {
      oauth2Token(input: { headers: Headers; body: Record<string, string> }): Promise<unknown>;
    };
    await expect(api.oauth2Token({ headers: new Headers(headers), body })).rejects.toThrow();
    expect((await exchange({ ...code, code_verifier: random() })).error).toBe("invalid_grant");
    const lookup = async () =>
      (
        await fixture.pool.query(
          "SELECT id FROM iam.oauth_grant WHERE realm_id=$1 AND client_id=$2 AND authorization_code_id=$3",
          [runtime.realm.id, clientId, tokenKey(code.code, "authorization_code")],
        )
      ).rowCount;
    expect(await lookup()).toBe(0);
    expect((await exchange(code)).status).toBe(200);
    expect(await lookup()).toBe(1);
  });

  it("SC-7zro issues and rotates a platform grant through the same provider without an application identity", async () => {
    const address = "admin-oauth@example.test";
    const signup = await platformRuntime.auth.api.signUpEmail({
      body: { email: address, password, name: "" },
    });
    expect(platformRuntime.realm.kind).toBe("platform");
    expect(platformRuntime.issuer).toBe(publicBaseUrl + "/auth/platform");
    expect(platformRuntime.resource).toBe(ADMIN_RESOURCE);
    expect(platformRuntime.policy.methods.phoneOtp.signIn).toBe(false);
    const code = await authorize(true, platformRuntime, address);
    expect((await exchange(code)).status).toBe(400);
    const result = await exchange(code, platformRuntime);
    expect(result.status).toBe(200);
    const claims = decodeJwt(result.access_token);
    expect(claims).toMatchObject({
      iss: platformRuntime.issuer,
      aud: ADMIN_RESOURCE,
      sub: signup.user.id,
      client_id: ADMIN_CLIENT_ID,
      actor_type: "platform_user",
    });
    expect(claims).not.toHaveProperty("application_id");
    expect(typeof claims.token_family_id).toBe("string");
    expect((await refresh(result.refresh_token)).status).toBe(400);
    const rotated = await exchange(
      { grant_type: "refresh_token", refresh_token: result.refresh_token },
      platformRuntime,
    );
    expect(rotated.status).toBe(200);
    expect(decodeJwt(rotated.access_token).token_family_id).toBe(claims.token_family_id);
    const scope = (
      await fixture.pool.query(
        "SELECT realm_id,client_id,user_id FROM iam.oauth_grant WHERE id=$1",
        [claims.token_family_id],
      )
    ).rows;
    expect(scope).toEqual([
      { realm_id: platformRuntime.realm.id, client_id: ADMIN_CLIENT_ID, user_id: signup.user.id },
    ]);
    expect(completed.some((event) => event.applicationUserId === signup.user.id)).toBe(false);
  });

  it("removes reset and OTP from the active policy when the delivery profile has no working sender", async () => {
    const available = jest.fn(async (_applicationId: string) => false);
    const smsAvailable = jest.fn(async (_applicationId: string) => false);
    const enqueue = jest.fn(async () => ({ accepted: true as const, messageId: random() }));
    const replica = testRealmFactory(fixture.second, {
      keyring,
      delivery: {
        available: async (realm, channel) =>
          realm.kind === "application" &&
          (await (channel === "email" ? available : smsAvailable)(realm.applicationId)),
        enqueue: async () => {
          await enqueue();
        },
      },
    });
    try {
      const current = await replica.resolve(runtime.realm);
      expect(available).toHaveBeenCalledWith(runtime.realm.applicationId);
      expect(current.policy.methods.password).toMatchObject({ signIn: true, reset: false });
      expect(current.policy.methods.emailOtp.signIn).toBe(false);
      expect(current.policy.methods.phoneOtp.signIn).toBe(false);
      expect(
        current.routeManifest.allowedRoutes.some(
          ({ path }) => path.includes("-otp") || path.includes("password/forgot"),
        ),
      ).toBe(false);
      expect(enqueue).not.toHaveBeenCalled();
      available.mockResolvedValue(true);
      const emailOnly = await replica.resolve(runtime.realm);
      expect(emailOnly.policy.methods.emailOtp.signIn).toBe(true);
      expect(emailOnly.policy.methods.phoneOtp.signIn).toBe(false);
      smsAvailable.mockResolvedValue(true);
      const restored = await replica.resolve(runtime.realm);
      expect(restored.policy.methods.emailOtp.signIn).toBe(true);
      expect(restored.policy.methods.phoneOtp.signIn).toBe(true);
      expect(restored.policy.methods.password.reset).toBe(true);
      available.mockResolvedValue(false);
      smsAvailable.mockResolvedValue(false);
      const lost = await replica.resolve(runtime.realm);
      expect(lost.policy.methods.emailOtp.signIn).toBe(false);
      expect(lost.policy.methods.phoneOtp.signIn).toBe(false);
      expect(lost.policy.methods.password.reset).toBe(false);
      available.mockResolvedValue(true);
      smsAvailable.mockResolvedValue(true);
      expect(await replica.resolve(runtime.realm)).toBe(restored);
      replica.invalidate(runtime.realm);
      expect(await replica.resolve(runtime.realm)).not.toBe(restored);
    } finally {
      replica.close();
    }
  });

  it("SC-7zrp signs in by verified phone and email OTP without creating a second application profile", async () => {
    const phoneNumber = "+12025550131";
    const who = await runtime.auth.api.signUpEmail({
      body: { email: "existing-otp@example.test", password, name: "Existing Owner" },
    });
    await fixture.pool.query(
      "UPDATE iam.auth_user SET phone_number=$1,phone_number_verified=true WHERE id=$2 AND realm_id=$3",
      [phoneNumber, who.user.id, runtime.realm.id],
    );
    const post = (path: string, body: Record<string, string>) =>
      callAuthProvider(runtime, new Headers({ origin: publicBaseUrl }), path, body);
    phoneCode = "";
    expect((await post("/phone-number/send-otp", { phoneNumber })).status).toBe(200);
    expect(phoneCode).toHaveLength(6);
    const phone = await post("/phone-number/verify", { phoneNumber, code: phoneCode });
    expect(phone.status).toBe(200);
    expect(((await phone.json()) as { user: { id: string } }).user.id).toBe(who.user.id);
    expect(
      (await post("/email-otp/send-verification-otp", { email: who.user.email, type: "sign-in" }))
        .status,
    ).toBe(200);
    expect(emailCode).toHaveLength(6);
    const verified = await post("/sign-in/email-otp", { email: who.user.email, otp: emailCode });
    expect(verified.status).toBe(200);
    expect(((await verified.json()) as { user: { id: string } }).user.id).toBe(who.user.id);
    const after = await fixture.pool.query(
      "SELECT id,synthetic_email,email_verified FROM iam.auth_user WHERE realm_id=$1 AND (phone_number=$2 OR email=$3)",
      [runtime.realm.id, phoneNumber, who.user.email],
    );
    expect(after.rows).toEqual([{ id: who.user.id, synthetic_email: false, email_verified: true }]);
  });

  it("SC-7zsa issues each server proof only inside one explicit transaction and rolls back a swallowed delivery error", async () => {
    const address = "server-proof@example.test";
    const phoneNumber = "+12025550132";
    await runtime.auth.api.signUpEmail({ body: { email: address, name: "Proof", password } });
    const replica = testRealmFactory(fixture.second, {
      keyring,
      secrets,
      publicBaseUrl,
      delivery: {
        available: async () => true,
        async enqueue(tx, request) {
          expect(tx === iamTransactions(fixture.second).getCurrent()).toBe(true);
          attempts.push(request.purpose);
          if (fail) {
            throw new Error("Synthetic delivery failure");
          }
        },
      },
    });
    let fail = true;
    const attempts: string[] = [];
    try {
      const { auth, issuer } = await replica.resolve(runtime.realm);
      const api = auth.api as unknown as Record<
        string,
        (input: { body: Record<string, string> }) => Promise<unknown>
      >;
      const redirectTo = issuer + "/headless/v1/password/reset-link?ref=" + random();
      const callbacks = [
        () => api.sendVerificationOTP({ body: { email: address, type: "sign-in" } }),
        () => api.sendPhoneNumberOTP({ body: { phoneNumber } }),
        () => api.requestPasswordReset({ body: { email: address, redirectTo } }),
      ];
      const proofs = async () =>
        (
          await fixture.pool.query(
            `SELECT identifier, continuation_hash FROM iam.auth_verification WHERE realm_id=$1
           AND purpose IN ('email_otp','phone_otp','recovery') AND address IN ($2,$3)`,
            [runtime.realm.id, address, phoneNumber],
          )
        ).rows;
      for (const invoke of callbacks) {
        await expect(invoke()).rejects.toThrow();
        await expect(
          auth.proofs.issue(async () => {
            // Simulate a provider returning success even if it suppressed a rejected callback.
            await invoke().catch(() => undefined);
            return { success: true };
          }),
        ).rejects.toThrow();
        expect(await proofs()).toHaveLength(0);
      }
      expect(attempts).toEqual(["email_otp", "phone_otp", "recovery"]);
      fail = false;
      for (const invoke of callbacks) {
        await auth.proofs.issue(invoke);
      }
      const issued = await proofs();
      expect(issued).toHaveLength(3);
      expect(issued.some((row) => row.continuation_hash === digest(redirectTo))).toBe(true);
      expect(attempts).toHaveLength(6);
    } finally {
      replica.close();
    }
  });

  it("SC-7zrq rejects a sign-in whose password was verified before a committed reset", async () => {
    const address = "reset-race@example.test";
    const nextPassword = random();
    const owner = await runtime.auth.api.signUpEmail({
      body: { email: address, password, name: "Recovery Owner" },
    });
    const post = (target: AuthRealmRuntime, path: string, body: Record<string, string>) =>
      callAuthProvider(target, new Headers({ origin: publicBaseUrl }), path, body);
    resetToken = "";
    const requested = await post(runtime, "/request-password-reset", {
      email: address,
      redirectTo: runtime.issuer + "/headless/v1/password/reset-link?ref=" + random(),
    });
    expect(requested.status).toBe(200);
    expect(resetToken.length).toBeGreaterThan(15);
    const body = { token: resetToken, newPassword: nextPassword };
    expect((await post(platformRuntime, "/reset-password", body)).ok).toBe(false);
    const context = await runtime.auth.$context;
    const verify = context.password.verify;
    let resetStatus = 0;
    const hook = jest.spyOn(context.password, "verify").mockImplementationOnce(async (input) => {
      const result = await verify(input);
      if (result) {
        // A concurrent reset is a separate request with its own request state.
        resetStatus = (
          await runWithRequestState(new WeakMap(), () => post(runtime, "/reset-password", body))
        ).status;
      }
      return result;
    });
    try {
      const stale = await post(runtime, "/sign-in/email", { email: address, password });
      expect(resetStatus).toBe(200);
      expect(stale.status).toBe(401);
    } finally {
      hook.mockRestore();
    }
    expect(
      (
        await fixture.pool.query(
          "SELECT id FROM iam.auth_session WHERE realm_id=$1 AND user_id=$2",
          [runtime.realm.id, owner.user.id],
        )
      ).rows,
    ).toHaveLength(0);
    expect((await post(runtime, "/reset-password", body)).ok).toBe(false);
    expect(
      (await post(runtime, "/sign-in/email", { email: address, password: nextPassword })).ok,
    ).toBe(true);
  });

  it("SC-7zrr coalesces loads, retries changed snapshots and drops inactive realms on a second replica", async () => {
    const {
      application: { id: applicationId },
    } = await configurations.provisionApplication({
      organizationId: runtime.realm.organizationId,
      name: "cache-replica",
      displayName: "Second",
      configuration: {
        registrationMode: "open",
        passwordSignUpEnabled: true,
        passwordSignInEnabled: true,
        emailVerificationRequired: false,
      },
    });
    await configurations.addOrigin(applicationId, publicBaseUrl, { allowInsecureLocalhost: false });
    await configurations.enableRealm(applicationId);
    const replica = testRealmFactory(fixture.second, { keyring });
    const locator = { kind: "application", applicationId } as const;
    const origins = configurations.realmOrigins.bind(configurations);
    const hook = jest.spyOn(configurations, "realmOrigins").mockImplementationOnce(async (id) => {
      const rows = await origins(id);
      await configurations.update(applicationId, { passwordSignUpEnabled: false });
      return rows;
    });
    try {
      const [a, b] = await Promise.all([factory.resolve(locator), factory.resolve(locator)]);
      expect(a).toBe(b);
      expect(hook).toHaveBeenCalledTimes(2);
      expect(a.policy.methods.password.signUp).toBe(false);
      expect((await replica.resolve(locator)).policy.methods.password.signUp).toBe(false);
      await configurations.update(applicationId, { passwordSignUpEnabled: true });
      const updated = await replica.resolve(locator);
      expect(updated.policy.methods.password.signUp).toBe(true);
      const same = await updated.auth.api.signUpEmail({
        body: { email, password, name: "Other App" },
      });
      const first = await (await runtime.auth.$context).internalAdapter.findUserByEmail(email);
      expect(same.user.id).not.toBe(first?.user.id);
      expect(
        await (await runtime.auth.$context).internalAdapter.findSession(same.token!),
      ).toBeNull();
      const beforeClient = await replica.resolve(runtime.realm);
      await clients.updateManaged({
        applicationId: runtime.realm.applicationId,
        clientId,
        actorId: "fixture",
        patch: { name: "Updated client" },
      });
      expect(await replica.resolve(runtime.realm)).not.toBe(beforeClient);
      expect(await replica.resolve(locator)).toBe(updated);
      factory.invalidate(locator);
      hook.mockImplementationOnce(async (id) => {
        factory.invalidate(locator);
        return origins(id);
      });
      const [old, concurrent] = await Promise.all([
        factory.resolve(locator),
        factory.resolve(locator),
      ]);
      expect(old).toBe(concurrent);
      expect(old.policy.methods.password.signUp).toBe(true);
      await expect(
        iamTransactions(createDatabase(fixture.pool)).run(async () => {
          await configurations.update(applicationId, { passwordSignUpEnabled: false });
          expect((await factory.resolve(locator)).policy.methods.password.signUp).toBe(false);
          expect(await replica.resolve(locator)).toBe(updated);
          throw new Error("rollback policy");
        }),
      ).rejects.toThrow("rollback policy");
      expect(await factory.resolve(locator)).toBe(old);
      // Hold a warm read across a commit without delivering a notification.
      const read = Promise.withResolvers<void>();
      const resume = Promise.withResolvers<void>();
      const original = configurations.findActiveRealm.bind(configurations);
      const snapshot = jest
        .spyOn(configurations, "findActiveRealm")
        .mockImplementationOnce(async (input) => {
          const previous = await original(input);
          read.resolve();
          await resume.promise;
          return previous;
        });
      const firstRead = factory.resolve(locator);
      try {
        await read.promise;
        await configurations.update(applicationId, { passwordSignUpEnabled: false });
        const later = factory.resolve(locator);
        resume.resolve();
        expect((await later).policy.methods.password.signUp).toBe(false);
        await firstRead;
        expect((await factory.resolve(locator)).policy.methods.password.signUp).toBe(false);
      } finally {
        resume.resolve();
        snapshot.mockRestore();
      }
      await configurations.rotateRealmSecret(applicationId, 2);
      expect((await factory.resolve(locator)).secretKeyVersion).toBe(2);
      expect((await replica.resolve(locator)).secretKeyVersion).toBe(2);
      expect((await factory.resolve(locator)).auth).not.toBe(old.auth);
      await configurations.emergencyDisable(applicationId);
      await expect(factory.resolve(locator)).rejects.toThrow();
      await expect(replica.resolve(locator)).rejects.toThrow();
      await expect(
        factory.resolve({
          kind: "application",
          applicationId: "018f8f6d-7980-7000-9000-000000000033",
        }),
      ).rejects.toThrow();
      expect((await factory.resolve({ kind: "platform" })).realm.id).toBe(platformRuntime.realm.id);
    } finally {
      hook.mockRestore();
      replica.close();
    }
  });

  it("SC-lv44 binds a signed access token without offline access to a live grant", async () => {
    expect(await clients.findActivePolicy(runtime.realm, "zaytra-admin")).toBeNull();
    const result = await exchange(await authorize(false));
    expect(result.status).toBe(200);
    expect(Boolean(result.refresh_token)).toBe(false);
    const claims = decodeJwt(result.access_token);
    expect(typeof claims.token_family_id).toBe("string");
    const state = await tokens.readLiveState({
      realm: runtime.realm,
      audience: runtime.resource,
      clientId,
      userId: claims.sub!,
      sessionId: String(claims.sid),
      tokenFamilyId: String(claims.token_family_id),
      now: fromEpochMilliseconds(Date.now()),
    });
    expect(state.tokenFamilyActive).toBe(true);
    const { adapter } = await runtime.auth.$context;
    await adapter.update({
      model: "user",
      where: [{ field: "id", value: claims.sub! }],
      update: { firstName: "Edited" },
    });
    const info = await runtime.auth.handler(
      new Request(runtime.issuer + "/oauth2/userinfo", {
        headers: { authorization: "Bearer " + result.access_token },
      }),
    );
    expect(info.status).toBe(200);
    expect(await info.json()).toMatchObject({ name: "Edited User", email });
    const grantId = String(claims.token_family_id);
    expect(await tokens.revokeGrant(platformRuntime.realm, grantId)).toBe(0);
    expect(await tokens.revokeGrant(runtime.realm, grantId)).toBe(1);
    expect(await tokens.revokeGrant(runtime.realm, grantId)).toBe(0);
    const validator = new ApplicationTokenValidationService(
      tokens,
      liveStateInvalidation,
      publicBaseUrl,
      platformRuntime.realm.id,
    );
    expect(
      await validator.validateAccessToken({
        realm: runtime.realm,
        token: result.access_token,
        expectedAudience: runtime.resource,
      }),
    ).toMatchObject({ status: "invalid", reasonCategory: "token_family_revoked" });
  });

  it("SC-7zr7 keeps a single refresh lineage, prevents duplicate successors and preserves only nullable sid on logout", async () => {
    const first = await exchange(await authorize());
    expect(first.status).toBe(200);
    const rotated = await refresh(first.refresh_token);
    expect(rotated.status).toBe(200);
    const claims = decodeJwt(first.access_token);
    expect(decodeJwt(rotated.access_token).token_family_id).toBe(claims.token_family_id);
    const rows = async () =>
      (
        await fixture.pool.query(
          "SELECT user_id,realm_id,session_id,grant_id,id,predecessor_id,end_reason,revoked::text AS ended FROM iam.oauth_refresh_token WHERE grant_id=$1 ORDER BY predecessor_id NULLS FIRST",
          [claims.token_family_id],
        )
      ).rows;
    const [parent, child] = await rows();
    expect(child.predecessor_id).toBe(parent.id);
    expect(parent.end_reason).toBe("rotated");
    const duplicate = `INSERT INTO iam.oauth_refresh_token (id,realm_id,client_id,user_id,session_id,grant_id,authorization_code_id,scopes,token_hash,expires_at,predecessor_id)
     SELECT uuidv7()::text,realm_id,client_id,user_id,session_id,grant_id,authorization_code_id,scopes,uuidv7()::text,expires_at,predecessor_id FROM iam.oauth_refresh_token WHERE id=$1`;
    await expect(fixture.pool.query(duplicate, [parent.id])).rejects.toMatchObject({
      code: "23505",
      constraint: "oauth_refresh_one_active",
    });
    const anotherChild = duplicate
      .replace("predecessor_id)", "predecessor_id,revoked,end_reason)")
      .replace("predecessor_id FROM", "predecessor_id,clock_timestamp(),'revoked' FROM");
    await expect(fixture.pool.query(anotherChild, [child.id])).rejects.toMatchObject({
      code: "23505",
      constraint: "oauth_refresh_one_successor",
    });
    for (const change of [
      "end_reason='consumed'",
      "end_reason=NULL",
      "revoked=NULL,end_reason=NULL",
      "revoked=revoked + interval '1 second'",
    ]) {
      await expect(
        fixture.pool.query(`UPDATE iam.oauth_refresh_token SET ${change} WHERE id=$1`, [parent.id]),
      ).rejects.toMatchObject({ code: "23514" });
    }
    await expect(
      fixture.pool.query(
        "UPDATE iam.oauth_refresh_token SET revoked=clock_timestamp(),end_reason='unknown' WHERE id=$1",
        [child.id],
      ),
    ).rejects.toMatchObject({ code: "23514", constraint: "refresh_end_reason" });
    const grantCopy = `INSERT INTO iam.oauth_grant(realm_id,client_id,user_id,session_id,authorization_code_id,resources,scopes,expires_at)
      SELECT realm_id,client_id,user_id,session_id,authorization_code_id,resources,scopes,expires_at FROM iam.oauth_grant WHERE id=$1`;
    await expect(fixture.pool.query(grantCopy, [parent.grant_id])).rejects.toMatchObject({
      code: "23505",
    });
    await expect(
      fixture.pool.query("UPDATE iam.oauth_grant SET client_id='zaytra-admin' WHERE id=$1", [
        parent.grant_id,
      ]),
    ).rejects.toMatchObject({ code: "23503" });
    await expect(
      fixture.pool.query("UPDATE iam.oauth_refresh_token SET predecessor_id=NULL WHERE id=$1", [
        child.id,
      ]),
    ).rejects.toMatchObject({ code: "23514" });
    await fixture.pool.query("DELETE FROM iam.auth_session WHERE id=$1", [child.session_id]);
    const history = await rows();
    expect(history).toHaveLength(2);
    expect(history[0]).toMatchObject({ ended: parent.ended, end_reason: "rotated" });
    expect(history[1].end_reason).toBe("session");
    for (const row of history) {
      expect(row).toMatchObject({
        session_id: null,
        realm_id: parent.realm_id,
        user_id: parent.user_id,
      });
    }
    const [grant] = (
      await fixture.pool.query(
        "SELECT session_id,revoked_at IS NOT NULL AS revoked FROM iam.oauth_grant WHERE id=$1",
        [child.grant_id],
      )
    ).rows;
    expect(grant).toEqual({ session_id: null, revoked: true });
  });

  it.each(["access_token", "refresh_token"] as const)(
    "SC-lv44 enforces the %s revocation contract on independent validators",
    async (hint) => {
      const issue = await exchange(await authorize());
      const sibling = await exchange(await authorize());
      const validators = [
        tokens,
        new ApplicationTokenValidationRepository(fixture.second, iamTransactions(fixture.second)),
      ].map(
        (repository) =>
          new ApplicationTokenValidationService(
            repository,
            liveStateInvalidation,
            publicBaseUrl,
            platformRuntime.realm.id,
          ),
      );
      const input = {
        realm: runtime.realm,
        expectedAudience: runtime.resource,
      };
      const active = (token: string) =>
        Promise.all(
          validators.map(
            async (validator) =>
              (await validator.validateAccessToken({ ...input, token })).status === "active",
          ),
        );
      expect(await active(issue.access_token)).toEqual([true, true]);
      const clientInput = { ...input, expectedClientId: clientId, token: issue[hint] };
      const result = await validators[0]!.revoke(clientInput);
      if (hint === "access_token") {
        expect(result).toBe("unsupported_token_type");
        expect(await active(issue.access_token)).toEqual([true, true]);
        expect(
          await tokens.revokeGrant(
            runtime.realm,
            String(decodeJwt(issue.access_token).token_family_id),
          ),
        ).toBe(1);
      } else {
        expect(result).toBe("ok");
        expect(await validators[0]!.revoke(clientInput)).toBe("ok");
      }
      expect(await active(issue.access_token)).toEqual([false, false]);
      expect(await active(sibling.access_token)).toEqual([true, true]);
      const ended = await refresh(issue.refresh_token);
      expect(ended.status).toBe(400);
      expect(ended.error).toBe("invalid_grant");
      const history = await fixture.pool.query(
        "SELECT end_reason FROM iam.oauth_refresh_token WHERE grant_id=$1",
        [decodeJwt(issue.access_token).token_family_id],
      );
      expect(history.rows).toEqual([{ end_reason: "revoked" }]);
    },
  );

  it("SC-lv45 binds code replay to the original client and invalidates the signed grant", async () => {
    const code = await authorize(false);
    const issued = await exchange(code);
    expect(issued.status).toBe(200);
    const replay = await exchange(code);
    expect(replay.status).toBe(400);
    expect(replay.error).toBe("invalid_grant");
    expect(invalidated.has(String(decodeJwt(issued.access_token).token_family_id))).toBe(true);
  });

  it("SC-lv45 serializes concurrent refreshes and confines replay to the originating grant", async () => {
    const first = await exchange(await authorize());
    const sibling = await exchange(await authorize());
    const attempts = await Promise.all([
      refresh(first.refresh_token),
      refresh(first.refresh_token),
    ]);
    expect(attempts.map((row) => row.status).sort()).toEqual([200, 400]);
    expect(invalidated.has(String(decodeJwt(first.access_token).token_family_id))).toBe(true);
    const replay = await refresh(first.refresh_token);
    expect(replay.status).toBe(400);
    expect(replay.error).toBe("invalid_grant");
    expect((await refresh(sibling.refresh_token)).status).toBe(200);
    const grantId = decodeJwt(first.access_token).token_family_id;
    const history = await fixture.pool.query(
      "SELECT revoked IS NOT NULL AS ended FROM iam.oauth_refresh_token WHERE grant_id=$1",
      [grantId],
    );
    expect(history.rows).toEqual([{ ended: true }, { ended: true }]);
  });

  it.each(["platform", "application"])(
    "SC-7zrk stores a one-time recovery digest for the current %s identity",
    async (kind) => {
      let token = "";
      const delivery = {
        available: async () => true,
        async enqueue(_db: unknown, request: { secret: string; purpose: string }) {
          if (request.purpose !== "recovery") {
            return;
          }
          const link = new URL(request.secret);
          token = link.searchParams.get("token") ?? link.pathname.split("/").at(-1)!;
        },
      };
      const replica = testRealmFactory(fixture.second, {
        keyring,
        delivery,
        platformVerification: new PlatformEmailVerification(fixture.second, false, delivery),
      });
      try {
        const target = await replica.resolve(
          kind === "platform" ? platformRuntime.realm : runtime.realm,
        );
        const other = kind === "platform" ? runtime : platformRuntime;
        const address = "recover-" + kind + "@example.test";
        const created = await target.auth.api.signUpEmail({
          body: { email: address, password, name: "Test" },
        });
        const issue = async () => {
          token = "";
          const redirectTo = target.issuer + "/headless/v1/password/reset-link?ref=" + random();
          const sent = await callAuthProvider(
            target,
            new Headers({ origin: publicBaseUrl }),
            "/request-password-reset",
            { email: address, redirectTo },
          );
          expect(sent.ok).toBe(true);
          expect(token.length).toBeGreaterThan(15);
        };
        const reset = (owner: AuthRealmRuntime) =>
          callAuthProvider(owner, new Headers({ origin: publicBaseUrl }), "/reset-password", {
            token,
            newPassword: random(),
          });
        await issue();
        const stored = await fixture.pool.query(
          `SELECT identifier, recovery_token_hash, address, credentials_version
           FROM iam.auth_verification WHERE purpose='recovery' AND user_id=$1`,
          [created.user.id],
        );
        expect(stored.rows).toHaveLength(1);
        expect(stored.rows[0].identifier).not.toContain(token);
        expect(stored.rows[0]).toMatchObject({
          recovery_token_hash: digest(token),
          address,
          credentials_version: 1,
        });
        expect((await reset(other)).ok).toBe(false);
        await fixture.pool.query(
          "UPDATE iam.auth_user SET credentials_version=credentials_version+1 WHERE id=$1",
          [created.user.id],
        );
        expect((await reset(target)).ok).toBe(false);
        await issue();
        expect((await reset(target)).ok).toBe(true);
        expect((await reset(target)).ok).toBe(false);
      } finally {
        replica.close();
      }
    },
  );

  it("SC-lv56 expires whole refresh families only after their replay window", async () => {
    const result = await exchange(await authorize());
    const claim = decodeJwt(result.access_token);
    await refresh(result.refresh_token);
    const id = claim.token_family_id;
    const count = async () =>
      Number(
        (
          await fixture.pool.query(
            "SELECT count(*) FROM iam.oauth_refresh_token WHERE grant_id=$1",
            [id],
          )
        ).rows[0].count,
      );
    const expiry = new Date(
      (await fixture.pool.query("SELECT expires_at FROM iam.oauth_grant WHERE id=$1", [id])).rows[0]
        .expires_at,
    ).getTime();
    await contexts.cleanup(fromEpochMilliseconds(expiry + 60 * 60 * 1000));
    expect(await count()).toBe(2);
    await contexts.cleanup(fromEpochMilliseconds(expiry + 25 * 60 * 60 * 1000));
    expect(await count()).toBe(0);
  });
  it("SC-7zru preserves the public verification window and rotates both signing-key envelopes", async () => {
    const first = await exchange(await authorize());
    const kid = decodeProtectedHeader(first.access_token).kid!;
    const realmId = runtime.realm.id;
    const find = () => tokens.findSigningKey(runtime.realm, kid);
    expect(await find()).not.toBeNull();
    const rows = await fixture.pool.query(
      "SELECT private_key_key_version,private_key LIKE 'iam-auth-keyring.v1.%' AS protected FROM iam.auth_jwks WHERE realm_id=$1 AND id=$2",
      [realmId, kid],
    );
    expect(rows.rows).toEqual([{ private_key_key_version: 1, protected: true }]);
    const ctx = await runtime.auth.$context;
    const value = random();
    const encrypted = await symmetricEncrypt({ key: ctx.secretConfig, data: value });
    const { user } = await ctx.internalAdapter.createOAuthUser(
      { name: "Rotation", email: "rotation@example.test", emailVerified: true },
      {
        providerId: "google",
        accountId: random(),
        accessToken: encrypted,
        refreshToken: encrypted,
      },
    );
    const onlyNew = {
      currentVersion: 2,
      keys: new Map([[2, secrets.deriveRealmSecret(runtime.realm, 2)]]),
    };
    const used = () => configurations.listUsedKeyVersions(runtime.realm.applicationId);
    expect(await used()).toEqual([1]);
    const replaceAccess = (token: string) =>
      fixture.pool.query(
        "UPDATE iam.auth_account SET access_token=$1 WHERE user_id=$2 AND provider_id='google'",
        [token, user.id],
      );
    try {
      for (const token of [
        "opaque",
        "$wrong$1$value",
        "$ba$0$value",
        "$ba$9007199254740992$value",
      ]) {
        await replaceAccess(token);
        await expect(configurations.assertKeyringReady()).rejects.toThrow(
          "Invalid encrypted OAuth account token version",
        );
      }
    } finally {
      await replaceAccess(encrypted);
    }
    const alreadyRotated = await symmetricEncrypt({ key: onlyNew, data: random() });
    await ctx.internalAdapter.linkAccount({
      providerId: "facebook",
      accountId: random(),
      userId: user.id,
      refreshToken: alreadyRotated,
    });
    expect(await used()).toEqual([1, 2]);
    const firstBatch = await configurations.reencryptStoredSecrets(1, 2, 1);
    expect(firstBatch.providers + firstBatch.signingKeys + firstBatch.accounts).toBe(1);
    expect(firstBatch.remaining).toBeGreaterThan(0);
    const rotated = await configurations.reencryptStoredSecrets(1, 2);
    expect(rotated.accounts).toBeGreaterThan(0);
    const links = await ctx.internalAdapter.findAccounts(user.id);
    expect(
      links.find((link) => link.providerId === "facebook")?.refreshToken === alreadyRotated,
    ).toBe(true);
    const stored = links.find((link) => link.providerId === "google")!;
    const restored = await Promise.all(
      [stored.accessToken, stored.refreshToken].map((data) =>
        symmetricDecrypt({ key: onlyNew, data: data! }),
      ),
    );
    expect(restored.every((token) => token === value)).toBe(true);
    expect((await configurations.reencryptStoredSecrets(1, 2)).accounts).toBe(0);
    expect(firstBatch.signingKeys + rotated.signingKeys).toBeGreaterThan(0);
    expect(rotated.remaining).toBe(0);
    const second = await exchange(await authorize());
    expect(second.status).toBe(200);
    expect(decodeProtectedHeader(second.access_token).kid).toBe(kid);
    await fixture.pool.query(
      "UPDATE iam.auth_jwks SET expires_at=now()-interval '6 days' WHERE realm_id=$1 AND id=$2",
      [realmId, kid],
    );
    expect(await find()).not.toBeNull();
    await fixture.pool.query(
      "UPDATE iam.auth_jwks SET expires_at=now()-interval '8 days' WHERE realm_id=$1 AND id=$2",
      [realmId, kid],
    );
    expect(await find()).toBeNull();
  });

  it("shares platform email limits across replicas after explicit key rotation", async () => {
    expect(await bootstrapPlatform(fixture.db, settings, 2)).toBe(platformRuntime.realm.id);
    expect((await factory.resolve({ kind: "platform" })).secretKeyVersion).toBe(1);
    const store = process.env.IAM_RATE_LIMIT_TEST_URL
      ? new RedisApplicationAuthRateLimitAdapter(
          process.env.IAM_RATE_LIMIT_TEST_URL,
          process.env.IAM_RATE_LIMIT_TEST_TOKEN!,
        )
      : new InMemoryApplicationAuthRateLimitAdapter();
    const replica = testRealmFactory(fixture.second, { keyring, secrets });
    const first = Fastify();
    const second = Fastify();
    const register = async (app: typeof first, authRealms: AuthRealmFactory) => {
      await app.register(platformEmailPlugin, {
        kernel: {
          authRealms,
          applicationAuthAudit,
          applicationAuthSecrets: secrets,
          applicationAuthRateLimiter: new ApplicationAuthRateLimiter(store),
          platformEmailVerification: new PlatformEmailVerification(
            fixture.db,
            false,
            testMail(async () => {}),
          ),
        } as Kernel,
      });
      return app.listen({ host: "127.0.0.1", port: 0 });
    };
    const post = async (origin: string, operation: string) => {
      const response = await fetch(origin + "/auth/platform/email/" + operation, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      return {
        status: response.status,
        body: await response.json(),
        retryAfter: response.headers.get("retry-after"),
      };
    };
    try {
      const original = await register(first, factory);
      expect((await post(original, "request")).status).toBe(202);
      await configurations.rotatePlatformSecret(2);
      const restarted = await register(second, replica);
      expect((await factory.resolve({ kind: "platform" })).secretKeyVersion).toBe(2);
      expect((await replica.resolve({ kind: "platform" })).secretKeyVersion).toBe(2);
      for (const operation of ["request", "confirm"]) {
        const responses = await Promise.all(
          Array.from({ length: 20 }, (_, i) => post(i % 2 === 0 ? original : restarted, operation)),
        );
        for (const response of responses) {
          expect(response.status).toBe(operation === "request" ? 202 : 400);
        }
        const limited = await post(original, operation);
        expect(limited.status).toBe(429);
        expect(limited.body).toEqual({ error: "slow_down" });
        expect(Number(limited.retryAfter)).toBeGreaterThan(0);
        jest.spyOn(store, "consume").mockRejectedValueOnce(new Error("Offline"));
        const unavailable = await post(restarted, operation);
        expect(unavailable.status).toBe(503);
        expect(unavailable.body).toEqual({ error: "temporarily_unavailable" });
        expect(Number(unavailable.retryAfter)).toBeGreaterThan(0);
      }
      jest.spyOn(replica, "resolve").mockRejectedValueOnce(new RealmChangedError());
      expect(await post(restarted, "confirm")).toEqual({
        status: 503,
        body: { error: "temporarily_unavailable" },
        retryAfter: "1",
      });
    } finally {
      await Promise.all([first.close(), second.close()]);
      replica.close();
    }
  });
});
