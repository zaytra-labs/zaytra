import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { initializeRuntimeStorage } from "../module/runtimeStorage.js";
import { IntegrationAdmission } from "./IntegrationAdmission.js";

const connectionString = process.env.COMMAND_WINDOW_TEST_DATABASE_URL;
(connectionString ? describe : describe.skip)("integration permits across replicas", () => {
  const pools = [
    new Pool({ connectionString, max: 4 }),
    new Pool({ connectionString, max: 4 }),
  ] as const;
  const schema = "admission_" + randomUUID().replaceAll("-", "");
  const a = new IntegrationAdmission(pools[0], schema);
  const b = new IntegrationAdmission(pools[1], schema);
  const requests = Array.from({ length: 64 }, (_, i) => ({
    dispatcher: (i % 2 ? "iam:" : "operations:") + randomUUID(),
    workflowId: randomUUID(),
    requestHash: randomUUID(),
  }));
  const db = pools[0];
  beforeAll(async () => {
    await Promise.all(pools.map((pool) => initializeRuntimeStorage(pool)));
    await db.query(`CREATE SCHEMA ${schema};
      CREATE TABLE ${schema}.workflow_status(workflow_uuid text PRIMARY KEY, status text NOT NULL)`);
  });
  afterAll(async () => {
    try {
      await db.query(
        "DELETE FROM workflow_runtime.integration_admission WHERE dispatcher=ANY($1)",
        [requests.map((r) => r.dispatcher)],
      );
      await db.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    } finally {
      await Promise.all(pools.map((pool) => pool.end()));
    }
  });

  it("SC-b4pr covers pre-enqueue, queued and running work and repairs terminal permits", async () => {
    await db.query(
      `INSERT INTO ${schema}.workflow_status
       SELECT id,'PENDING' FROM unnest($1::text[]) AS dispatcher(id)`,
      [requests.map((r) => r.dispatcher)],
    );
    const results = await Promise.all(requests.map((request, i) => (i % 2 ? a : b).claim(request)));
    const admitted = requests.filter((_, i) => results[i] === "claimed");
    const backlog = requests.filter((_, i) => results[i] === "wait");
    expect(admitted).toHaveLength(8);
    expect(backlog).toHaveLength(56);
    const interrupted = admitted[0]!;
    const lostReply = admitted[1]!;
    await db.query(
      `INSERT INTO ${schema}.workflow_status VALUES
        ($1,'ENQUEUED'),($2,'PENDING')`,
      [lostReply.workflowId, admitted[2]!.workflowId],
    );
    await expect(b.claim({ ...interrupted, dispatcher: randomUUID() })).rejects.toMatchObject({
      code: "IDEMPOTENCY_CONFLICT",
    });
    const restarted = new IntegrationAdmission(pools[1], schema);
    await restarted.reconcile();
    expect(await restarted.claim(interrupted)).toBe("claimed");
    expect(await restarted.claim(lostReply)).toBe("claimed");
    expect(await restarted.claim(backlog[0]!)).toBe("wait");
    await expect(b.claim({ ...interrupted, requestHash: "changed" })).rejects.toMatchObject({
      code: "IDEMPOTENCY_CONFLICT",
    });
    await db.query(`UPDATE ${schema}.workflow_status SET status='SUCCESS' WHERE workflow_uuid=$1`, [
      lostReply.workflowId,
    ]);
    await restarted.reconcile();
    expect(await b.claim(lostReply)).toBe("finished");
    expect(await a.claim(backlog[0]!)).toBe("claimed");
    await Promise.all([a.finish(interrupted), b.finish(interrupted)]);
    expect(await a.claim(backlog[1]!)).toBe("claimed");
    expect(await b.claim(backlog[2]!)).toBe("wait");
    await db.query(`UPDATE ${schema}.workflow_status SET status='ERROR' WHERE workflow_uuid=$1`, [
      admitted[2]!.workflowId,
    ]);
    expect(await b.claim(backlog[2]!)).toBe("claimed");
    expect(await b.claim(backlog[3]!)).toBe("wait");
    await Promise.all([...admitted, ...backlog.slice(0, 3)].map((r) => restarted.finish(r)));
    const { rows } = await db.query(
      `SELECT dispatcher FROM workflow_runtime.integration_admission
      WHERE dispatcher=ANY($1) AND settled_at IS NULL`,
      [requests.map((r) => r.dispatcher)],
    );
    expect(rows).toEqual([]);
  }, 30000);

  it("SC-b4re fences a delayed enqueue after dispatcher cancellation", async () => {
    const permit = {
      dispatcher: randomUUID(),
      workflowId: randomUUID(),
      requestHash: randomUUID(),
    };
    requests.push(permit);
    await db.query(`INSERT INTO ${schema}.workflow_status VALUES ($1,'PENDING')`, [
      permit.dispatcher,
    ]);
    expect(await a.claim(permit)).toBe("claimed");
    await db.query(
      `UPDATE ${schema}.workflow_status SET status='CANCELLED' WHERE workflow_uuid=$1`,
      [permit.dispatcher],
    );
    await b.reconcile();
    await expect(
      a.enqueue(permit.dispatcher, permit.workflowId, async () => true),
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    expect(await a.claim(permit)).toBe("finished");
  });
});
