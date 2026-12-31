import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { realmHttp, platformSubject } from "./support/realmHttp.js";
import { seedOrganizationPolicy } from "./support/organizationPolicy.js";
import { claimed } from "./support/deletion.js";
import { testMail, testRealmFactory } from "./support/realmFactory.js";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { setTimeout as delay } from "node:timers/promises";
import { OrganizationRepository } from "../repositories/organization/OrganizationRepository.js";
import { randomBytes } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { eq, sql } from "drizzle-orm";
import { bootstrapPlatform, readPlatformSettings } from "../auth/platformBootstrap.js";
import { createScopedDrizzleAdapter } from "../auth/scopedDrizzleAdapter.js";
import { iamTransactions } from "../infrastructure/db/database.js";
import { ApplicationAuthLiveStateInvalidationBus } from "../events/application-auth/index.js";
import { ApplicationAuthAdminMutationRepository } from "../repositories/ApplicationAuthAdminMutationRepository.js";
import { ApplicationOAuthClientRepository } from "../repositories/ApplicationOAuthClientRepository.js";
import { OAuthClientSecretCodec } from "../services/OAuthClientSecretCodec.js";
import { ApplicationAuthConfigurationRepository } from "../repositories/ApplicationAuthConfigurationRepository.js";
import { AuthUserRepository } from "../repositories/user/AuthUserRepository.js";
import { ApplicationUserRepository } from "../repositories/application-user/ApplicationUserRepository.js";
import { AuthSessionRepositoryFactory } from "../repositories/auth-session/AuthSessionRepository.js";
import { AuthAccountRepository } from "../repositories/AuthAccountRepository.js";
import { accountCommand } from "../auth/accountCommands.js";
import { account, applicationUser, session } from "../repositories/models/auth.js";
import { bootstrapOperator } from "../repositories/user/operatorAccess.js";
import {
  ApplicationAuthKeyring,
  EnvironmentApplicationAuthRootKeyProvider,
} from "../services/ApplicationAuthKeyring.js";
import { PlatformEmailVerification } from "../services/PlatformEmailVerification.js";
import { platformSettings, realmDatabase, type RealmDatabase } from "./support/realmDatabase.js";

const url = process.env.IAM_REALM_TEST_DATABASE_URL;
const integration = url ? describe : describe.skip;
const settings = platformSettings();
const keyring = new ApplicationAuthKeyring(
  new EnvironmentApplicationAuthRootKeyProvider({
    activeVersion: 1,
    keys: new Map([[1, randomBytes(32)]]),
  }),
);

describe("Platform startup settings", () => {
  it("requires a configured client secret and explicit callback list", () => {
    expect(() => readPlatformSettings({})).toThrow("Invalid platform");
    for (const callback of [
      "http://admin.example.test/api/auth/callback",
      "https://admin.example.test/",
      "https://user@admin.example.test/api/auth/x",
    ]) {
      expect(() =>
        readPlatformSettings({
          ADMIN_AUTH_CLIENT_SECRET: settings.clientSecret,
          ADMIN_AUTH_CALLBACK_URLS: JSON.stringify([callback]),
        }),
      ).toThrow("Invalid platform");
    }
  });
});

