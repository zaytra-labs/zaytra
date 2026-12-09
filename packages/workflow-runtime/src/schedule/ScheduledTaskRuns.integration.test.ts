import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { ScheduledTaskRuns, type ScheduledTaskSlot } from "./ScheduledTaskRuns.js";

const databaseUrl = process.env.SCHEDULED_TASK_RUNS_TEST_DATABASE_URL;
const describeIntegration = databaseUrl ? describe : describe.skip;
const migration = fileURLToPath(
  new URL(
    "../../../../services/workflow-control/migrations/domains/0700_scheduled_tasks/0700_scheduled_task_run__table.sql",
    import.meta.url,
  ),
);

describeIntegration("ScheduledTaskRuns against PostgreSQL", () => {
  let pool: Pool;
  let runs: ScheduledTaskRuns;
  const slot: ScheduledTaskSlot = { task: "media.gc", scope: "global", bucket: "2026-12-08T12" };

  beforeAll(async () => {
    pool = new Pool({ connectionString: databaseUrl, max: 4 });
    await pool.query("DROP SCHEMA IF EXISTS workflow_control CASCADE");
    await pool.query("CREATE SCHEMA workflow_control");
    await pool.query(readFileSync(migration, "utf8"));
    runs = new ScheduledTaskRuns(pool);
  });

  beforeEach(async () => {
    await pool.query("TRUNCATE workflow_control.scheduled_task_run");
  });

  afterAll(async () => {
    await pool?.query("DROP SCHEMA IF EXISTS workflow_control CASCADE");
    await pool?.end();
  });

  const expireLease = () =>
    pool.query("UPDATE workflow_control.scheduled_task_run SET lease_until = clock_timestamp()");

  it("SC-q4m1: only one of two concurrent schedulers claims a bucket", async () => {
    const claims = await Promise.all([runs.claim(slot, 60_000), runs.claim(slot, 60_000)]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(claims.find(Boolean)?.attempt).toBe(1);
  });

  it("SC-q4m2: a completed bucket is never claimed again", async () => {
    const run = await runs.claim(slot, 60_000);
    await runs.complete(run!);
    await expireLease();
    expect(await runs.claim(slot, 60_000)).toBeNull();
  });

  it("SC-q4m3: an unconfirmed start is retried with the same workflow ID", async () => {
    const first = await runs.claim(slot, 60_000);
    await runs.release(first!);
    const retry = await runs.claim(slot, 60_000);
    expect(retry).toEqual(first);
  });

  it("SC-q4m4: an attempt that outlived its lease is replaced by the next attempt", async () => {
    const first = await runs.claim(slot, 60_000);
    expect(await runs.claim(slot, 60_000)).toBeNull();
    await expireLease();
    const second = await runs.claim(slot, 60_000);
    expect(second?.attempt).toBe(2);
    expect(second?.workflowId).not.toBe(first?.workflowId);
    await runs.complete(first!);
    const { rows } = await pool.query("SELECT state FROM workflow_control.scheduled_task_run");
    expect(rows).toEqual([{ state: "RUNNING" }]);
  });

  it("removes marks of the same task older than 14 days", async () => {
    await runs.claim({ ...slot, bucket: "old" }, 60_000);
    await pool.query(
      "UPDATE workflow_control.scheduled_task_run SET claimed_at = clock_timestamp() - interval '15 days'",
    );
    await runs.claim(slot, 60_000);
    const { rows } = await pool.query("SELECT bucket FROM workflow_control.scheduled_task_run");
    expect(rows).toEqual([{ bucket: slot.bucket }]);
  });
});
