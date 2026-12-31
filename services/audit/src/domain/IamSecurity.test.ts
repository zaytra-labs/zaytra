import { businessPoolOptions } from "@zaytra/service-runtime";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../repositories/models/index.js";
import { assertIamSecurityReady, recordIamSecurity } from "../repositories/IamSecurity.js";
import { auditFailureCode } from "../infrastructure/auditFailureCode.js";
import { createSecurityStore } from "../infrastructure/db/database.js";
import { IamReconciler, reconcileIamSecurity } from "../repositories/IamReconciliation.js";
import { authorizeProbe, iamSecurityInput } from "./IamSecurity.js";
import { persistPlatformAction, platformAction } from "./PlatformAction.js";

test("SC-s7rd only logs safe status codes for storage and broker failures", () => {
  const internal = Object.assign(new Error("private query"), { code: "55P03" });
  assert.equal(auditFailureCode(new Error("private parameters", { cause: internal })), "55P03");
  const invalid = Object.assign(new Error("secret"), { code: "BROKER_PRIVATE_DATA" });
  assert.equal(auditFailureCode(invalid), "AUDIT_STORAGE_ERROR");
  const timeout = Object.assign(new Error("timeout"), { code: "BROKER_DEADLINE_EXCEEDED" });
  assert.equal(auditFailureCode(timeout), "BROKER_DEADLINE_EXCEEDED");
});

const iam = { caller: { service: "iam", kind: "action" } } as const;
const instanceId = "primary";
const id = randomUUID();
const start = {
  schemaVersion: 1,
  eventId: id,
  attemptId: id,
  phase: "started",
  category: "platform_auth_security",
  realmKind: "platform",
  realmId: randomUUID(),
  keyVersion: 1,
  mode: "platform",
  action: "sign_in",
  actorType: "anonymous",
  providerEntered: false,
  outcome: "started",
  reasonCategory: "started",
  safeDiff: { channel: "headless", method: "password" },
};
const result = {
  ...start,
  eventId: randomUUID(),
  phase: "result",
  outcome: "failure",
  providerEntered: true,
  reasonCategory: "invalid_credentials",
};
const effect = {
  ...start,
  eventId: randomUUID(),
  phase: "effect",
  action: "session_created",
  outcome: "pending",
  reasonCategory: "pending",
  actorType: "platform_user",
  actorId: "a".repeat(64),
  transaction: { source: randomUUID(), xid: "123" },
};
const admin = {
  schemaVersion: 1,
  eventId: randomUUID(),
  phase: "administration",
  occurredAt: new Date().toISOString(),
  category: "application_auth_admin",
  action: "oauth_client_secret_rotate",
  targetType: "oauth_client",
  targetId: "b".repeat(64),
  actorType: "platform_admin",
  actorId: "a".repeat(64),
  requestId: "c".repeat(64),
  organizationId: randomUUID(),
  applicationId: randomUUID(),
  safeDiff: { changedFields: ["clientSecret"] },
  outcome: "pending",
  reasonCategory: "pending",
  transaction: { source: effect.transaction.source, xid: "456" },
};

function parse(event: unknown) {
  return iamSecurityInput({ instanceId, event }, iam, instanceId);
}

test("SC-s7wr restricts the writer, instance and probe to direct IAM actions", () => {
  for (const ctx of [
    { caller: { service: "other", kind: "action" } } as const,
    { caller: { service: "iam", kind: "event" } } as const,
    { ...iam, eventHandler: true } as const,
  ]) {
    assert.throws(() => iamSecurityInput({ instanceId, event: start }, ctx, instanceId));
    assert.throws(() => authorizeProbe({ instanceId }, ctx, instanceId));
  }
  assert.throws(() => iamSecurityInput({ instanceId, event: start }, iam, "another"));
  assert.throws(() => authorizeProbe({ instanceId, event: start }, iam, instanceId));
  assert.doesNotThrow(() => authorizeProbe({ instanceId }, iam, instanceId));
});

