/**
 * Outcome of App schedule runs against a real PostgreSQL: the scheduler SQL and the wrapper.
 *
 * Requires an empty database: `APPS_SCHEDULE_TEST_DATABASE_URL=postgres://…/apps_schedule_test`.
 * The test itself applies the apps schema migrations needed by the schedule table and clears
 * installations before each case.
 */
import "reflect-metadata";
import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Pool } from "pg";
import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { AuthorizationError } from "@zaytra/service-runtime";
import { AppScheduleDispatcher } from "./AppScheduleDispatcher.js";
import {
  APP_SCHEDULE_WORKFLOW_FAILED,
  AppScheduleOutcomeStore,
} from "./AppScheduleOutcomeStore.js";

const url = process.env.APPS_SCHEDULE_TEST_DATABASE_URL;
const integration = url ? describe : describe.skip;

const MIGRATIONS = [
  "0000_foundation/0000_foundation__schema.sql",
  "0000_foundation/0001_foundation__types.sql",
  "0100_app_installations/0100_app_installations__installations.sql",
  "0100_app_installations/0104_app_installations__schedules.sql",
  "0100_app_installations/0107_app_installations__schedule_in_flight.sql",
  "0100_app_installations/0108_app_installations__schedule_skips.sql",
];

interface Dispatcher {
  synchronize(): Promise<void>;
  claim(): Promise<{ in_flight_workflow_id: string; scheduled_for: Date | string } | undefined>;
  deliver(row: unknown): Promise<void>;
  dispatchClaim(row: unknown): Promise<void>;
}

interface Row extends Record<string, unknown> {
  in_flight_workflow_id: string | null;
  // Raw Drizzle queries return timestamps as strings.
  accepted_at: string | null;
  lease_until: string | null;
  lease_token: string | null;
  last_success_at: string | null;
  last_error_code: string | null;
  deadline_ms: string | null;
  lease_due: boolean | null;
}

async function launch(instance: Dispatcher): Promise<string> {
  const claimed = await instance.claim();
  expect(claimed).toBeDefined();
  await instance.deliver(claimed);
  return claimed!.in_flight_workflow_id;
}

