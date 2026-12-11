import { retainWorkflowHistory, type HistoryRetentionResult } from "@dbos-inc/dbos-sdk";
import { DBOS_TRANSACTION_SCHEMA } from "@zaytra/service-runtime";
import type { Pool } from "pg";
import { historyRetentionCutoff } from "../control/historyRetention.js";

/** Orphans younger than this interval are not deleted: their owner may still be writing. */
const ORPHAN_GRACE_MS = 3_600_000;
/** A full scan of payloads and checkpoints when looking for orphans runs once a day. */
const ORPHAN_SCAN_INTERVAL_MS = 86_400_000;
/** Budget of one pass; the current bounded page may finish later. */
const PASS_BUDGET_MS = 5_000;
const DEFAULT_BATCH_SIZE = 500;

/**
 * History cleanup of one DBOS system schema whose business checkpoints live in the database of this
 * runtime (`DATABASE_CLIENT`). Applications with different retention periods may live in a shared
 * schema.
 */
export class HistoryRetentionRepository {
  constructor(
    private readonly system: Pool,
    private readonly business: Pool,
    readonly schema: string,
  ) {}

  async cleanup(): Promise<HistoryRetentionResult> {
    // DBOS creates its system schema when it launches, which may happen after the first tick of a
    // fresh database: there is no history to retain yet.
    const { rows } = await this.system.query<{ ready: boolean }>(
      "SELECT to_regclass($1) IS NOT NULL AS ready",
      [`${this.schema}.history_gc_state`],
    );
    if (!rows[0]?.ready) {
      return { busy: false, pages: 0, deleted: 0 };
    }
    const now = Date.now();
    const policies = await this.system.query<{
      name: string;
      retention_seconds: number | null;
      retention_batch_size: number | null;
      enabled: boolean;
    }>(
      `SELECT a.name,a.enabled,p.retention_seconds,p.retention_batch_size
       FROM workflow_control.application a
       LEFT JOIN workflow_control.application_policy p ON p.application_id=a.id
       WHERE a.system_schema=$1`,
      [this.schema],
    );
    const batchSizes = policies.rows.map((p) => p.retention_batch_size ?? DEFAULT_BATCH_SIZE);
    return retainWorkflowHistory(this.system, this.schema, {
      transactionPool: this.business,
      transactionSchema: DBOS_TRANSACTION_SCHEMA,
      // A disabled application, a missing policy or a NULL period protect the application's
      // history.
      policies: policies.rows.map((p) => ({
        applicationName: p.name,
        cutoffEpochMs:
          p.enabled && p.retention_seconds !== null
            ? historyRetentionCutoff(now, p.retention_seconds)
            : null,
      })),
      // The strictest batch boundary; a policy does not shorten the period of a neighbouring
      // application.
      batchSize: batchSizes.length ? Math.min(...batchSizes) : DEFAULT_BATCH_SIZE,
      budgetMs: PASS_BUDGET_MS,
      orphanCutoffEpochMs: now - ORPHAN_GRACE_MS,
      orphanScanIntervalMs: ORPHAN_SCAN_INTERVAL_MS,
    });
  }
}
