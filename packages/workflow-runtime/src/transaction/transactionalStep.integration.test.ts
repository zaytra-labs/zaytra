import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { DBOS } from "@dbos-inc/dbos-sdk";
import { DrizzleDataSource } from "@dbos-inc/drizzle-datasource";
import { sql, type SQL } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool, type PoolClient } from "pg";
import { retryDurableOperation } from "../step/retryOperation.js";
import { runStep } from "../step/runStep.js";
import { registerTransactionErrorSerialization } from "./transactionFailures.js";
import { runTransactionalStep } from "./runTransactionalStep.js";

const databaseUrl = process.env.DBOS_TRANSACTIONAL_STEP_TEST_DATABASE_URL;
const describeIntegration = databaseUrl ? describe : describe.skip;
const workflowPrefix = `transactional-step-${process.pid}`;

type Behavior = "success" | "failure" | "40001" | "40P01";
type CrashPoint = "before-commit" | "after-commit";
type ExecuteQuery = Parameters<NodePgDatabase["execute"]>[0];

// ts-jest type-checks with Node10 resolution and loads drizzle-orm's SQL declarations twice.
const query = (statement: SQL): ExecuteQuery => statement as unknown as ExecuteQuery;

class ExternalTransactionManager {
  private readonly current = new AsyncLocalStorage<NodePgDatabase>();

  getConnection(): NodePgDatabase {
    const transaction = this.current.getStore();
    if (!transaction) {
      throw new Error("No external transaction is active");
    }
    return transaction;
  }

  async runWithExistingTransaction<TResult>(
    tx: NodePgDatabase,
    callback: () => Promise<TResult>,
  ): Promise<TResult> {
    const active = this.current.getStore();
    if (active && active !== tx) {
      throw new Error("Attempted to replace the active transaction");
    }
    return this.current.run(tx, callback);
  }
}

