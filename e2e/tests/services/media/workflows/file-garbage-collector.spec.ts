import { randomUUID } from "node:crypto";
import { test } from "../../../../fixtures/api.js";
import { query, workflowHistory } from "../../../../fixtures/database.js";
import {
  expect,
  recordScheduleExecution,
  recordWorkflowExecution,
  zaytraTest,
} from "../../../../fixtures/testing.js";

const workflow = "media.fileGarbageCollectorGlobal";
/** The scheduler runtimes start 30 seconds before this moment, see `e2e/scripts/run.mjs`. */
const TICK = Date.parse("2030-01-01T03:00:00.000Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(TICK - ms).toISOString();

zaytraTest(
  {
    sc: ["SC-md11", "SC-gc1b", "SC-gc3q", "SC-gc4f", "SC-gc4g", "SC-gc4h", "SC-gc4i"],
    workflow,
    schedule: "media.handleGarbageCollection",
    aspect: "happy-path",
    title: "the hourly run removes only trash that is past its retention and its cooldown",
  },
  async ({ endpoints }) => {
    test.setTimeout(90_000);
    expect(process.env.E2E_SCHEDULE_CLOCK).toBe("1");
    const db = (sql: string, params: unknown[] = []) =>
      query(endpoints.databases.business, sql, params);
    // The gateway does not run in this mode, so an organization and its trash are arranged directly.
    const [{ id: organizationId }] = await db(
      "INSERT INTO iam.organization(name,display_name) VALUES($1,$1) RETURNING id",
      [`trash-${randomUUID()}`],
    );
    const [group] = await db(
      `INSERT INTO media.asset_groups(id,owner_type,owner_id,organization_id)
       VALUES(gen_random_uuid(),'organization',$1::text,$2::uuid) RETURNING id`,
      [organizationId, organizationId],
    );
    const trash = async (
      deletedAt: string,
      state: { error?: "RETRYABLE" | "FATAL"; failedAt?: string; deletingSince?: string } = {},
    ) => {
      const id = randomUUID();
      const { error = null, failedAt = null, deletingSince = null } = state;
      await db(
        `WITH file AS (
           INSERT INTO media.files(id,asset_group_id,provider,origin,url,deleted_at)
           VALUES($1,$2,'URL','EXTERNAL',$3,$4) RETURNING id
         ) INSERT INTO media.file_deletion_states(file_id,deletion_state,deletion_error_code,
             failed_at,deleting_started_at,attempt_id,workflow_id)
         SELECT id,CASE WHEN $7::timestamptz IS NULL THEN 'SOFT_DELETED' ELSE 'DELETING' END,
           $5,$6::timestamptz,$7::timestamptz,
           CASE WHEN $7::timestamptz IS NOT NULL THEN gen_random_uuid() END,
           CASE WHEN $7::timestamptz IS NOT NULL THEN 'e2e-running' END FROM file`,
        [id, group.id, `https://assets.invalid/${id}`, deletedAt, error, failedAt, deletingSince],
      );
      return id;
    };
    const old = ago(31 * DAY);
    const clean = await trash(ago(32 * DAY));
    const cooled = await trash(old, { error: "RETRYABLE", failedAt: ago(7 * HOUR) });
    // The old workflow is absent from the real owning DBOS database.
    const orphan = await trash(ago(29 * DAY), {
      deletingSince: ago(7 * HOUR).replace(".000Z", ".123456Z"),
    });
    const kept = [
      await trash(ago(29 * DAY)),
      await trash(old, { error: "FATAL", failedAt: ago(7 * HOUR) }),
      await trash(old, { error: "RETRYABLE", failedAt: ago(5 * HOUR) }),
      await trash(old, { deletingSince: ago(5 * HOUR) }),
    ];
    const states = () =>
      db(
        `SELECT to_jsonb(s) AS state,f.deleted_at FROM media.file_deletion_states s
         JOIN media.files f ON f.id=s.file_id WHERE s.file_id=ANY($1) ORDER BY s.file_id`,
        [kept],
      );
    const before = await states();
    expect(before).toHaveLength(kept.length);
    expect(Date.now(), "the trash must be ready before the tick").toBeLessThan(
      Number(process.env.E2E_SCHEDULE_TICK_REAL),
    );

    const runs = () =>
      query(
        endpoints.databases.zaytra_dbos,
        `SELECT status,output FROM ${workflowHistory} w
         WHERE attributes->>'zaytraOperation'='media.fileGarbageCollectorGlobal'`,
      );
    await expect
      .poll(async () => (await runs()).map(({ status }) => status), {
        timeout: 60_000,
        intervals: [250],
      })
      .toEqual(["SUCCESS"]);
    recordScheduleExecution({ schedule: "media.handleGarbageCollection", ok: true });
    recordWorkflowExecution({ workflow, ok: true });

    // The counters are part of the stored result, whatever envelope surrounds them.
    const [run] = await runs();
    for (const counter of [
      /"stuckReset":1\b/,
      /"batchesProcessed":1\b/,
      /"attempted":2\b/,
      /"deleted":2\b/,
      /"skipped":0\b/,
      /"failed":0\b/,
    ]) {
      expect(String(run.output).replaceAll("\\", "")).toMatch(counter);
    }
    expect(await db("SELECT id FROM media.files WHERE id=ANY($1)", [[clean, cooled]])).toEqual([]);
    expect(
      await db(
        "SELECT count(*)::int AS count FROM media.deletion_receipt WHERE file_id=ANY($1) AND accepted_at IS NOT NULL",
        [[clean, cooled]],
      ),
    ).toEqual([{ count: 2 }]);
    const published = await db(
      "SELECT subject_id FROM public.domain_events WHERE event_type='fileHardDeleted' AND scope_id=$1",
      [organizationId],
    );
    expect(published.map((event) => event.subject_id).sort()).toEqual([clean, cooled].sort());
    expect(await states()).toEqual(before);
    expect(
      await db(
        `SELECT deletion_state, deletion_error_code, failed_at IS NOT NULL AS recorded,
        workflow_id, deleting_started_at, attempt_id FROM media.file_deletion_states WHERE file_id=$1`,
        [orphan],
      ),
    ).toEqual([
      {
        deletion_state: "SOFT_DELETED",
        deletion_error_code: "RETRYABLE",
        recorded: true,
        workflow_id: null,
        deleting_started_at: null,
        attempt_id: null,
      },
    ]);
  },
);