test("SC-h8pv accepts account actions without passwords or profile data", () => {
  for (const action of ["credentials_set", "profile_update"]) {
    const event = {
      ...start,
      action,
      category: "application_auth_security",
      mode: "application",
      realmKind: "application",
      organizationId: randomUUID(),
      applicationId: randomUUID(),
      safeDiff: { channel: "headless" },
    };
    assert.doesNotThrow(() => parse(event));
    assert.throws(() => parse({ ...event, safeDiff: { ...event.safeDiff, password: "private" } }));
    assert.throws(() => parse({ ...event, safeDiff: { ...event.safeDiff, name: "private" } }));
  }
});

test("SC-ad17 accepts the attempt and the result of a command that a service requested", () => {
  const { transaction: _tx, ...metadata } = admin;
  const commandAttemptId = randomUUID();
  const started = {
    ...metadata,
    action: "application_user_privacy_delete",
    targetType: "application_user",
    actorType: "external_service",
    eventId: commandAttemptId,
    commandAttemptId,
    safeDiff: {},
    outcome: "started",
    reasonCategory: "started",
  };
  const finished = {
    ...started,
    eventId: randomUUID(),
    safeDiff: { changedFields: ["status", "sessions", "linkedAccount"] },
    outcome: "success",
    reasonCategory: "success",
  };
  assert.doesNotThrow(() => parse(started));
  assert.doesNotThrow(() => parse(finished));
  assert.throws(() => parse({ ...started, actorType: "anonymous" }));
});

test("SC-s7wr rejects free text, untrusted scope, secrets and producer-supplied commit decisions", () => {
  for (const invalid of [
    { ...start, organizationId: randomUUID() },
    { ...result, actorId: "raw", actorType: "platform_user" },
    { ...result, reasonCategory: "untrusted payload" },
    { ...result, safeDiff: { ...result.safeDiff, code: "private" } },
    { ...effect, outcome: "committed" },
    { ...effect, phase: "resolution" },
    { ...effect, transaction: undefined },
    { ...admin, actorId: null },
    { ...admin, action: "provider_validate" },
    { ...admin, targetId: "client secret" },
    { ...admin, safeDiff: { clientSecret: "private" } },
    { ...admin, safeDiff: { changedFields: ["authorization"] } },
    { ...admin, safeDiff: { redirectUris: ["https://example.test/"] } },
  ]) {
    assert.throws(() => parse(invalid), {
      message: "IAM_AUDIT_INVALID",
      code: "IAM_AUDIT_INVALID",
    });
  }
  for (const event of [
    start,
    result,
    effect,
    admin,
    {
      ...result,
      action: "factor_challenge",
      outcome: "success",
      reasonCategory: "verification_required",
    },
    {
      ...start,
      category: "application_auth_security",
      mode: "application",
      realmKind: "application",
      organizationId: admin.organizationId,
      applicationId: admin.applicationId,
    },
  ]) {
    assert.deepEqual(parse(event), event);
  }
});

const url = process.env.AUDIT_TEST_DATABASE_URL;
async function withJournal(run: (pool: Pool) => Promise<void>) {
  const name = "audit_test_" + randomUUID().replaceAll("-", "");
  const maintenance = new Pool({ connectionString: url, max: 1 });
  const connection = new URL(url!);
  connection.pathname = "/" + name;
  const pool = new Pool({ ...businessPoolOptions, connectionString: connection.toString() });
  try {
    await maintenance.query("CREATE DATABASE " + name);
    try {
      for (const file of [
        "0000_foundation__schema",
        "0001_foundation__iam_security",
        "0002_foundation__security_history",
      ]) {
        await pool.query(
          await readFile("migrations/domains/0000_foundation/" + file + ".sql", "utf8"),
        );
      }
      await run(pool);
    } finally {
      await pool.end();
      await maintenance.query("DROP DATABASE " + name);
    }
  } finally {
    await maintenance.end();
  }
}

