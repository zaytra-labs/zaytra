import { businessPoolOptions } from "@zaytra/service-runtime";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../repositories/models/index.js";
import { persistPlatformAction, platformAction } from "./PlatformAction.js";

const iam = { caller: { kind: "action", service: "iam" } } as const;
const request = {
  actionId: randomUUID(),
  actorId: "owner",
  role: "Owner",
  roleEpoch: 5,
  action: "operators.list",
  target: "operator-directory",
  reason: "Review operator assignments",
  result: "ALLOWED",
};

test("SC-pa62 only the dedicated IAM action can record disclosure", () => {
  for (const context of [
    { caller: { kind: "action", service: "other" } } as const,
    { caller: { kind: "event", service: "iam" } } as const,
    { ...iam, eventHandler: true } as const,
  ]) {
    assert.throws(() => platformAction(request, context, "primary"));
  }
  for (const change of [
    { instanceId: "other" },
    { event: {} },
    { caller: "iam" },
    { action: "operators.revoke" },
    { action: "operators.accessDenied" },
    { result: "DENIED" },
    { reason: " " },
  ]) {
    assert.throws(() => platformAction({ ...request, ...change }, iam, "primary"));
  }
  assert.notEqual(
    platformAction(request, iam, "primary").digest,
    platformAction(request, iam, "secondary").digest,
  );
});

test("SC-op73 only IAM can record the approval of one operator", () => {
  const approval = { ...request, action: "operators.invite", target: "user:recipient" };
  assert.equal(platformAction(approval, iam, "primary").action, "operators.invite");
  for (const change of [{ target: "operator-directory" }, { result: "DENIED" }]) {
    assert.throws(() => platformAction({ ...approval, ...change }, iam, "primary"));
  }
  const operations = { caller: { kind: "action", service: "operations" } } as const;
  assert.throws(() => platformAction(approval, operations, "primary"));
});

test("SC-pa62 organization disclosures and capacity denials have separate grants", () => {
  const operations = { caller: { kind: "action", service: "operations" } } as const;
  const denied = {
    ...request,
    action: "operators.accessDenied",
    target: "organization-directory",
    result: "DENIED",
  };
  assert.equal(platformAction(denied, iam, "primary").target, "organization-directory");
  const capacity = { ...denied, action: "operations.accessDenied", target: "profiles:write" };
  assert.equal(platformAction(capacity, operations, "primary").caller, "operations");
  assert.throws(() => platformAction(denied, operations, "primary"));
  assert.throws(() => platformAction(capacity, iam, "primary"));
  assert.throws(() => platformAction({ ...capacity, result: "ALLOWED" }, operations, "primary"));
  assert.throws(() =>
    platformAction({ ...capacity, target: "operator-directory" }, operations, "primary"),
  );
});

test("SC-wi12 only Workflow Control can acknowledge reasoned disclosure of a specific retained run", () => {
  const context = { caller: { kind: "action", service: "workflow-control" } } as const;
  const disclosure = {
    ...request,
    action: "workflows.payload",
    target: "run:1700000000000-" + "0".repeat(64),
  };
  assert.equal(platformAction(disclosure, context, "primary").caller, "workflow-control");
  for (const service of ["iam", "operations", "other"]) {
    assert.throws(() =>
      platformAction(disclosure, { caller: { kind: "action", service } }, "primary"),
    );
  }
  for (const change of [
    { target: "raw-run-id" },
    { reason: " " },
    { result: "DENIED" },
    { action: "operators.list" },
  ]) {
    assert.throws(() => platformAction({ ...disclosure, ...change }, context, "primary"));
  }
});

const url = process.env.AUDIT_TEST_DATABASE_URL;
test(
  "SC-pa61 a lost acknowledgement and concurrent retries leave one immutable platform receipt",
  {
    skip: !url,
  },
  async () => {
    const name = "audit_test_" + randomUUID().replaceAll("-", "");
    const maintenance = new Pool({ connectionString: url, max: 1 });
    const connection = new URL(url!);
    connection.pathname = "/" + name;
    const pool = new Pool({ ...businessPoolOptions, connectionString: connection.toString() });
    try {
      await maintenance.query("CREATE DATABASE " + name);
      try {
        await pool.query(
          await readFile("migrations/domains/0000_foundation/0000_foundation__schema.sql", "utf8"),
        );
        const db = drizzle(pool, { schema });
        const write = (change = {}) =>
          persistPlatformAction(db, platformAction({ ...request, ...change }, iam, "primary"));
        await write();
        const results = await Promise.all([write(), write()]);
        for (const receipt of results) {
          assert.equal(receipt.actionId, request.actionId);
        }
        await assert.rejects(write({ reason: "Other disclosure" }), /PLATFORM_AUDIT_CONFLICT/);
        assert.equal((await pool.query("SELECT * FROM audit.platform_audit_entries")).rowCount, 1);
        assert.equal((await pool.query("SELECT * FROM audit.audit_entries")).rowCount, 0);
        await assert.rejects(pool.query("DELETE FROM audit.platform_audit_entries"));
      } finally {
        await pool.end();
        await maintenance.query("DROP DATABASE " + name);
      }
    } finally {
      await maintenance.end();
    }
  },
);
