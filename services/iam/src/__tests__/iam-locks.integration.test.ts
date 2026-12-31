import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { Client, Pool, type PoolClient } from "pg";
import { sql } from "drizzle-orm";
import { DrizzleDataSource } from "@dbos-inc/drizzle-datasource";
import { dbRetryConfig } from "@dbos-inc/dbos-sdk/internal/utils";
import {
  businessPoolOptions,
  DBOS,
  isTransientOperationFailure,
  toOperationError,
} from "@zaytra/service-runtime";
import { registerTransactionErrorSerialization } from "@zaytra/workflow-runtime";
import { TransactionalStep } from "../workflows/IamTransactionalStep.js";
import { LogoAttachments } from "../workflows/organization-update/LogoAttachments.js";
import { storage } from "./support/rbacStorage.js";

const url = process.env.IAM_RBAC_TEST_DATABASE_URL;
const integration = url ? describe : describe.skip;
const transientCodes = ["57P01", "53300", "08006", "ECONNRESET"] as const;
type LogoMode = "prepare" | "release" | "conflict" | "connection";
type Mode =
  | (typeof transientCodes)[number]
  | "nowait"
  | "commit"
  | "commit-deadlock"
  | "deadlock"
  | "network"
  | "stopped"
  | "domain";

integration("IAM step boundary on PostgreSQL 18 and DBOS", () => {
  const name = "iam_locks_" + randomUUID().replaceAll("-", "");
  let pool: Pool;
  let peer: PoolClient;
  let waiting: Promise<unknown> | undefined;
  let logo: (mode: LogoMode) => Promise<{ calls: number; confirmed: boolean; code?: string }>;
  let run: (
    mode: Mode,
    replayId?: string,
  ) => Promise<{ code?: string; retryable: boolean; details?: unknown }>;
  let attempts = 0;
  const retryDelays = { ...dbRetryConfig };
  beforeAll(async () => {
    // Let the real datasource exhaust its connection retries without minutes of backoff.
    dbRetryConfig.initialBackoffSec = dbRetryConfig.maxBackoffSec = 0.001;
    pool = new Pool({ connectionString: url });
    expect((await pool.query("SELECT current_database() AS db")).rows[0].db).toBe(
      "zaytra_iam_rbac_test",
    );
    await pool.query(`CREATE SCHEMA ${name};
      CREATE TABLE ${name}.locks(id int PRIMARY KEY);
      INSERT INTO ${name}.locks VALUES (1),(2);
      CREATE FUNCTION ${name}.fail_commit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.id = 4 THEN
          RAISE EXCEPTION 'deferred deadlock' USING ERRCODE='40P01';
        END IF;
        RAISE EXCEPTION 'deferred lock timeout' USING ERRCODE='55P03';
      END $$;
      CREATE CONSTRAINT TRIGGER fail_commit AFTER INSERT ON ${name}.locks
        DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ${name}.fail_commit();`);
    const { tx } = storage(pool);
    const dbosDataSource = new DrizzleDataSource(
      name,
      { connectionString: url, ...businessPoolOptions },
      {},
      name,
    );
    logo = DBOS.registerWorkflow(
      async (mode: LogoMode) => {
        let calls = 0;
        const attachments = new LogoAttachments({
          call: async (_name: string, input: { attachmentId: string }) => {
            calls++;
            if (mode === "conflict") {
              throw new Error("IDEMPOTENCY_CONFLICT");
            }
            if (mode === "prepare" && calls <= 3) {
              throw new Error("Media timeout");
            }
            if (mode === "connection" && calls === 1) {
              throw Object.assign(new Error("Connection lost"), { code: "08006" });
            }
            if (mode === "release" && calls <= 3) {
              return { attachmentId: input.attachmentId, code: "LINKED" };
            }
            return {
              attachmentId: input.attachmentId,
              code: mode === "prepare" ? "LINKED" : "RELEASED",
            };
          },
        } as never);
        const params = { organizationId: "org", fileId: "file", attachmentId: "logo" };
        try {
          if (mode === "prepare") {
            await attachments.prepare({ ...params, operation: "prepare" });
          } else {
            await attachments.release({
              ...params,
              operation: "release",
              effectId: "release",
              fenceIfAbsent: true,
            });
          }
          return { calls, confirmed: true };
        } catch (error) {
          return { calls, confirmed: false, code: toOperationError(error).code };
        }
      },
      { name: name + "_logo" },
    );
    class Probe {
      readonly transactionKernel = { repository: { txManager: tx, dbosDataSource } };
      @TransactionalStep()
      async change(mode: Mode) {
        attempts++;
        const db = tx.getConnection();
        const table = sql.raw(name + ".locks");
        if (mode === "stopped") {
          throw new Error("wrapped", {
            cause: Object.assign(new Error("connection lost"), { code: "08006", retryable: false }),
          });
        } else if (mode === "domain") {
          throw Object.assign(new Error("Stale command"), {
            code: "STALE",
            retryable: false,
            details: { position: 1 },
          });
        } else if (mode === "ECONNRESET") {
          throw new Error("sensitive statement", {
            cause: Object.assign(new Error("connection lost"), { code: mode }),
          });
        } else if (mode === "57P01" || mode === "53300" || mode === "08006") {
          await db.execute(
            sql.raw(
              "DO $$ BEGIN RAISE EXCEPTION 'sensitive statement' USING ERRCODE='" +
                mode +
                "'; END $$",
            ),
          );
        } else if (mode === "commit") {
          await db.execute(sql`INSERT INTO ${table} VALUES (3)`);
        } else if (mode === "commit-deadlock") {
          // A second execution would otherwise keep provoking a native serialization retry.
          if (attempts > 1) {
            throw new Error("Repeated a deadlocked write");
          }
          await db.execute(sql`INSERT INTO ${table} VALUES (4)`);
        } else if (mode === "nowait") {
          await db.execute(sql`SELECT id FROM ${table} WHERE id=1 FOR UPDATE NOWAIT`);
        } else if (mode === "deadlock") {
          await db.execute(sql`SET LOCAL deadlock_timeout='50ms'`);
          await db.execute(sql`SELECT id FROM ${table} WHERE id=2 FOR UPDATE`);
          waiting = peer
            .query(`SELECT id FROM ${name}.locks WHERE id=2 FOR UPDATE`)
            .catch(() => undefined);
          await db.execute(sql`SELECT id FROM ${table} WHERE id=1 FOR UPDATE`);
        } else {
          const server = createServer((socket) => socket.on("error", () => {}));
          await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
          try {
            const address = server.address();
            if (!address || typeof address === "string") {
              throw new Error("Missing port");
            }
            const client = new Client({
              host: "127.0.0.1",
              port: address.port,
              connectionTimeoutMillis: 100,
              ssl: false,
            });
            try {
              await client.connect();
            } finally {
              await client.end();
            }
          } finally {
            server.close();
          }
        }
      }
    }
    const probe = new Probe();
    run = DBOS.registerWorkflow(
      async (mode: Mode, replayId?: string) => {
        try {
          await probe.change(mode);
        } catch (error) {
          // DBOS 5.9 removes datasource checkpoints when a workflow finishes. Seed a
          // second execution while the failed transaction is still its only checkpoint.
          if (replayId) {
            const { rows } = await pool.query(
              `INSERT INTO ${name}.transaction_completion(workflow_id,function_num,error)
               SELECT $1,function_num,error FROM ${name}.transaction_completion WHERE workflow_id=$2 RETURNING error`,
              [replayId, DBOS.workflowID],
            );
            expect(rows).toHaveLength(1);
            expect(rows[0].error).not.toContain("sensitive statement");
            expect(rows[0].error).not.toContain("RAISE EXCEPTION");
          }
          const failure = toOperationError(error);
          return {
            code: failure.code,
            retryable: isTransientOperationFailure(error),
            ...(failure.details && { details: failure.details }),
          };
        }
        throw new Error("Expected the transaction to fail");
      },
      { name },
    );
    registerTransactionErrorSerialization();
    DBOS.setConfig({ systemDatabaseUrl: url!, systemDatabaseSchemaName: name + "_sys", name });
    await DBOS.launch();
  }, 30000);
  afterAll(async () => {
    Object.assign(dbRetryConfig, retryDelays);
    if (DBOS.isInitialized()) {
      await DBOS.shutdown({ deregister: true });
    }
    await pool?.end();
  });
  it.each([
    ["prepare", 3, false],
    ["release", 4, true],
    ["connection", 2, true],
    ["conflict", 1, false],
  ] as const)(
    "uses the correct DBOS retry policy for %s",
    async (mode, calls, confirmed) => {
      const result = await logo(mode);
      expect(result).toMatchObject({ calls, confirmed });
      if (mode === "conflict") {
        expect(result.code).toBe("IDEMPOTENCY_CONFLICT");
      }
    },
    20000,
  );

  async function replayFailure(mode: Mode) {
    const replayId = randomUUID();
    attempts = 0;
    const live = await run(mode, replayId);
    const executed = attempts;
    const replayed = await DBOS.withNextWorkflowID(replayId, () => run(mode));
    expect(attempts).toBe(executed);
    expect(replayed).toEqual(live);
    return { live, executed };
  }

  it("keeps explicit retry decisions and distinguishes domain errors from driver codes", async () => {
    expect(await replayFailure("stopped")).toEqual({
      live: { code: "08006", retryable: false },
      executed: 1,
    });
    expect(await replayFailure("domain")).toEqual({
      live: { code: "STALE", retryable: false, details: { position: 1 } },
      executed: 1,
    });
  });

  it.each(transientCodes)(
    "replays %s from the transaction checkpoint before the retry decision",
    async (code) => {
      expect((await replayFailure(code)).live).toEqual({ code, retryable: true });
    },
  );

  it.each(["nowait", "commit", "commit-deadlock", "deadlock", "network"] as const)(
    "SC-rb32: classifies %s and records the database failure",
    async (mode) => {
      peer = await pool.connect();
      waiting = undefined;
      try {
        await peer.query("BEGIN");
        await peer.query("SET LOCAL deadlock_timeout='5s'");
        await peer.query(`SELECT * FROM ${name}.locks WHERE id=1 FOR UPDATE`);
        const { live, executed } = await replayFailure(mode);
        if (mode === "network") {
          expect(live.retryable).toBe(true);
          return;
        }
        const code = mode.endsWith("deadlock") ? "40P01" : "55P03";
        expect(executed).toBe(1);
        expect(live).toEqual({ code, retryable: false });
        expect((await pool.query(`SELECT * FROM ${name}.locks WHERE id IN (3,4)`)).rowCount).toBe(
          0,
        );
      } finally {
        let discard = true;
        try {
          await waiting;
          await peer.query("ROLLBACK");
          discard = false;
        } finally {
          peer.release(discard);
        }
      }
    },
    15000,
  );
});