integration("App schedule outcome in PostgreSQL", () => {
  let pool: Pool;
  let db: NodePgDatabase;
  let outcomes: AppScheduleOutcomeStore;
  let repository: never;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url });
    db = drizzle(pool);
    if (
      !(await pool.query("SELECT to_regclass('apps.app_installation_schedules') AS name")).rows[0]
        .name
    ) {
      // Applied in order as one script; each file is a plain DDL migration.
      await pool.query(
        MIGRATIONS.map(
          (file) =>
            readFileSync(`migrations/domains/${file}`, "utf8").split(/^-- Down Migration/m)[0],
        ).join("\n"),
      );
    }
    // claim() reads and leases the row in one transaction, as with the service TransactionManager.
    const transaction = new AsyncLocalStorage<NodePgDatabase>();
    repository = {
      get db() {
        return transaction.getStore() ?? db;
      },
      txManager: {
        run: <T>(body: () => Promise<T>) =>
          db.transaction((tx) => transaction.run(tx as never, body)),
      },
    } as never;
    outcomes = new AppScheduleOutcomeStore(repository);
  });

  beforeEach(async () => {
    await pool.query("TRUNCATE apps.app_installations CASCADE");
    await pool.query(
      `INSERT INTO apps.app_installations
         (app_code, organization_id, project_id, status, installed_version, installed_at)
       VALUES ('zaytra-smtp', gen_random_uuid(), gen_random_uuid(), 'ACTIVE', '0.1.0', now())`,
    );
  });

  afterAll(async () => {
    await pool?.end();
  });

  function dispatcher(
    onStart: (workflowId: string) => Promise<void> = async () => undefined,
    purged = false,
  ) {
    const startWorkflow = jest.fn(
      async (_workflow: string, _invocation: unknown, _idempotency: unknown, options: unknown) => {
        const { workflowId } = options as { workflowId: string };
        await onStart(workflowId);
        return { workflowId, status: "started" };
      },
    );
    const instance = new AppScheduleDispatcher(
      repository,
      {} as never,
      {
        listSchedules: () => [
          {
            appCode: "zaytra-smtp",
            name: "tick",
            definition: { workflow: "tick", intervalMs: 60_000 },
          },
        ],
      } as never,
      { startWorkflow, call: async () => purged } as never,
      {
        resolve: async () => ({
          appCode: "zaytra-smtp",
          appVersion: "0.1.0",
          organizationId: "organization",
          projectId: "project",
          installationId: "installation",
        }),
      } as never,
    ) as unknown as Dispatcher;
    return { instance, startWorkflow };
  }

  async function row(): Promise<Row> {
    const result = await db.execute<Row>(sql`
      SELECT in_flight_workflow_id, accepted_at, lease_until, lease_token, last_success_at,
        last_error_code, last_skipped_for, last_skip_reason, skipped_count::int, next_run_at,
        extract(epoch FROM lease_until - accepted_at) * 1000 AS deadline_ms,
        lease_until <= now() AS lease_due
      FROM apps.app_installation_schedules
    `);
    return result.rows[0]!;
  }

  /** Moves the row to the state it has once its lease or next period is due. */
  async function due(): Promise<void> {
    await pool.query(
      `UPDATE apps.app_installation_schedules
       SET lease_until = now() - interval '1 second', next_run_at = now() - interval '1 second'`,
    );
  }

  it("SC-ts11 never reactivates a terminal project on schedule synchronization", async () => {
    const { instance } = dispatcher(async () => {
      throw new AuthorizationError(
        [{ code: "TENANT_SUSPENDED", field: null, message: "Closed" }],
        "workflow",
        "run",
      );
    }, true);
    await instance.synchronize();
    await instance.dispatchClaim((await instance.claim())!);
    expect(await row()).toMatchObject({ last_skip_reason: "TENANT_PURGED" });
    await due();
    await instance.synchronize();
    expect(await instance.claim()).toBeUndefined();
  });

  it("SC-ts11 skips a suspended occurrence exactly once and preserves the last actual outcome", async () => {
    const { instance, startWorkflow } = dispatcher(async () => {
      throw new AuthorizationError(
        [{ code: "TENANT_SUSPENDED", field: null, message: "Suspended" }],
        "workflow",
        "run",
      );
    });
    await instance.synchronize();
    await pool.query("UPDATE apps.app_installation_schedules SET last_error_code='PREVIOUS'");
    const claim = (await instance.claim())!;
    await instance.dispatchClaim(claim);
    const skipped = await row();
    expect(skipped).toMatchObject({
      last_skip_reason: "TENANT_SUSPENDED",
      skipped_count: 1,
      last_error_code: "PREVIOUS",
      accepted_at: null,
      in_flight_workflow_id: null,
      lease_token: null,
      lease_until: null,
    });
    const instant = new Date(claim.scheduled_for).getTime();
    expect(new Date(String(skipped.last_skipped_for)).getTime()).toBe(instant);
    expect(new Date(String(skipped.next_run_at)).getTime()).toBe(instant + 60000);
    expect(startWorkflow.mock.calls[0]?.[3]).toMatchObject({
      scheduledFor: new Date(instant).toISOString(),
    });
    await instance.dispatchClaim(claim);
    await outcomes.record(claim.in_flight_workflow_id, null);
    expect(await row()).toEqual(skipped);
    expect(await instance.claim()).toBeUndefined();
  });

  it("SC-k7s2: the wrapper outcome releases the row, the next period waits for its due time", async () => {
    const { instance } = dispatcher();
    await instance.synchronize();
    const workflowId = await launch(instance);

    const accepted = await row();
    expect(accepted).toMatchObject({ in_flight_workflow_id: workflowId, lease_token: null });
    expect(accepted.accepted_at).not.toBeNull();
    // BR-v3h8: three periods of one minute are below the five-minute floor.
    expect(Number(accepted.deadline_ms)).toBe(5 * 60_000);
    expect(await instance.claim()).toBeUndefined();

    await outcomes.record(workflowId, null);
    const released = await row();
    expect(released).toMatchObject({
      in_flight_workflow_id: null,
      accepted_at: null,
      lease_until: null,
      last_error_code: null,
    });
    expect(released.last_success_at).not.toBeNull();
    expect(await instance.claim()).toBeUndefined();
  });

  it("SC-k7s2: an outcome recorded before the start is confirmed does not leave an outcome deadline", async () => {
    const { instance } = dispatcher((workflowId) =>
      outcomes.record(workflowId, APP_SCHEDULE_WORKFLOW_FAILED),
    );
    await instance.synchronize();
    await launch(instance);

    const released = await row();
    expect(released).toMatchObject({
      in_flight_workflow_id: null,
      accepted_at: null,
      lease_token: null,
      last_success_at: null,
      last_error_code: APP_SCHEDULE_WORKFLOW_FAILED,
    });
    expect(released.lease_due).toBe(true);
  });

  it("a start retry after a lost confirmation keeps the ID and the start time", async () => {
    const { instance, startWorkflow } = dispatcher();
    await instance.synchronize();
    const first = await instance.claim();
    await due();
    const retry = await instance.claim();
    expect(retry!.in_flight_workflow_id).toBe(first!.in_flight_workflow_id);
    // The retry reads scheduled_for back from PostgreSQL as a string, not as the claimed Date.
    expect(typeof retry!.scheduled_for).toBe("string");
    expect(new Date(retry!.scheduled_for).getTime()).toBe(new Date(first!.scheduled_for).getTime());
    await instance.deliver(retry);
    expect(startWorkflow).toHaveBeenCalledWith(
      "apps.zaytra-smtp.tick",
      expect.objectContaining({
        input: expect.objectContaining({
          scheduledFor: new Date(retry!.scheduled_for).toISOString(),
        }),
      }),
      expect.anything(),
      expect.objectContaining({ workflowId: first!.in_flight_workflow_id }),
    );
  });

  it("SC-v3h8: a run without an outcome by the deadline is lost; its late outcome does not change the row", async () => {
    const { instance, startWorkflow } = dispatcher();
    await instance.synchronize();
    const lost = await launch(instance);
    await due();
    const lostRow = await instance.claim();
    await instance.deliver(lostRow);
    expect(startWorkflow).toHaveBeenCalledTimes(1);
    expect(await row()).toMatchObject({
      in_flight_workflow_id: null,
      accepted_at: null,
      last_error_code: "APP_SCHEDULE_OUTCOME_MISSING",
    });

    // The next period starts after the deadline, so it gets a new launch ID.
    const now = Date.now();
    const clock = jest.spyOn(Date, "now").mockReturnValue(now + 6 * 60_000);
    let next: string;
    try {
      next = await launch(instance);
    } finally {
      clock.mockRestore();
    }
    expect(next).not.toBe(lost);
    await outcomes.record(lost, null);
    expect(await row()).toMatchObject({
      in_flight_workflow_id: next,
      last_success_at: null,
      last_error_code: null,
    });
  });
});
