import { testMail } from "./support/realmFactory.js";
import { beforeAll, beforeEach, afterAll, describe, expect, it, jest } from "@jest/globals";
import type { Pool } from "pg";
import { realmDatabase, platformSettings, type RealmDatabase } from "./support/realmDatabase.js";
import { realmHttp, platformSubject, type AuthServer } from "./support/realmHttp.js";
import type { AuthRealmRuntime } from "../auth/AuthRealmFactory.js";
import { accountCommand } from "../auth/accountCommands.js";
import { bootstrapOperator } from "../repositories/user/operatorAccess.js";
import { iamTransactions } from "../infrastructure/db/database.js";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { iamTags } from "@zaytra/cache";
import { AuthSessionRepositoryFactory } from "../repositories/auth-session/AuthSessionRepository.js";
import { AuthAccountRepository } from "../repositories/AuthAccountRepository.js";

const url = process.env.IAM_CREDENTIAL_TEST_DATABASE_URL;
const integration = url ? describe : describe.skip;
integration("platform credentials PostgreSQL", () => {
  let pool: Pool;
  let repository: AuthAccountRepository;
  let runtime: AuthRealmRuntime;
  let originalHash: string;
  let fixture: RealmDatabase;
  let realm: string;
  let server: AuthServer;
  const subjects = new Map<string, Awaited<ReturnType<typeof platformSubject>>>();
  let current: string;
  let other: string;
  let secondSession: string;
  const first = "credential-test-user-1";
  const second = "credential-test-user-2";
  beforeAll(async () => {
    fixture = await realmDatabase(url!);
    pool = fixture.pool;
    server = await realmHttp(fixture, { settings: platformSettings() });
    realm = server.realmId;
    runtime = await server.kernel.authRealms.resolve({ kind: "platform" });
    repository = new AuthAccountRepository(fixture.db, {
      available: async () => false,
      enqueue: async () => {
        throw new Error("Offline");
      },
    });
    originalHash = await hashPassword("original-password");
  });
  beforeEach(async () => {
    subjects.clear();
    await pool.query("DELETE FROM iam.auth_user WHERE id = ANY($1)", [[first, second]]);
    for (const [id, email] of [
      [first, "credential-first@example.test"],
      [second, "credential-second@example.test"],
    ]) {
      await pool.query(
        "INSERT INTO iam.auth_user (id,realm_id,email,email_verified) VALUES ($1,$3,$2,true)",
        [id, email, realm],
      );
      await pool.query("INSERT INTO iam.platform_user(id,realm_id) VALUES ($1,$2)", [id, realm]);
      await pool.query(
        "INSERT INTO iam.auth_account (id,user_id,account_id,provider_id,password,realm_id) VALUES ($1,$1,$1,'credential',$2,$3)",
        [id, originalHash, realm],
      );
      async function signIn() {
        const subject = await platformSubject(server, email, "original-password");
        const sid = subject.grant.sessionId;
        subjects.set(sid, subject);
        return sid;
      }
      if (id === first) {
        current = await signIn();
        other = await signIn();
      } else {
        secondSession = await signIn();
      }
    }
  });
  afterAll(async () => {
    await server?.close();
    await fixture?.close();
  });
  function change(
    userId: string,
    sessionId: string,
    operation: "password/change" | "email/change" | "email/confirm",
    body: object,
    accounts = repository,
  ) {
    const command = accountCommand(runtime.policy, operation, body);
    if (command.operation !== operation) {
      throw new Error("Unexpected account command");
    }
    const subject = subjects.get(sessionId)!;
    return accounts.change(runtime, { ...subject, grant: { ...subject.grant, userId } }, command);
  }
  const password = { currentPassword: "original-password", newPassword: "replacement-password" };
  const email = {
    confirm_uri: "http://localhost:3000/confirm",
    currentPassword: password.currentPassword,
    newEmail: " Changed@Example.test ",
  };
  it("rejects account changes after database expiry when the IAM clock lags", async () => {
    const sessions = new AuthSessionRepositoryFactory(
      fixture.db,
      iamTransactions(fixture.db),
    ).forRealm(runtime.realm);
    const owner = subjects.get(current)!;
    expect(await sessions.validate(first, current)).not.toBeNull();
    await pool.query(
      "UPDATE iam.auth_session SET expires_at=clock_timestamp()-interval '10 seconds' WHERE id=$1",
      [current],
    );
    jest.useFakeTimers({
      now: Date.now() - 60_000,
      doNotFake: [
        "nextTick",
        "setImmediate",
        "clearImmediate",
        "setTimeout",
        "clearTimeout",
        "setInterval",
        "clearInterval",
        "queueMicrotask",
        "performance",
        "hrtime",
      ],
    });
    try {
      await expect(
        repository.change(runtime, owner, { operation: "sessions/revoke-all" }),
      ).rejects.toMatchObject({ status: 401, code: "invalid_token" });
      expect(await sessions.validate(first, current)).toBeNull();
    } finally {
      jest.useRealTimers();
    }
    expect(await sessions.validate(first, other)).not.toBeNull();
  });

  it("reports a changed policy without invalidating a live session", async () => {
    const stale = { ...runtime, configurationRevision: runtime.configurationRevision + 1 };
    const owner = subjects.get(current)!;
    const unavailable = { status: 503, code: "temporarily_unavailable" };
    await expect(repository.sessions(stale, owner)).rejects.toMatchObject(unavailable);
    await expect(
      repository.change(stale, owner, { operation: "sessions/revoke-all" }),
    ).rejects.toMatchObject(unavailable);
    expect((await repository.sessions(runtime, owner)).sessions).toHaveLength(2);
    await expect(
      repository.sessions(runtime, { ...owner, grant: { ...owner.grant, sessionId: "missing" } }),
    ).rejects.toMatchObject({ status: 401, code: "invalid_token" });
  });

  it("detaches a deleted client owner and preserves the realm", async () => {
    await pool.query("UPDATE iam.oauth_client SET user_id=$1 WHERE realm_id=$2", [first, realm]);
    await pool.query("DELETE FROM iam.auth_user WHERE id=$1", [first]);
    expect(
      (await pool.query("SELECT user_id FROM iam.oauth_client WHERE realm_id=$1", [realm])).rows,
    ).toEqual([{ user_id: null }]);
  });

  it("SC-c9a1: a wrong password does not change credentials and sessions", async () => {
    await expect(
      change(first, current, "password/change", { ...password, currentPassword: "wrong" }),
    ).rejects.toMatchObject({ code: "invalid_credentials" });
    expect(
      (await pool.query("SELECT password FROM iam.auth_account WHERE user_id=$1", [first])).rows[0]
        .password,
    ).toBe(originalHash);
    expect(
      (await pool.query("SELECT id FROM iam.auth_session WHERE user_id=$1", [first])).rows,
    ).toHaveLength(2);
  });
  it("SC-c9a2: a password change keeps the current session and revokes the others", async () => {
    await expect(change(first, current, "password/change", password)).resolves.toEqual({
      status: "password_changed",
    });
    const hash = (
      await pool.query("SELECT password FROM iam.auth_account WHERE user_id=$1", [first])
    ).rows[0].password;
    expect(await verifyPassword({ hash, password: "replacement-password" })).toBe(true);
    expect(await verifyPassword({ hash, password: "original-password" })).toBe(false);
    expect(
      (await pool.query("SELECT id FROM iam.auth_session WHERE user_id=$1", [first])).rows,
    ).toEqual([{ id: current }]);
    // The user tag version was bumped in the change transaction.
    const version = await pool.query("SELECT version FROM cache.tag_versions WHERE tag = $1", [
      iamTags.user(first),
    ]);
    expect(version.rows).toHaveLength(1);
  });
  it("SC-c9a3: a new email is normalized and loses the previous verification", async () => {
    await expect(change(first, current, "email/change", email)).resolves.toMatchObject({
      status: "email_changed",
    });
    expect(
      (await pool.query("SELECT email,email_verified FROM iam.auth_user WHERE id=$1", [first]))
        .rows[0],
    ).toEqual({ email: "changed@example.test", email_verified: false });
  });
  it("SC-c9a4: concurrent changes to the same email have a single winner", async () => {
    const results = await Promise.allSettled(
      [first, second].map((id) =>
        change(id, id === first ? current : secondSession, "email/change", {
          ...email,
          newEmail: "shared@example.test",
        }),
      ),
    );
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.find((result) => result.status === "rejected")?.reason).toMatchObject({
      code: "email_unavailable",
    });
  });
  it("SC-c9a5: another user's or an expired session does not allow the change", async () => {
    await expect(change(first, secondSession, "email/change", email)).rejects.toMatchObject({
      code: "invalid_token",
    });
    await pool.query(
      "UPDATE iam.auth_session SET expires_at=now()-interval '1 second' WHERE id=$1",
      [current],
    );
    await expect(change(first, current, "email/change", email)).rejects.toMatchObject({
      code: "invalid_token",
    });
  });

  it("SC-op64 an unverified replacement that commits first prevents assignment", async () => {
    await change(first, current, "email/change", email);
    expect(await bootstrapOperator(iamTransactions(fixture.second), first, "fixture")).toBe(false);
    expect(
      (await pool.query("SELECT email_verified FROM iam.auth_user WHERE id=$1", [first])).rows,
    ).toEqual([{ email_verified: false }]);
  });

  it("SC-op74 a former operator follows the email policy of the realm", async () => {
    const mail = new AuthAccountRepository(
      fixture.db,
      testMail(async () => {}),
    );
    const replace = (newEmail: string) =>
      change(first, current, "email/change", { ...email, newEmail }, mail);
    await pool.query(
      `INSERT INTO iam.operator_assignment (user_id,role,assigned_by,purpose,expires_at)
       VALUES ($1,'Support','test','Ticket 7',now()+interval '1 hour')`,
      [first],
    );
    await expect(replace("operator@example.test")).resolves.toEqual({
      status: "verification_required",
    });
    await pool.query(
      "UPDATE iam.operator_assignment SET expires_at=now()-interval '1 second' WHERE user_id=$1",
      [first],
    );
    await expect(replace("former@example.test")).resolves.toMatchObject({
      status: "email_changed",
    });
    expect(
      (await pool.query("SELECT email,pending_email FROM iam.auth_user WHERE id=$1", [first])).rows,
    ).toEqual([{ email: "former@example.test", pending_email: null }]);
    await pool.query("DELETE FROM iam.operator_assignment WHERE user_id=$1", [first]);
  });

  it("SC-op64 SC-7zre an operator retains the verified address until the same session confirms its replacement", async () => {
    let code = "";
    const mail = new AuthAccountRepository(
      fixture.db,
      testMail(async (recipient, link, replacement) => {
        if (replacement && recipient === "replacement@example.test") {
          code = new URL(link).searchParams.get("ticket")!;
        }
      }),
    );
    const input = { ...email, newEmail: "Replacement@example.test" };
    const manager = iamTransactions(fixture.db);
    // Launch the competing change outside the transaction's async context.
    let release!: () => void;
    const assigned = new Promise<void>((resolve) => {
      release = resolve;
    });
    const concurrent = assigned.then(() => change(first, current, "email/change", input));
    const rejected = expect(concurrent).rejects.toMatchObject({ code: "delivery_unavailable" });
    await manager.run(async () => {
      expect(await bootstrapOperator(manager, first, "test")).toBe(true);
      release();
    });
    await rejected;
    const offline = new AuthAccountRepository(
      fixture.db,
      testMail(async () => {
        throw new Error("Offline");
      }),
    );
    await expect(change(first, current, "email/change", input, offline)).rejects.toMatchObject({
      code: "delivery_unavailable",
    });
    expect(
      (await pool.query("SELECT pending_email FROM iam.auth_user WHERE id=$1", [first])).rows,
    ).toEqual([{ pending_email: null }]);
    await expect(change(first, current, "email/change", input, mail)).resolves.toEqual({
      status: "verification_required",
    });
    const read = async () =>
      (
        await pool.query(
          "SELECT email,email_verified,pending_email,credentials_version FROM iam.auth_user WHERE id=$1",
          [first],
        )
      ).rows[0];
    expect(await read()).toMatchObject({
      email: "credential-first@example.test",
      email_verified: true,
      pending_email: "replacement@example.test",
    });
    const confirm = (id: string) => change(first, id, "email/confirm", { ticket: code }, mail);
    await expect(confirm(other)).rejects.toMatchObject({ code: "invalid_ticket" });
    await expect(confirm(current)).resolves.toMatchObject({ status: "email_changed" });
    await expect(confirm(current)).rejects.toMatchObject({ code: "invalid_ticket" });
    expect(await read()).toEqual({
      email: "replacement@example.test",
      email_verified: true,
      pending_email: null,
      credentials_version: 2,
    });
    expect(
      (await pool.query("SELECT id FROM iam.auth_session WHERE user_id=$1", [first])).rows,
    ).toEqual([{ id: current }]);
  });
});