test(
  "SC-s7jr SC-s7rc SC-s7ag one private journal retains interrupted attempts and resolved changes",
  {
    skip: !url,
  },
  () =>
    withJournal(async (pool) => {
      const db = drizzle(pool, { schema });
      const write = (raw: unknown) => recordIamSecurity(db, instanceId, parse(raw));
      await assertIamSecurityReady(db, instanceId);
      assert.equal((await pool.query("SELECT * FROM audit.platform_audit_entries")).rowCount, 0);
      await assert.rejects(write(result), /ATTEMPT_MISMATCH/);
      await Promise.all([write(start), write(start)]);
      await assert.rejects(write({ ...start, action: "sign_up" }), /CONFLICT/);
      await assert.rejects(write({ ...result, mode: "ops" }), /ATTEMPT_MISMATCH/);
      await assert.rejects(write({ ...effect, keyVersion: 2 }), /ATTEMPT_MISMATCH/);
      await Promise.all([write(effect), write(admin), write(admin)]);
      const attempts = () =>
        pool.query("SELECT outcome, finished_at FROM audit.iam_security_attempts");
      assert.deepEqual((await attempts()).rows, [{ outcome: "unknown", finished_at: null }]);
      const changes = async () =>
        (await pool.query("SELECT action, outcome FROM audit.iam_security_changes ORDER BY action"))
          .rows;
      assert.deepEqual(await changes(), [
        { action: admin.action, outcome: "unknown" },
        { action: effect.action, outcome: "unknown" },
      ]);
      await assert.rejects(
        reconcileIamSecurity(db, instanceId, async () => ({
          instanceId,
          transactions: [],
        })),
        /STATUS_MISMATCH/,
      );
      const resolve = () =>
        reconcileIamSecurity(db, instanceId, async (input) => ({
          instanceId,
          transactions: input.transactions.map((t) => ({
            ...t,
            status: t.xid === "123" ? "committed" : "aborted",
          })),
        }));
      await Promise.all([resolve(), resolve()]);
      assert.equal((await resolve()).written, 0);
      assert.deepEqual(await changes(), [
        { action: admin.action, outcome: "aborted" },
        { action: effect.action, outcome: "committed" },
      ]);
      assert.deepEqual((await attempts()).rows, [{ outcome: "unknown", finished_at: null }]);
      assert.deepEqual(
        (await pool.query("SELECT details FROM audit.iam_security_attempts")).rows[0].details,
        start.safeDiff,
      );
      await Promise.all([write(result), write(result)]);
      await assert.rejects(write({ ...result, eventId: randomUUID() }), /CONFLICT/);
      assert.equal((await attempts()).rows[0].outcome, "failure");
      assert.equal((await pool.query("SELECT * FROM audit.audit_entries")).rowCount, 0);
      assert.equal((await pool.query("SELECT * FROM audit.platform_audit_entries")).rowCount, 6);
      // The command receipt is independent of the authentication attempt.
      const { transaction: _tx, ...metadata } = admin;
      const commandAttemptId = randomUUID();
      const planned = {
        ...metadata,
        eventId: commandAttemptId,
        commandAttemptId,
        safeDiff: {},
        outcome: "started",
        reasonCategory: "started",
      };
      const refused = {
        ...planned,
        eventId: randomUUID(),
        outcome: "failure",
        reasonCategory: "rolled_back",
      };
      await assert.rejects(write(refused), /ATTEMPT_MISMATCH/);
      await Promise.all([write(planned), write(planned)]);
      await assert.rejects(write({ ...refused, actorId: "d".repeat(64) }), /ATTEMPT_MISMATCH/);
      await Promise.all([write(refused), write(refused)]);
      await assert.rejects(
        write({
          ...refused,
          outcome: "success",
          reasonCategory: "success",
          eventId: randomUUID(),
        }),
        /CONFLICT/,
      );
      assert.deepEqual(
        (
          await pool.query("SELECT outcome FROM audit.iam_security_changes WHERE event_id = $1", [
            commandAttemptId,
          ])
        ).rows,
        [{ outcome: "rolled_back" }],
      );
      const rejected = randomUUID();
      await write({
        eventId: rejected,
        attemptId: rejected,
        schemaVersion: 1,
        category: "auth_boundary",
        phase: "rejected",
        action: "auth_boundary",
        mode: "platform",
        realmKind: "platform",
        outcome: "failure",
        reasonCategory: "invalid_request",
        actorType: "anonymous",
        providerEntered: false,
        safeDiff: { channel: "boundary" },
      });
      assert.deepEqual(
        (
          await pool.query(
            "SELECT outcome, reason, finished_at = started_at AS immediate, provider_entered, realm_id, details FROM audit.iam_security_attempts WHERE attempt_id=$1",
            [rejected],
          )
        ).rows,
        [
          {
            outcome: "failure",
            reason: "invalid_request",
            immediate: true,
            provider_entered: false,
            realm_id: null,
            details: { channel: "boundary" },
          },
        ],
      );
      await assert.rejects(pool.query("DELETE FROM audit.platform_audit_entries"));
      await assert.rejects(pool.query("TRUNCATE audit.platform_audit_entries"));
      await assert.rejects(pool.query("UPDATE audit.platform_audit_entries SET reason = 'other'"));
      await pool.query(
        "ALTER TABLE audit.platform_audit_entries DISABLE TRIGGER platform_audit_immutable",
      );
      await assert.rejects(assertIamSecurityReady(db, instanceId), /NOT_READY/);
    }),
);

