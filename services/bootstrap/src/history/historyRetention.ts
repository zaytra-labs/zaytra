import { retainWorkflowHistory } from "@zaytra/workflow-runtime";
import { Logger } from "@nestjs/common";
import {
  runtimeHasRole,
  workflowApplicationName,
  type Config,
  type DbConfig,
} from "@zaytra/service-config";
import { DBOS_TRANSACTION_SCHEMA } from "@zaytra/service-runtime";
import { Pool } from "pg";

export const DEFAULT_HISTORY_RETENTION_SECONDS = 3_600;

/**
 * Completed history is kept for at least this period under any policy. Callers waiting for the
 * result of a queued workflow poll its record about once a second; earlier deletion would lose the
 * result between completion and the next poll (WORKFLOW_RESULT_UNAVAILABLE).
 */
export const MIN_COMPLETED_HISTORY_MS = 60_000;

/**
 * Deletion boundary of completed history for the policy period, taking the minimum window into
 * account.
 */
export function historyRetentionCutoff(nowEpochMs: number, retentionSeconds: number): number {
  return nowEpochMs - Math.max(retentionSeconds * 1000, MIN_COMPLETED_HISTORY_MS);
}

/** Validate the checkpoint database before Nest opens listeners or starts executors. */
export function prepareHistoryRetention(config: Config, database: DbConfig) {
  if (!runtimeHasRole(config, "scheduler") || process.env.ZAYTRA_RETAINED_EXECUTOR === "true") {
    return undefined;
  }

  // The scheduler lifts a schema-wide reuse barrier after draining one business pool. All
  // transaction checkpoints must therefore live in that database, regardless of service schema.
  const names: string[] = [];
  for (const [name, runtime] of Object.entries(config.runtimes)) {
    if (!runtime.roles.includes("api") && !runtime.roles.includes("worker")) {
      continue;
    }
    for (const service of runtime.services) {
      const db = config.services[service].db;
      if (
        db &&
        (db.host !== database.host ||
          db.port !== database.port ||
          db.database !== database.database)
      ) {
        throw new Error(
          `Workflow history cleanup requires a shared business database. Runtime "${name}" uses a different database for service "${service}".`,
        );
      }
    }
    names.push(workflowApplicationName(config, name));
  }
  return (business: Pool) => startHistoryRetention(config.workflows!, names, business);
}

/** The scheduler serializes cleanup across schedulers with a per-schema advisory lock. */
function startHistoryRetention(
  workflows: NonNullable<Config["workflows"]>,
  names: string[],
  business: Pool,
): () => Promise<void> {
  const logger = new Logger("WorkflowHistory");
  const system = new Pool({
    connectionString: workflows.dbos_database_url,
    application_name: "zaytra-history-retention",
    max: 1,
  });
  system.on("error", (error) => logger.error(error));
  const schema = workflows.schema ?? "dbos";
  const seconds = workflows.history_retention_seconds ?? DEFAULT_HISTORY_RETENTION_SECONDS;
  let active: Promise<void> | undefined;
  async function cleanup() {
    const now = Date.now();
    const cutoffEpochMs = historyRetentionCutoff(now, seconds);
    const result = await retainWorkflowHistory(system, schema, {
      transactionPool: business,
      transactionSchema: DBOS_TRANSACTION_SCHEMA,
      policies: names.map((applicationName) => ({ applicationName, cutoffEpochMs })),
      batchSize: workflows.history_retention_batch_size ?? 500,
      budgetMs: 5_000,
      orphanCutoffEpochMs: now - 3_600_000,
      orphanScanIntervalMs: 86_400_000,
    });
    if (result.blockedBy === "writers") {
      logger.warn("Workflow history cleanup yielded to writers");
    }
  }
  function tick() {
    if (active) {
      return;
    }
    active = cleanup()
      .catch((error) => logger.error(error))
      .finally(() => {
        active = undefined;
      });
  }
  tick();
  const timer = setInterval(tick, 300_000);
  timer.unref();
  return async () => {
    clearInterval(timer);
    await active;
    await system.end();
  };
}
