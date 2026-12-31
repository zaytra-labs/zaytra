import { test } from "../../fixtures/api.js";
import { query } from "../../fixtures/database.js";
import { expect, recordScheduleExecution, zaytraTest } from "../../fixtures/testing.js";

zaytraTest(
  {
    sc: "SC-zx32",
    aspect: "happy-path",
    title: "Cron: workflowId, queue, partition and no runs on the retained executor",
  },
  async ({ endpoints }) => {
    test.setTimeout(60000);
    expect(process.env.E2E_SCHEDULE_CLOCK).toBe("1");
    const tick = Number(process.env.E2E_SCHEDULE_TICK_REAL);
    expect(Number.isFinite(tick)).toBe(true);
    const read = () =>
      query(
        endpoints.databases.zaytra_dbos,
        "SELECT workflow_uuid, status, queue_name, queue_partition_key, application_name, attributes->>'zaytraOperation' AS operation FROM dbos.workflow_status WHERE attributes->>'zaytraOperation' IN ('events.cleanupGlobal', 'media.fileGarbageCollectorGlobal') ORDER BY operation",
      );
    if (process.env.E2E_RETAINED === "1") {
      // Observe the whole cron boundary and one more discovery interval, checking that nothing runs.
      await expect
        .poll(
          async () => {
            expect(await read()).toEqual([]);
            return Date.now() >= tick + 6000;
          },
          { timeout: 45000, intervals: [250] },
        )
        .toBe(true);
    } else {
      await expect.poll(read, { timeout: 45000, intervals: [250] }).toEqual([
        expect.objectContaining({
          operation: "events.cleanupGlobal",
          status: "SUCCESS",
          workflow_uuid: "workflow:dd508f1bccbc78fef5d3efe3f986420c",
          queue_name: "background_maintenance",
          queue_partition_key: '["events.cleanupGlobal","global"]',
        }),
        expect.objectContaining({
          operation: "media.fileGarbageCollectorGlobal",
          status: "SUCCESS",
          // First scheduled attempt for the canonical UTC microsecond bucket below.
          workflow_uuid: "workflow:07910c68719cc804b22ae696200eeff2",
          queue_name: "background_maintenance",
          queue_partition_key: '["media.fileGarbageCollectorGlobal","global"]',
        }),
      ]);
      expect(
        await query(
          endpoints.databases.zaytra_dbos,
          `SELECT bucket, attempt, state FROM workflow_runtime.scheduled_task_run
           WHERE task = 'media.fileGarbageCollectorGlobal' AND scope = 'global'`,
        ),
      ).toEqual([{ bucket: "2030-01-01T03:00:00.000000Z", attempt: 1, state: "DONE" }]);
      recordScheduleExecution({ schedule: "events.cleanupExpiredDLQEntries", ok: true });
      recordScheduleExecution({ schedule: "media.handleGarbageCollection", ok: true });
      for (const row of await read()) {
        expect(row.application_name).toMatch(/--(background|monolith)$/);
      }
    }
  },
);