integration("IAM Realm installation and ownership", () => {
  let fixture: RealmDatabase;
  beforeAll(async () => {
    fixture = await realmDatabase(url!);
  });
  afterAll(async () => {
    await fixture?.close();
  });

  async function query(text: string, ...values: unknown[]) {
    return (await fixture.pool.query(text, values)).rows;
  }
  async function start() {
    return bootstrapPlatform(fixture.db, settings);
  }
  async function applications(prefix: string) {
    const [{ id: organizationId }] = await query(
      "INSERT INTO iam.organization(name,display_name) VALUES($1,$1) RETURNING id",
      prefix,
    );
    await seedOrganizationPolicy(fixture.db, organizationId);
    const configurations = new ApplicationAuthConfigurationRepository(
      fixture.db,
      iamTransactions(fixture.db),
      keyring,
      new ApplicationAuthLiveStateInvalidationBus(),
    );
    const apps = await Promise.all(
      ["a", "b"].map(async (suffix) => {
        const name = prefix + "-" + suffix;
        const { application, configuration } = await configurations.provisionApplication({
          organizationId,
          name,
          displayName: name,
        });
        expect(configuration.realmEnabled).toBe(false);
        await configurations.enableRealm(application.id);
        return {
          id: application.id,
          realmId: configuration.realmId,
          users: new AuthUserRepository(fixture.db, {
            kind: "application",
            applicationId: application.id,
          }),
        };
      }),
    );
    return { organizationId, a: apps[0]!, b: apps[1]! };
  }
  const createSession = (realm: string, user: string, id: string) =>
    query(
      "INSERT INTO iam.auth_session(realm_id,user_id,id,token,expires_at) VALUES($1,$2,$3,$3,now()+interval '1 day')",
      realm,
      user,
      id,
    );
  const platform = () => new AuthUserRepository(fixture.db, { kind: "platform" });

  it("SC-7zr1 SC-7zr2 rolls back client failure, then serializes two replicas without changing identifiers or the secret", async () => {
    await query("ALTER TABLE iam.oauth_client ADD CONSTRAINT simulated_failure CHECK(false)");
    await expect(start()).rejects.toThrow();
    expect(await query("SELECT id FROM iam.auth_realm")).toHaveLength(0);
    await query("ALTER TABLE iam.oauth_client DROP CONSTRAINT simulated_failure");
    const [first, second] = await Promise.all([
      start(),
      bootstrapPlatform(fixture.second, settings),
    ]);
    expect(first).toBe(second);
    const read = () =>
      query(
        "SELECT c.id,c.client_id,c.client_secret,c.redirect_uris,c.token_endpoint_auth_method,c.require_pkce,c.skip_consent,r.id AS resource_id FROM iam.oauth_client c JOIN iam.oauth_resource r USING (realm_id) WHERE c.realm_id=$1",
        first,
      );
    const before = await read();
    expect(before).toHaveLength(1);
    expect(before[0]).toMatchObject({
      client_id: "zaytra-admin",
      token_endpoint_auth_method: "client_secret_basic",
      require_pkce: true,
      skip_consent: true,
    });
    expect(before[0].client_secret === settings.clientSecret).toBe(false);
    expect(await start()).toBe(first);
    expect(JSON.stringify(await read()) === JSON.stringify(before)).toBe(true);
    for (const patch of [
      platformSettings(),
      { verificationRequired: true },
      { callbackUrls: ["https://other.example.test/api/auth/callback"] },
    ]) {
      await expect(bootstrapPlatform(fixture.second, { ...settings, ...patch })).rejects.toThrow(
        "Platform realm and OAuth configuration disagree",
      );
    }
    expect(JSON.stringify(await read()) === JSON.stringify(before)).toBe(true);
    await expect(
      query("INSERT INTO iam.auth_realm(kind) VALUES('platform')"),
    ).rejects.toMatchObject({ code: "23505" });
    await expect(
      query("INSERT INTO iam.auth_realm(kind) VALUES('application')"),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("rolls back both profile failures and an enclosing IAM transaction, then retries cleanly", async () => {
    await start();
    const input = { id: "retry-user", email: "retry@example.test" };
    await query(
      "ALTER TABLE iam.platform_user ADD CONSTRAINT simulated_failure CHECK(id <> 'retry-user')",
    );
    await expect(platform().create(input)).rejects.toThrow();
    expect(await query("SELECT id FROM iam.auth_user WHERE id=$1", input.id)).toHaveLength(0);
    await query("ALTER TABLE iam.platform_user DROP CONSTRAINT simulated_failure");
    const transactions = iamTransactions(fixture.db);
    await expect(
      transactions.run(async () => {
        await platform().create(input);
        throw new Error("outer rollback");
      }),
    ).rejects.toThrow("outer rollback");
    expect(await query("SELECT id FROM iam.auth_user WHERE id=$1", input.id)).toHaveLength(0);
    expect(await platform().create(input)).toMatchObject({ id: input.id, name: "" });
    expect(
      await query("SELECT user_id FROM iam.auth_session WHERE user_id=$1", input.id),
    ).toHaveLength(0);
  });

  it("SC-lv53 uses one ownership key per table to detach only the session reference", async () => {
    const keys =
      await query(`SELECT t.relname, c.confdeltype, c.confdelsetcols = ARRAY[a.attnum] AS only_session
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        JOIN pg_attribute a ON a.attrelid = t.oid AND a.attname = 'session_id'
        WHERE c.contype = 'f' AND c.confrelid = 'iam.auth_session'::regclass
          AND t.relname IN ('oauth_grant', 'oauth_refresh_token', 'oauth_access_token', 'auth_authorization_context')
        ORDER BY t.relname`);
    expect(keys).toEqual(
      ["oauth_access_token", "oauth_grant", "oauth_refresh_token"].map((relname) => ({
        relname,
        confdeltype: "n",
        only_session: true,
      })),
    );
  });

  it("SC-7zr4 SC-7zr6 isolates identical emails and phone numbers, profile kinds, session owners and application cascades", async () => {
    const system = await start();
    const { organizationId, a, b } = await applications("separate");
    const contact = { email: " Same@Example.test ", phoneNumber: "+12025550129" };
    const owner = await platform().create({ ...contact, id: "owner" });
    const first = await a.users.create({ ...contact, id: "tenant-a" });
    await b.users.create({ ...contact, id: "tenant-b" });
    expect(
      await query(
        "SELECT DISTINCT realm_id FROM iam.auth_user WHERE email=$1",
        "same@example.test",
      ),
    ).toHaveLength(3);
    await expect(
      a.users.create({ ...contact, id: "duplicate", phoneNumber: null }),
    ).rejects.toThrow();
    await expect(
      a.users.create({ ...contact, id: "duplicate", email: "other@example.test" }),
    ).rejects.toThrow();
    await expect(
      query("INSERT INTO iam.platform_user(id,realm_id) VALUES($1,$2)", first.id, a.realmId),
    ).rejects.toMatchObject({ code: "23503" });
    await expect(
      query(
        "INSERT INTO iam.organization_member(organization_id,user_id) VALUES($1,$2)",
        organizationId,
        first.id,
      ),
    ).rejects.toMatchObject({ code: "23503" });
    await expect(createSession(b.realmId, first.id, "cross")).rejects.toMatchObject({
      code: "23503",
    });
    await query(
      "INSERT INTO iam.organization_member(organization_id,user_id) VALUES($1,$2)",
      organizationId,
      owner.id,
    );
    await expect(query("DELETE FROM iam.auth_user WHERE id=$1", owner.id)).rejects.toMatchObject({
      code: "23001",
    });
    await createSession(a.realmId, first.id, "first");
    await createSession(b.realmId, "tenant-b", "second");
    await createSession(system, owner.id, "platform");
    // Every realm resolves its own account, profile and session, and no other one.
    const manager = iamTransactions(fixture.db);
    const sessions = new AuthSessionRepositoryFactory(fixture.db, manager);
    const realms = [
      { locator: { kind: "application", applicationId: a.id }, user: first.id, session: "first" },
      {
        locator: { kind: "application", applicationId: b.id },
        user: "tenant-b",
        session: "second",
      },
      { locator: { kind: "platform" }, user: owner.id, session: "platform" },
    ] as const;
    for (const realm of realms) {
      for (const target of realms) {
        const found = await sessions.forRealm(realm.locator).validate(target.user, target.session);
        if (target === realm) {
          expect(found).toMatchObject({
            kind: realm.locator.kind,
            session: { id: realm.session },
            user: { id: realm.user, email: "same@example.test" },
          });
        } else {
          expect(found).toBeNull();
        }
      }
    }
    await query("UPDATE iam.application SET deleted_at=now() WHERE id=$1", a.id);
    expect(await query("SELECT enabled FROM iam.auth_realm WHERE id=$1", a.realmId)).toEqual([
      { enabled: false },
    ]);
    await expect(createSession(a.realmId, first.id, "late")).rejects.toMatchObject({
      code: "23503",
    });
    expect(await query("SELECT id FROM iam.auth_session ORDER BY id")).toEqual([
      { id: "platform" },
      { id: "second" },
    ]);
    await query("UPDATE iam.auth_user SET status='blocked' WHERE id=$1", owner.id);
    expect(await query("SELECT id FROM iam.auth_session WHERE user_id=$1", owner.id)).toHaveLength(
      0,
    );
    expect(
      await query("SELECT user_id FROM iam.organization_member WHERE user_id=$1", owner.id),
    ).toHaveLength(1);
    await query("DELETE FROM iam.organization WHERE id=$1", organizationId);
    expect(
      await query("SELECT id FROM iam.auth_realm WHERE id IN ($1,$2)", a.realmId, b.realmId),
    ).toHaveLength(0);
    expect(await query("SELECT id FROM iam.auth_user WHERE email=$1", "same@example.test")).toEqual(
      [{ id: owner.id }],
    );
    await query("DELETE FROM iam.auth_user WHERE id=$1", owner.id);
    expect(await query("SELECT id FROM iam.platform_user WHERE id=$1", owner.id)).toEqual([]);
  });

  it("SC-7zrj lets a second user sign in during an application identity write or unlink", async () => {
    await start();
    const { a } = await applications("locks");
    const manager = iamTransactions(fixture.db);
    const admin = new ApplicationUserRepository(
      fixture.db,
      manager,
      a.id,
      new ApplicationAuthLiveStateInvalidationBus(),
    );
    const actor = await a.users.create({ id: "locks-one", email: "one@example.test" });
    const other = await a.users.create({ id: "locks-two", email: "two@example.test" });
    await fixture.db.insert(account).values(
      ["google", "github"].map((providerId) => ({
        id: "locks-" + providerId,
        providerId,
        userId: actor.id,
        accountId: actor.id,
        realmId: a.realmId,
      })),
    );
    const signIn = (id: string) =>
      fixture.second.transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL lock_timeout = '1s'`);
        await tx.insert(session).values({
          id,
          token: id,
          realmId: a.realmId,
          userId: other.id,
          expiresAt: fromEpochMilliseconds(Date.now() + 60_000),
        });
      });
    const target = eq(applicationUser.id, actor.id);
    await manager.run(async () => {
      expect(await a.users.change(target, { firstName: "Changed" }, false)).toHaveLength(1);
      await signIn("during-change");
    });
    await manager.run(async () => {
      expect(await admin.unlinkAdminAccount(actor.id, "locks-google")).toMatchObject({
        status: "unlinked",
      });
      await signIn("during-unlink");
    });
    await manager.run(async () => {
      expect(await a.users.change(target, null, false)).toHaveLength(1);
      await signIn("during-delete");
    });
  });

  it("SC-c9a6 accepts an application address for a platform credential change", async () => {
    const realmId = await start();
    const { a } = await applications("credentials");
    const address = "shared-login@example.test";
    const app = await a.users.create({ id: "login-app", email: address });
    const owner = await platform().create({ id: "login-owner", email: "prior@example.test" });
    const currentPassword = "current-password";
    await fixture.db.insert(account).values({
      id: "login-credential",
      realmId,
      userId: owner.id,
      accountId: owner.id,
      providerId: "credential",
      password: await hashPassword(currentPassword),
    });
    await createSession(a.realmId, app.id, "app-login");
    const server = await realmHttp(fixture, { settings });
    const subject = await platformSubject(server, "prior@example.test", currentPassword).finally(
      () => server.close(),
    );
    const current = subject.grant.sessionId;
    const runtime = await testRealmFactory(fixture.db).resolve({ kind: "platform" });
    const accounts = new AuthAccountRepository(
      fixture.db,
      testMail(async () => {}),
    );
    const input = accountCommand(runtime.policy, "email/change", {
      newEmail: " Shared-Login@Example.test ",
      currentPassword,
    });
    if (input.operation !== "email/change") {
      throw new Error("Missing email change");
    }
    const change = (sessionId: string) =>
      accounts.change(runtime, { ...subject, grant: { ...subject.grant, sessionId } }, input);
    await expect(change("app-login")).rejects.toMatchObject({ code: "invalid_token" });
    await expect(change(current)).resolves.toMatchObject({ status: "email_changed" });
    expect(
      await query(
        "SELECT u.id,s.id AS session FROM iam.auth_user u JOIN iam.auth_session s ON s.realm_id=u.realm_id AND s.user_id=u.id WHERE u.email=$1 ORDER BY u.id",
        address,
      ),
    ).toEqual([
      { id: app.id, session: "app-login" },
      { id: owner.id, session: current },
    ]);
  });

  it("SC-tm14 preserves precise session deadlines through both scoped Better Auth adapters", async () => {
    const platformId = await start();
    const { a, organizationId } = await applications("precise");
    for (const realm of [
      { kind: "platform", id: platformId },
      { kind: "application", id: a.realmId, applicationId: a.id, organizationId },
    ] as const) {
      const adapter = createScopedDrizzleAdapter(fixture.db, realm, {
        keyring,
        emailVerificationRequired: false,
        signInProviders: new Set(["credential"]),
      })({});
      const id = "precise-" + realm.kind;
      await (realm.kind === "platform" ? platform() : a.users).create({
        id,
        email: id + "@example.test",
      });
      await createSession(realm.id, id, id);
      const where = [{ field: "id", value: id }];
      const seed = async (value: string) =>
        query("UPDATE iam.auth_session SET expires_at=$2::timestamptz WHERE id=$1", id, value);
      const exact = async (value: string) =>
        expect(
          await query(
            "SELECT expires_at=$2::timestamptz AS exact FROM iam.auth_session WHERE id=$1",
            id,
            value,
          ),
        ).toEqual([{ exact: true }]);
      const first = "2035-02-01T10:00:00.123456Z",
        next = "2035-02-01T10:00:00.123457Z";
      await seed(first);
      const record = await adapter.findOne<{ expiresAt: Date; createdAt: Date }>({
        model: "session",
        where,
      });
      expect(record!.expiresAt).toBeInstanceOf(Date);
      await adapter.update({ model: "session", where, update: { ipAddress: "192.0.2.1" } });
      await exact(first);
      await seed(next);
      await adapter.transaction(async (tx) => {
        await tx.update({
          model: "session",
          where,
          update: {
            ipAddress: "192.0.2.2",
            createdAt: record!.createdAt,
            expiresAt: record!.expiresAt,
          },
        });
        await tx.updateMany({
          model: "session",
          where,
          update: { userAgent: "test", expiresAt: record!.expiresAt },
        });
      });
      await exact(next);
      const renewed = "2035-02-01T10:00:00.123000Z";
      await adapter.update({
        model: "session",
        where,
        update: { expiresAt: new Date(renewed), updatedAt: new Date() },
      });
      await exact(renewed);
    }
  });

  it("applies joined profile filters before paging, updates partial names, isolates social images and supports bulk deletion", async () => {
    await start();
    const options = {
      user: {
        additionalFields: {
          firstName: { type: "string" as const, required: false },
          lastName: { type: "string" as const, required: false },
        },
      },
    };
    const adapter = createScopedDrizzleAdapter(
      fixture.db,
      { kind: "platform", id: await start() },
      { keyring, emailVerificationRequired: false, signInProviders: new Set(["credential"]) },
    )(options);
    const { a } = await applications("pages");
    await a.users.create({ id: "separate-page", name: "B Profile", email: "b@example.test" });
    for (const first of ["C", "A", "B"]) {
      await adapter.create({
        model: "user",
        data: {
          name: first + " Profile",
          email: first.toLowerCase() + "@example.test",
          image: "https://cdn.example.test/avatar",
          emailVerified: false,
        },
      });
    }
    const filter = [{ field: "lastName", value: "Profile" }];
    expect(await adapter.count({ model: "user", where: filter })).toBe(3);
    const page = await adapter.findMany({
      model: "user",
      where: filter,
      sortBy: { field: "firstName", direction: "asc" },
      limit: 1,
      offset: 1,
      select: ["name", "email"],
    });
    expect(page).toEqual([{ name: "B Profile", email: "b@example.test" }]);
    await adapter.update({
      model: "user",
      where: [{ field: "email", value: "b@example.test" }],
      update: { firstName: "Bee" },
    });
    expect(
      await query(
        "SELECT name,avatar_file_id,image FROM iam.platform_identity WHERE email='b@example.test'",
      ),
    ).toEqual([
      { name: "Bee Profile", avatar_file_id: null, image: "https://cdn.example.test/avatar" },
    ]);
    expect(
      await adapter.updateMany({ model: "user", where: filter, update: { lastName: "Changed" } }),
    ).toBe(3);
    await adapter.delete({ model: "user", where: [{ field: "firstName", value: "A" }] });
    expect(
      await adapter.deleteMany({ model: "user", where: [{ field: "lastName", value: "Changed" }] }),
    ).toBe(2);
    expect(
      await query("SELECT name FROM iam.application_identity WHERE id='separate-page'"),
    ).toEqual([{ name: "B Profile" }]);
  });

  it("SC-op61 SC-7zra verifies the address before competing bootstrap attempts", async () => {
    await start();
    const { a } = await applications("grant");
    const email = "admin@example.test";
    const id = "candidate";
    await platform().create({ id, email });
    await a.users.create({ id: "app-candidate", email, emailVerified: true });
    const bootstrap = (userId = id, db = fixture.db) =>
      bootstrapOperator(iamTransactions(db), userId, "operator");
    expect(() => bootstrapOperator(iamTransactions(fixture.db), id, " ")).toThrow(/Operator ID/);
    expect(await bootstrap()).toBe(false);
    expect(await bootstrap("app-candidate")).toBe(false);
    expect(() => new PlatformEmailVerification(fixture.db, true)).toThrow("SMTP");
    let code = "";
    const mail = new PlatformEmailVerification(
      fixture.db,
      false,
      testMail(async (address, token) => {
        if (address === email) {
          code = token;
        }
      }),
    );
    await mail.request(" ADMIN@example.test ");
    expect(code.length).toBe(43);
    expect(
      await query("SELECT id FROM iam.auth_verification WHERE value=$1 OR identifier=$1", code),
    ).toHaveLength(0);
    expect((await Promise.all([mail.confirm(code), mail.confirm(code)])).sort()).toEqual([
      false,
      true,
    ]);
    await platform().create({
      id: "second-owner",
      email: "second@example.test",
      emailVerified: true,
    });
    const decisions = await Promise.all([bootstrap(), bootstrap("second-owner", fixture.second)]);
    expect(decisions.sort()).toEqual([false, true]);
    expect(await query("SELECT user_id FROM iam.operator_assignment")).toHaveLength(1);
    await expect(
      query(
        "UPDATE iam.auth_user SET status='blocked' WHERE id IN (SELECT user_id FROM iam.operator_assignment)",
      ),
    ).rejects.toThrow("LAST_OPERATOR_OWNER");
  });

  it("stops a populated installation before dropping a legacy relation or reporting any user value", async () => {
    const guarded = await realmDatabase(url!, async (pool, migration) => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(
          `INSERT INTO iam."user"(id,email,name) VALUES ('old','private@example.test','Example')`,
        );
        await client.query("SAVEPOINT populated");
        await expect(client.query(migration)).rejects.toMatchObject({
          message:
            'IAM Realm installation requires empty identity and authentication tables (iam."user")',
        });
        await client.query("ROLLBACK TO populated");
        expect(
          (await client.query(`SELECT count(*)::int AS users FROM iam."user"`)).rows[0].users,
        ).toBe(1);
      } finally {
        await client.query("ROLLBACK");
        client.release();
      }
    });
    await guarded.close();
  });

  for (const method of ["createApplication", "provisionApplication"] as const) {
    it.each(["creation", "closure"])(
      "serializes " + method + " with organization deletion when %s locks first",
      async (first) => {
        const [{ id: organizationId }] = await query(
          "INSERT INTO iam.organization(name,display_name) VALUES($1,$1) RETURNING id",
          method.toLowerCase() + "-" + first,
        );
        const createFirst = first === "creation";
        const creator = createFirst ? fixture.db : fixture.second;
        const closer = createFirst ? fixture.second : fixture.db;
        const manager = iamTransactions(creator);
        const organizations = new OrganizationRepository(closer, iamTransactions(closer));
        const apps = new ApplicationAuthAdminMutationRepository(creator, manager, keyring);
        const configurations = new ApplicationAuthConfigurationRepository(
          creator,
          manager,
          keyring,
          new ApplicationAuthLiveStateInvalidationBus(),
        );
        const applicationId = await apps.allocateApplicationId();
        const input = { organizationId, name: "testapp", displayName: "Test" };
        const create = () =>
          method === "createApplication"
            ? apps.createApplication({ ...input, applicationId, managementMode: "organization" })
            : configurations.provisionApplication(input);
        const close = () =>
          iamTransactions(closer).run(async () => {
            await claimed(iamTransactions(closer).getConnection(), { organizationId });
            return organizations.delete(organizationId);
          });

        const locked = Promise.withResolvers<void>();
        const release = Promise.withResolvers<void>();
        const holding = iamTransactions(fixture.db).run(async () => {
          if (createFirst) {
            await create();
          } else {
            expect(await close()).toBe(true);
          }
          locked.resolve();
          await release.promise;
        });
        holding.catch(locked.reject);
        await locked.promise;
        const waiting = (createFirst ? close() : create()).catch((error: unknown) => error);
        let blocked = false;
        try {
          const deadline = Date.now() + 3000;
          while (Date.now() < deadline) {
            const rows = await query(`SELECT 1 FROM pg_stat_activity
            WHERE datname=current_database() AND application_name='iam_test_second'
              AND wait_event_type='Lock' AND cardinality(pg_blocking_pids(pid))>0`);
            if (rows.length) {
              blocked = true;
              break;
            }
            await delay(10);
          }
        } finally {
          release.resolve();
          await holding;
        }
        const result = await waiting;
        expect(blocked).toBe(true);
        const rows = await query(
          `SELECT a.deleted_at IS NOT NULL AS archived, r.enabled
        FROM iam.application a JOIN iam.auth_realm r ON r.application_id=a.id
        WHERE a.organization_id=$1`,
          organizationId,
        );
        if (createFirst) {
          expect(result).toBe(true);
          expect(rows).toEqual([{ archived: true, enabled: false }]);
        } else {
          expect(result).toEqual(new Error("Active organization does not exist"));
          expect(rows).toEqual([]);
        }
      },
    );
  }

  it("rolls a service-managed client back with its application and gives it only its own active realm", async () => {
    await start();
    const manager = iamTransactions(fixture.db);
    const administration = new ApplicationAuthAdminMutationRepository(fixture.db, manager, keyring);
    const clients = new ApplicationOAuthClientRepository(fixture.db, manager);
    const [{ id: organizationId }] = await query(
      "INSERT INTO iam.organization(name,display_name) VALUES('managed','Managed') RETURNING id",
    );
    const [{ id: applicationId }] = await query("SELECT uuidv7() AS id");
    const input = {
      applicationId,
      organizationId,
      name: "managed",
      displayName: "Managed",
      managementMode: "service" as const,
      applicationAuth: {
        origin: "https://web.example.test",
        redirectUri: "https://web.example.test/callback",
        defaultLocale: "en" as const,
        emailVerificationRequired: false,
        clientId: "managed-client",
        clientSecretHash: new OAuthClientSecretCodec().hash(settings.clientSecret),
        actorId: "fixture",
      },
    };
    await query(
      "ALTER TABLE iam.oauth_client ADD CONSTRAINT simulated_failure CHECK(client_id <> 'managed-client')",
    );
    await expect(administration.createApplication(input)).rejects.toThrow();
    expect(await query("SELECT id FROM iam.application WHERE id=$1", applicationId)).toHaveLength(
      0,
    );
    expect(
      await query("SELECT id FROM iam.auth_realm WHERE application_id=$1", applicationId),
    ).toHaveLength(0);
    await query("ALTER TABLE iam.oauth_client DROP CONSTRAINT simulated_failure");
    const created = await administration.createApplication(input);
    expect(created.configuration.realmEnabled).toBe(true);
    const managedRealm = {
      kind: "application" as const,
      id: created.configuration.realmId,
      applicationId,
      organizationId: input.organizationId,
    };
    expect(await clients.findActivePolicy(managedRealm, "managed-client")).toMatchObject({
      realmId: managedRealm.id,
      scopes: ["openid", "profile", "email", "offline_access"],
    });
    expect(await clients.findActivePolicy(managedRealm, "zaytra-admin")).toBeNull();
    expect(
      await query(
        "SELECT realm_id,public,skip_consent,require_pkce,token_endpoint_auth_method FROM iam.oauth_client WHERE client_id='managed-client'",
      ),
    ).toEqual([
      {
        realm_id: created.configuration.realmId,
        public: false,
        skip_consent: true,
        require_pkce: true,
        token_endpoint_auth_method: "client_secret_basic",
      },
    ]);
    await expect(
      query("DELETE FROM iam.auth_realm WHERE application_id=$1", applicationId),
    ).rejects.toMatchObject({ code: "23503" });
  });
  it("SC-i4au SC-i4ae shares the final identity slot across imports and interactive creation", async () => {
    const { organizationId, a, b } = await applications("capacity");
    await seedOrganizationPolicy(fixture.db, organizationId, { "iam.applicationUsers": 1 });
    const adapter = createScopedDrizzleAdapter(
      fixture.second,
      { kind: "application", id: b.realmId, applicationId: b.id, organizationId },
      { keyring, emailVerificationRequired: false, signInProviders: new Set(["credential"]) },
    )({});
    const results = await Promise.allSettled([
      a.users.create({ id: "imported", email: "imported@example.test" }),
      adapter.create({
        model: "user",
        data: { name: "Registration", email: "registration@example.test", emailVerified: false },
      }),
    ]);
    expect(results.filter((item) => item.status === "fulfilled")).toHaveLength(1);
    expect(results.find((item) => item.status === "rejected")).toMatchObject({
      reason: { body: { code: "LIMIT_EXCEEDED" } },
    });
    const users = await query(
      "select id from iam.auth_user where realm_id in ($1,$2)",
      a.realmId,
      b.realmId,
    );
    expect(users).toHaveLength(1);
    await platform().create({ id: "independent", email: "independent@example.test" });
    await query("delete from iam.auth_user where id=$1", users[0].id);
    await a.users.create({ id: "replacement", email: "replacement@example.test" });
  });
});