test(
  "SC-s7pr an operator admission and a privileged denial are separate receipts",
  { skip: !url },
  () =>
    withJournal(async (pool) => {
      const db = drizzle(pool, { schema });
      const admission = { ...start, action: "operator_admission", mode: "ops" };
      const admitted = {
        ...result,
        action: "operator_admission",
        mode: "ops",
        outcome: "success",
        reasonCategory: "success",
        actorType: "platform_user",
        actorId: "a".repeat(64),
      };
      const denial = {
        actionId: admitted.eventId,
        actorId: "operator",
        role: "Support",
        roleEpoch: 2,
        action: "operators.accessDenied",
        target: "operator-directory",
        reason: "Review operator assignments",
        result: "DENIED",
      };
      await recordIamSecurity(db, instanceId, parse(admission));
      await recordIamSecurity(db, instanceId, parse(admitted));
      const receipts = async () =>
        (
          await pool.query(
            `SELECT kind, details->>'action' AS action, details->>'result' AS result
             FROM audit.security_history WHERE event_id=$1 ORDER BY kind`,
            [admitted.eventId],
          )
        ).rows;
      const authentication = { kind: "iam", action: "operator_admission", result: "ALLOWED" };
      assert.deepEqual(await receipts(), [authentication]);
      // Neither record is accepted in place of the other one.
      assert.throws(() => platformAction(admitted, iam, instanceId));
      assert.throws(() =>
        platformAction(
          { ...denial, action: "operator_admission", result: "ALLOWED" },
          iam,
          instanceId,
        ),
      );
      assert.throws(() => parse(denial));
      // Even under the ID of the admission, the denial needs and gets its own receipt.
      await persistPlatformAction(db, platformAction(denial, iam, instanceId));
      assert.deepEqual(await receipts(), [
        { kind: "disclosure", action: "operators.accessDenied", result: "DENIED" },
        authentication,
      ]);
    }),
);