describeIntegration("TransactionalStep DBOS integration", () => {
  let client: Pool;
  let dataSource: DrizzleDataSource<NodePgDatabase>;
  let workflow: (key: string, behavior: Behavior) => Promise<number>;
  let interrupted: (key: string, point: CrashPoint) => Promise<number>;
  let typedResult: (key: string) => Promise<string>;
  let monitor: (key: string) => Promise<string[]>;
  let classified: (key: string, code: string) => Promise<unknown>;
  const liveFailures = new Map<string, unknown>();
  let retried: (key: string, sqlState: string) => Promise<string>;
  const callbackAttempts = new Map<string, number>();
  const crashes = new Map<string, Crash>();
  const observedCodes = new Map<string, unknown[]>();
  const txManager = new ExternalTransactionManager();

  beforeAll(async () => {
    const url = databaseUrl!;
    client = new Pool({ connectionString: url, max: 1 });

    await client.query(`CREATE SCHEMA IF NOT EXISTS "dbos"`);
    await client.query(`
      CREATE TABLE IF NOT EXISTS "dbos".transaction_completion (
        workflow_id TEXT NOT NULL,
        function_num INT NOT NULL,
        output TEXT,
        error TEXT,
        created_at BIGINT NOT NULL DEFAULT (EXTRACT(EPOCH FROM now()) * 1000)::bigint,
        PRIMARY KEY (workflow_id, function_num)
      )
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS transactional_step_integration_rows (
        key TEXT PRIMARY KEY,
        value INT NOT NULL
      )
    `);

    dataSource = new DrizzleDataSource(
      `${workflowPrefix}-datasource`,
      { connectionString: url, max: 2 },
      {},
      "dbos",
    );

    expect(
      () =>
        new DrizzleDataSource(
          `${workflowPrefix}-datasource`,
          { connectionString: url, max: 2 },
          {},
          "dbos",
        ),
    ).toThrow("already registered");

    workflow = DBOS.registerWorkflow(
      async (key: string, behavior: Behavior): Promise<number> =>
        runTransactionalStep(
          async () => {
            const attempt = (callbackAttempts.get(key) ?? 0) + 1;
            callbackAttempts.set(key, attempt);
            const transaction = txManager.getConnection();

            await transaction.execute(
              query(sql`
              INSERT INTO transactional_step_integration_rows (key, value)
              VALUES (${key}, 1)
              ON CONFLICT (key)
              DO UPDATE SET value = transactional_step_integration_rows.value + 1
            `),
            );

            if (behavior === "failure") {
              throw new Error(`transactional failure attempt ${attempt}`);
            }

            if ((behavior === "40001" || behavior === "40P01") && attempt === 1) {
              throw Object.assign(new Error("transaction rolled back"), { code: behavior });
            }

            const rows = await transaction.execute<{ value: number }>(
              query(sql`
              SELECT value
              FROM transactional_step_integration_rows
              WHERE key = ${key}
            `),
            );
            return rows.rows[0]?.value ?? 0;
          },
          {
            methodName: "writeIntegrationRow",
            txManager: () => txManager,
            dataSource: () => dataSource,
          },
        ),
      { name: `${workflowPrefix}-workflow` },
    );

    const nextAttempt = (key: string): number => {
      const attempt = (callbackAttempts.get(key) ?? 0) + 1;
      callbackAttempts.set(key, attempt);
      return attempt;
    };
    const transactional = <TResult>(work: () => Promise<TResult>): Promise<TResult> =>
      runTransactionalStep(work, {
        methodName: "integrationStep",
        txManager: () => txManager,
        dataSource: () => dataSource,
      });

    interrupted = DBOS.registerWorkflow(
      async (key: string, point: CrashPoint): Promise<number> => {
        const crash = crashes.get(key)!;
        const value = await transactional(async () => {
          nextAttempt(key);
          const transaction = txManager.getConnection();
          const rows = await transaction.execute<{ value: number }>(
            query(sql`
              INSERT INTO transactional_step_integration_rows (key, value) VALUES (${key}, 1)
              ON CONFLICT (key)
              DO UPDATE SET value = transactional_step_integration_rows.value + 1
              RETURNING value
            `),
          );
          if (point === "before-commit") {
            await crash.reach(transaction);
          }
          return rows.rows[0]!.value;
        });
        if (point === "after-commit") {
          await crash.reach();
        }
        return value;
      },
      { name: `${workflowPrefix}-interrupted` },
    );

    typedResult = DBOS.registerWorkflow(
      async (key: string): Promise<string> => {
        const input = { revision: nextAttempt(key) };
        const stored = await runStep(
          async () => ({ at: new Date("2026-12-01T10:00:00.000Z"), input }),
          { methodName: "readSnapshot" },
          { workflowId: DBOS.workflowID! },
        );
        await crashes.get(key)!.reach();
        return JSON.stringify([stored!.at instanceof Date, stored!.at, stored!.input.revision]);
      },
      { name: `${workflowPrefix}-typed` },
    );

    monitor = DBOS.registerWorkflow(
      async (key: string): Promise<string[]> => {
        const observed: string[] = [];
        for (;;) {
          try {
            const state = await runStep(
              async () => {
                if (nextAttempt(key) === 1) {
                  throw Object.assign(new Error("Provider needs new credentials"), {
                    code: "PROVIDER_AUTHENTICATION",
                    retryable: false,
                    details: { disposition: "AWAIT_CONFIGURATION", effect: "NOT_APPLIED" },
                  });
                }
                return "ready";
              },
              { methodName: "observeProvider" },
              { workflowId: DBOS.workflowID! },
            );
            observed.push(state!);
            await crashes.get(key)!.reach();
            return observed;
          } catch (error) {
            const { code, retryable, details } = error as Record<string, unknown>;
            if ((details as { disposition?: string })?.disposition !== "AWAIT_CONFIGURATION") {
              throw error;
            }
            observed.push(JSON.stringify({ code, retryable, details }));
          }
        }
      },
      { name: `${workflowPrefix}-monitor` },
    );

    classified = DBOS.registerWorkflow(
      async (key: string, code: string) => {
        let outcome: unknown;
        try {
          await transactional(async () => {
            if (nextAttempt(key) > 1) {
              return;
            }
            if (code === "55P03") {
              // The deferred trigger runs after the transaction callback returns.
              await txManager.getConnection().execute(
                query(
                  sql.raw(`
                CREATE TEMP TABLE deferred_lock_probe (id int) ON COMMIT DROP;
                CREATE FUNCTION pg_temp.reject_commit() RETURNS trigger LANGUAGE plpgsql AS $$
                BEGIN RAISE EXCEPTION 'sensitive statement' USING ERRCODE='55P03'; END $$;
                CREATE CONSTRAINT TRIGGER reject_commit AFTER INSERT ON deferred_lock_probe
                  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pg_temp.reject_commit();
                INSERT INTO deferred_lock_probe VALUES (1);
              `),
                ),
              );
              return;
            }
            if (code === "RESOURCE_BUSY") {
              throw Object.assign(new Error("busy"), {
                code,
                retryable: true,
                details: { reason: "locked" },
              });
            }
            throw Object.assign(new Error("sensitive statement"), { code, retryable: false });
          });
        } catch (error) {
          const { message, code, retryable, details } = error as Record<string, unknown>;
          outcome = { message, code, retryable, details };
        }
        if (!liveFailures.has(key)) {
          liveFailures.set(key, outcome);
        }
        await crashes.get(key)!.reach();
        return outcome;
      },
      { name: `${workflowPrefix}-classified` },
    );

    retried = DBOS.registerWorkflow(
      async (key: string, sqlState: string): Promise<string> =>
        retryDurableOperation(async () => {
          try {
            return await transactional(async () => {
              if (nextAttempt(key) === 1) {
                await txManager
                  .getConnection()
                  .execute(
                    query(
                      sql.raw(
                        `DO $$ BEGIN RAISE EXCEPTION 'lost' USING ERRCODE='${sqlState}'; END $$`,
                      ),
                    ),
                  );
              }
              return "applied";
            });
          } catch (error) {
            await crashes.get(key)?.reach();
            const failure = error as { code?: string; cause?: { code?: string } };
            observedCodes.set(key, [
              ...(observedCodes.get(key) ?? []),
              failure.code ?? failure.cause?.code,
            ]);
            throw error;
          }
        }),
      { name: `${workflowPrefix}-retried` },
    );

    registerTransactionErrorSerialization();
    DBOS.setConfig({
      systemDatabaseUrl: url,
      systemDatabaseSchemaName: "dbos",
      name: `${workflowPrefix}-app`,
      executorID: `${workflowPrefix}-slot-1`,
      applicationVersion: `${workflowPrefix}-v1`,
    });
    await DBOS.launch();
  });

  afterAll(async () => {
    if (DBOS.isInitialized()) {
      await DBOS.shutdown({ deregister: true });
    }
    if (client) {
      await client.end();
    }
  });

  it("SC-f62b: commits the user write and checkpoint atomically and replays success", async () => {
    const key = `success-${randomUUID()}`;
    const workflowId = `${workflowPrefix}-${randomUUID()}`;

    await expect(DBOS.withNextWorkflowID(workflowId, () => workflow(key, "success"))).resolves.toBe(
      1,
    );
    await expect(DBOS.withNextWorkflowID(workflowId, () => workflow(key, "success"))).resolves.toBe(
      1,
    );

    const rows = await client.query<{ value: number }>(
      "SELECT value FROM transactional_step_integration_rows WHERE key = $1",
      [key],
    );
    const checkpoints = await client.query<{ output: string | null; error: string | null }>(
      `SELECT output, error
       FROM dbos.operation_outputs
       WHERE workflow_uuid = $1 AND function_id = 0`,
      [workflowId],
    );

    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0]?.value).toBe(1);
    expect(checkpoints.rows).toHaveLength(1);
    expect(checkpoints.rows[0]?.output).not.toBeNull();
    expect(checkpoints.rows[0]?.error).toBeNull();
    expect(callbackAttempts.get(key)).toBe(1);
  });

  it("SC-9cf7: rolls back user writes, checkpoints the error and replays the error", async () => {
    const key = `failure-${randomUUID()}`;
    const workflowId = `${workflowPrefix}-${randomUUID()}`;

    const firstError = await captureError(() =>
      DBOS.withNextWorkflowID(workflowId, () => workflow(key, "failure")),
    );
    const replayedError = await captureError(() =>
      DBOS.withNextWorkflowID(workflowId, () => workflow(key, "failure")),
    );

    const rows = await client.query(
      "SELECT value FROM transactional_step_integration_rows WHERE key = $1",
      [key],
    );
    const checkpoints = await client.query<{ output: string | null; error: string | null }>(
      `SELECT output, error
       FROM dbos.operation_outputs
       WHERE workflow_uuid = $1 AND function_id = 0`,
      [workflowId],
    );

    expect(firstError.message).toBe("transactional failure attempt 1");
    expect(replayedError.message).toBe(firstError.message);
    expect(rows.rows).toHaveLength(0);
    expect(checkpoints.rows).toHaveLength(1);
    expect(checkpoints.rows[0]?.output).toBeNull();
    expect(checkpoints.rows[0]?.error).not.toBeNull();
    expect(callbackAttempts.get(key)).toBe(1);
  });

  it.each(["40001", "40P01"] as const)(
    "SC-9cf7: retries SQLSTATE %s by default without committing an intermediate write",
    async (code) => {
      const key = `serialization-${randomUUID()}`;
      const workflowId = `${workflowPrefix}-${randomUUID()}`;

      await expect(DBOS.withNextWorkflowID(workflowId, () => workflow(key, code))).resolves.toBe(1);

      const rows = await client.query<{ value: number }>(
        "SELECT value FROM transactional_step_integration_rows WHERE key = $1",
        [key],
      );
      const checkpoints = await client.query(
        `SELECT output, error
       FROM dbos.operation_outputs
       WHERE workflow_uuid = $1 AND function_id = 0`,
        [workflowId],
      );

      expect(callbackAttempts.get(key)).toBe(2);
      expect(rows.rows).toHaveLength(1);
      expect(rows.rows[0]?.value).toBe(1);
      expect(checkpoints.rows).toHaveLength(1);
    },
  );

  /** Runs a workflow until its crash point and abandons it there without any cleanup. */
  async function crashAt(key: string, start: () => Promise<{ getResult(): Promise<unknown> }>) {
    const crash = new Crash();
    crashes.set(key, crash);
    (await start()).getResult().catch(() => undefined);
    await crash.reached;
  }

  /** Restarts DBOS, which recovers the workflows that the stopped executor left pending. */
  async function recover<TResult>(workflowId: string): Promise<TResult> {
    await DBOS.shutdown();
    await DBOS.launch();
    return (await DBOS.retrieveWorkflow<TResult>(workflowId).getResult())!;
  }

  async function committedState(key: string, workflowId: string) {
    const rows = await client.query<{ value: number }>(
      "SELECT value FROM transactional_step_integration_rows WHERE key = $1",
      [key],
    );
    const checkpoints = await client.query(
      "SELECT 1 FROM dbos.transaction_completion WHERE workflow_id = $1",
      [workflowId],
    );
    return { values: rows.rows.map((row) => row.value), checkpoints: checkpoints.rows.length };
  }

  it.each([
    { point: "before-commit" as const, left: { values: [], checkpoints: 0 }, attempts: 2 },
    { point: "after-commit" as const, left: { values: [1], checkpoints: 1 }, attempts: 1 },
  ])(
    "SC-af4d: a crash $point leaves the write and its checkpoint together or neither",
    async ({ point, left, attempts }) => {
      const key = `crash-${randomUUID()}`;
      const workflowId = `${workflowPrefix}-${randomUUID()}`;
      await crashAt(key, () =>
        DBOS.startWorkflow(interrupted, { workflowID: workflowId })(key, point),
      );
      expect(await committedState(key, workflowId)).toEqual(left);

      expect(await recover(workflowId)).toBe(1);
      // DBOS 5.9 clears the datasource checkpoint once the workflow completes.
      expect(await committedState(key, workflowId)).toEqual({ values: [1], checkpoints: 0 });
      expect(callbackAttempts.get(key)).toBe(attempts);
    },
    30_000,
  );

  it("SC-d4c6: a resumed workflow reads the stored result with its type, not the current input", async () => {
    const key = `typed-${randomUUID()}`;
    const workflowId = `${workflowPrefix}-${randomUUID()}`;
    await crashAt(key, () => DBOS.startWorkflow(typedResult, { workflowID: workflowId })(key));
    expect(JSON.parse(await recover<string>(workflowId))).toEqual([
      true,
      "2026-12-01T10:00:00.000Z",
      1,
    ]);
    expect(callbackAttempts.get(key)).toBe(2);
  }, 30_000);

  it("SC-wed1: a monitor recovers the same configuration descriptor and keeps observing", async () => {
    const key = `monitor-${randomUUID()}`;
    const workflowId = `${workflowPrefix}-${randomUUID()}`;
    await crashAt(key, () => DBOS.startWorkflow(monitor, { workflowID: workflowId })(key));
    expect(await recover<string[]>(workflowId)).toEqual([
      JSON.stringify({
        code: "PROVIDER_AUTHENTICATION",
        retryable: false,
        details: { disposition: "AWAIT_CONFIGURATION", effect: "NOT_APPLIED" },
      }),
      "ready",
    ]);
    expect(callbackAttempts.get(key)).toBe(2);
  }, 30_000);

  it.each([
    { code: "08006", source: "datasource" },
    { code: "40001", source: "workflow" },
    { code: "55P03", source: "datasource" },
    { code: "55P03", source: "workflow" },
    { code: "RESOURCE_BUSY", source: "datasource" },
    { code: "RESOURCE_BUSY", source: "workflow" },
  ])(
    "SC-wed1: preserves $code and the retry decision through $source replay",
    async ({ code, source }) => {
      const key = randomUUID();
      const workflowID = `${workflowPrefix}-${key}`;
      await crashAt(key, () => DBOS.startWorkflow(classified, { workflowID })(key, code));
      const { rows } = await client.query<{ error: string }>(
        `SELECT error FROM dbos.transaction_completion WHERE workflow_id = $1
         UNION ALL SELECT error FROM dbos.operation_outputs WHERE workflow_uuid = $1`,
        [workflowID],
      );
      expect(rows).toHaveLength(2);
      for (const { error } of rows) {
        expect(error).not.toMatch(/sensitive statement|deferred_lock_probe|reject_commit/);
      }
      if (source === "datasource") {
        // Model a crash after the datasource checkpoint but before DBOS records the step.
        await client.query("DELETE FROM dbos.operation_outputs WHERE workflow_uuid = $1", [
          workflowID,
        ]);
      }
      const restored = await recover(workflowID);
      const expected =
        code === "RESOURCE_BUSY"
          ? { message: "busy", code, retryable: true, details: { reason: "locked" } }
          : {
              message: "Database transaction failed",
              code,
              retryable: code === "55P03" ? undefined : false,
            };
      expect(callbackAttempts.get(key)).toBe(1);
      expect(liveFailures.get(key)).toEqual(expected);
      expect(restored).toEqual(expected);
    },
    30_000,
  );

  it("SC-wed2: a replay without a recorded decision retries a lost connection, not a lock timeout", async () => {
    const replayFirstAttempt = async (key: string, sqlState: string) => {
      const workflowID = `${workflowPrefix}-${randomUUID()}`;
      await crashAt(key, () => DBOS.startWorkflow(retried, { workflowID })(key, sqlState));
      expect(observedCodes.has(key)).toBe(false);
      return recover<string>(workflowID);
    };

    const connection = `connection-${randomUUID()}`;
    await expect(retried(connection, "08006")).resolves.toBe("applied");
    expect(callbackAttempts.get(connection)).toBe(2);

    const lock = `lock-${randomUUID()}`;
    await expect(replayFirstAttempt(lock, "55P03")).rejects.toMatchObject({ code: "55P03" });
    expect(observedCodes.get(lock)).toEqual(["55P03"]);
    expect(callbackAttempts.get(lock)).toBe(1);

    const { rows: stored } = await client.query<{ record: string }>(
      `SELECT concat(o.output, o.error, w.output, w.error) AS record
       FROM dbos.workflow_status w JOIN dbos.operation_outputs o USING (workflow_uuid)
       WHERE w.name = $1`,
      [`${workflowPrefix}-retried`],
    );
    expect(stored.some(({ record }) => record.includes("55P03"))).toBe(true);
    for (const { record } of stored) {
      expect(record).not.toMatch(/Failed query|RAISE EXCEPTION/);
    }
  }, 30_000);

  it("finds the migrated transaction completion contract at startup", async () => {
    const columns = await client.query<{ column_name: string }>(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'dbos'
        AND table_name = 'transaction_completion'
      ORDER BY ordinal_position
    `);

    expect(columns.rows.map((column) => column.column_name)).toEqual([
      "workflow_id",
      "function_num",
      "output",
      "error",
      "created_at",
    ]);
    expect(DBOS.isInitialized()).toBe(true);
    expect(dataSource.name).toBe(`${workflowPrefix}-datasource`);
    expect(
      () =>
        new DrizzleDataSource(
          `${workflowPrefix}-lazy-datasource`,
          { connectionString: databaseUrl!, max: 2 },
          {},
          "dbos",
        ),
    ).toThrow();
  });
});

/** The first execution to arrive stops here for good, as if its process had been killed. */
class Crash {
  private arrived = false;
  private arrive!: () => void;
  readonly reached = new Promise<void>((resolve) => {
    this.arrive = resolve;
  });

  async reach(transaction?: NodePgDatabase): Promise<void> {
    if (this.arrived) {
      return;
    }
    this.arrived = true;
    if (transaction) {
      // Only the connection goes away: the open transaction gets neither COMMIT nor ROLLBACK.
      const { client } = (transaction as unknown as { session: { client: PoolClient } }).session;
      client.on("error", () => undefined);
      client.release(true);
    }
    this.arrive();
    await new Promise<never>(() => undefined);
  }
}

async function captureError(callback: () => Promise<unknown>): Promise<Error> {
  try {
    await callback();
  } catch (error) {
    if (error instanceof Error) {
      return error;
    }
    throw new Error(`Expected Error, received ${String(error)}`, { cause: error });
  }
  throw new Error("Expected callback to throw");
}
