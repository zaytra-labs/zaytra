import type { Pool, PoolClient } from "pg";
import { IdempotencyConflictError } from "../idempotency/index.js";

type Permit = { dispatcher: string; workflowId: string; requestHash: string };

/**
 * Shared by every owner and every dispatcher in the system database. An unacknowledged
 * enqueue is indistinguishable from an accepted one until DBOS confirms its outcome.
 * Never use a lease, a client deadline or the health of the dispatching process here.
 */
export class IntegrationAdmission {
  private readonly statusTable: string;

  constructor(
    private readonly pool: Pool,
    schema = "dbos",
    private readonly maximum = 8,
  ) {
    this.statusTable = '"' + schema.replaceAll('"', '""') + '".workflow_status';
  }

  async reconcile(db: Pool | PoolClient = this.pool) {
    // A missing child alone proves nothing. An atomic enqueue marker survives
    // retention. Closing a never-enqueued permit fences every delayed start.
    // Use separate statements: after waiting for an enqueue to commit, the
    // second statement must observe the child and its marker in one snapshot.
    await db.query(`UPDATE workflow_runtime.integration_admission p
      SET settled_at = clock_timestamp()
      WHERE p.settled_at IS NULL AND p.enqueued_at IS NULL
        AND NOT EXISTS (SELECT FROM ${this.statusTable} d WHERE d.workflow_uuid=p.dispatcher
          AND d.status NOT IN ('SUCCESS','ERROR','CANCELLED','MAX_RECOVERY_ATTEMPTS_EXCEEDED'))
        AND NOT EXISTS (SELECT FROM ${this.statusTable} w WHERE w.workflow_uuid=p.workflow_id)`);
    await db.query(`UPDATE workflow_runtime.integration_admission p
      SET settled_at = clock_timestamp()
      WHERE p.settled_at IS NULL AND (
        EXISTS (SELECT FROM ${this.statusTable} w WHERE w.workflow_uuid=p.workflow_id
          AND w.status IN ('SUCCESS','ERROR','CANCELLED','MAX_RECOVERY_ATTEMPTS_EXCEEDED'))
        OR (p.enqueued_at IS NOT NULL AND NOT EXISTS (
          SELECT FROM ${this.statusTable} w WHERE w.workflow_uuid=p.workflow_id))
      )`);
  }

  private async transaction<T>(work: (db: PoolClient) => Promise<T>): Promise<T> {
    const db = await this.pool.connect();
    let discard = false;
    try {
      await db.query("BEGIN");
      const result = await work(db);
      await db.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await db.query("ROLLBACK");
      } catch {
        discard = true;
      }
      throw error;
    } finally {
      db.release(discard);
    }
  }

  async enqueue<T>(dispatcher: string, workflowId: string, start: (db: PoolClient) => Promise<T>) {
    return this.transaction(async (db) => {
      const row = await db.query(
        `UPDATE workflow_runtime.integration_admission SET enqueued_at=clock_timestamp()
         WHERE dispatcher=$1 AND workflow_id=$2 AND settled_at IS NULL AND enqueued_at IS NULL`,
        [dispatcher, workflowId],
      );
      if (!row.rowCount) {
        throw new IdempotencyConflictError();
      }
      return start(db);
    });
  }

  async claim({ dispatcher, workflowId, requestHash }: Permit) {
    return this.transaction(async (db) => {
      // A single short critical section. No DBOS or broker calls while holding this lock.
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('workflow_runtime.integration_admission',0))",
      );
      await this.reconcile(db);
      const [existing] = (
        await db.query<{
          dispatcher: string;
          request_hash: string;
          workflow_id: string;
          finished: boolean;
        }>(
          `SELECT dispatcher,request_hash,workflow_id,settled_at IS NOT NULL AS finished
          FROM workflow_runtime.integration_admission WHERE dispatcher=$1 OR workflow_id=$2`,
          [dispatcher, workflowId],
        )
      ).rows;
      if (
        existing &&
        (existing.dispatcher !== dispatcher ||
          existing.request_hash !== requestHash ||
          existing.workflow_id !== workflowId)
      ) {
        throw new IdempotencyConflictError();
      }
      let state: "finished" | "claimed" | "wait";
      if (existing) {
        state = existing.finished ? "finished" : "claimed";
      } else {
        const result = await db.query(
          `INSERT INTO workflow_runtime.integration_admission
          (dispatcher,request_hash,workflow_id)
          SELECT $1,$2,$3 WHERE (SELECT count(*) FROM workflow_runtime.integration_admission
            WHERE settled_at IS NULL) < $4`,
          [dispatcher, requestHash, workflowId, this.maximum],
        );
        state = result.rowCount ? "claimed" : "wait";
      }
      return state;
    });
  }

  async rejectBeforeEnqueue({ dispatcher, workflowId, requestHash }: Permit) {
    const result = await this.pool.query(
      `UPDATE workflow_runtime.integration_admission SET settled_at=clock_timestamp()
       WHERE dispatcher=$1 AND workflow_id=$2 AND request_hash=$3 AND enqueued_at IS NULL
       AND settled_at IS NULL`,
      [dispatcher, workflowId, requestHash],
    );
    return !!result.rowCount;
  }

  async finish({ dispatcher, workflowId, requestHash }: Permit) {
    await this.pool.query(
      `UPDATE workflow_runtime.integration_admission SET settled_at=clock_timestamp()
      WHERE dispatcher=$1 AND workflow_id=$2 AND request_hash=$3 AND settled_at IS NULL`,
      [dispatcher, workflowId, requestHash],
    );
  }
}