test(
  "SC-s7rd a saturated caller pool cannot block receipts or leave late writes",
  { skip: !url },
  () =>
    withJournal(async (pool) => {
      const shared = new Pool({
        ...businessPoolOptions,
        connectionString: pool.options.connectionString,
        max: 1,
      });
      const writer = createSecurityStore(shared);
      const held = await shared.connect();
      try {
        await held.query("BEGIN");
        const write = (eventId: string, deadline?: number) =>
          recordIamSecurity(
            writer.db,
            instanceId,
            parse({ ...start, eventId, attemptId: eventId }),
            deadline,
          );
        await Promise.all([
          assertIamSecurityReady(writer.db, instanceId),
          ...Array.from({ length: 10 }, () => write(randomUUID())),
        ]);
        assert.equal(shared.waitingCount, 0);
        assert.equal((await held.query("SELECT * FROM audit.platform_audit_entries")).rowCount, 10);
        await assert.rejects(write(randomUUID(), Date.now() - 1), /DEADLINE/);
        const slots = await Promise.all(
          Array.from({ length: writer.pool.options.max }, () => writer.pool.connect()),
        );
        try {
          await assert.rejects(write(randomUUID()), /timeout/i);
          assert.equal(writer.pool.waitingCount, 0);
          // A probe that times out during checkout can still succeed within
          // its original budget. Hold every slot through the first timeout.
          const probe = assertIamSecurityReady(writer.db, instanceId);
          await new Promise((resolve) => setTimeout(resolve, 600));
          slots.pop()!.release();
          assert.deepEqual(await probe, { instanceId, ready: true });
          slots.push(await writer.pool.connect());
          const expired = write(randomUUID(), Date.now() + 25);
          await new Promise((resolve) => setTimeout(resolve, 50));
          slots.pop()!.release();
          await assert.rejects(expired, /DEADLINE/);
        } finally {
          for (const slot of slots) {
            slot.release();
          }
        }
        assert.equal((await held.query("SELECT * FROM audit.platform_audit_entries")).rowCount, 10);
      } finally {
        held.release(true);
        await Promise.all([shared.end(), writer.pool.end()]);
      }
    }),
);

test(
  "SC-s7rc one scheduler drains past 500 open transactions and retries them without losing older history",
  { skip: !url },
  () =>
    withJournal(async (pool) => {
      // All live entries have exactly the same timestamp, so page order must
      // use the entire key. The final entry belongs to a previous process.
      await pool.query(
        `
      INSERT INTO audit.platform_audit_entries
        (instance_id, caller, action_id, digest, actor_id, mode, source, role_snapshot,
         action, target, reason, result, security, recorded_at)
      SELECT $1, 'iam', 'iam:' || id, 'fixture', 'system', 'SYSTEM', 'SYSTEM', '{}',
        'oauth_client_secret_rotate', 'oauth_client', 'pending', 'PENDING',
        $2::jsonb || jsonb_build_object('eventId', id, 'transaction',
          jsonb_build_object('source', $3::text, 'xid', n::text)),
        CASE WHEN n = 503 THEN now() - interval '100 days' ELSE now() - interval '30 seconds' END
      FROM (SELECT n, '00000000-0000-4000-8000-' || lpad(n::text, 12, '0') AS id
            FROM generate_series(1,503) n) f`,
        [instanceId, JSON.stringify(admin), admin.transaction.source],
      );
      const scheduler = new IamReconciler(instanceId);
      const replica = new IamReconciler(instanceId);
      const counts = async () =>
        (
          await pool.query(
            "SELECT reason, count(*)::int AS n FROM audit.platform_audit_entries WHERE security->>'phase' = 'resolution' GROUP BY reason ORDER BY reason",
          )
        ).rows;
      await assert.rejects(
        scheduler.run(pool, async () => {
          throw new Error("offline");
        }),
        /offline/,
      );
      const sizes: number[] = [];
      await scheduler.run(pool, async ({ transactions }) => {
        sizes.push(transactions.length);
        await replica.run(pool, async () =>
          assert.fail("replica should not acquire the same lock"),
        );
        return {
          instanceId,
          transactions: transactions.map((item) => {
            if (Number(item.xid) <= 500) {
              return { ...item, status: "in progress" };
            }
            return { ...item, status: item.xid === "501" ? null : "committed" };
          }),
        };
      });
      assert.deepEqual(sizes, [500, 2, 1]);
      assert.deepEqual(await counts(), [
        { reason: "committed", n: 2 },
        { reason: "unknown", n: 1 },
      ]);
      await scheduler.run(pool, async ({ transactions }) => {
        assert.equal(transactions.length, 500);
        return {
          instanceId,
          transactions: transactions.map((item) => ({ ...item, status: "aborted" })),
        };
      });
      assert.deepEqual(await counts(), [
        { reason: "aborted", n: 500 },
        { reason: "committed", n: 2 },
        { reason: "unknown", n: 1 },
      ]);
      await scheduler.run(pool, async () =>
        assert.fail("a settled batch must not be queried again"),
      );
      await replica.run(pool, async () => assert.fail("a restart must skip resolved entries"));
    }),
);
