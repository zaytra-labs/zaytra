import { initializeHistoryStorage } from "./historyStorage.js";
import { Pool } from "pg";
import { IntegrationAdmission } from "../registry/IntegrationAdmission.js";
import { initializeRuntimeStorage } from "./runtimeStorage.js";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { WorkflowModuleConfig } from "../core/types.js";
import { dbosCliPath } from "./dbosCliPath.js";

const executeFile = promisify(execFile);

/** Prepare the SDK-owned schema without starting an executor or recovering workflows. */
export async function initializeWorkflowDatabase(
  config: Pick<WorkflowModuleConfig, "dbosDatabaseUrl" | "schema">,
): Promise<void> {
  const cli = dbosCliPath();
  try {
    await executeFile(
      process.execPath,
      [cli, "schema", config.dbosDatabaseUrl, "--schema", config.schema ?? "dbos"],
      {
        // The explicit URL must also win when inherited DBOS Cloud variables are present.
        env: { ...process.env, DBOS__CLOUD: "false" },
      },
    );
  } catch (error) {
    // execFile errors contain the full argv, including database credentials.
    const code = (error as NodeJS.ErrnoException).code ?? "unknown";
    throw new Error(`DBOS system schema initialization failed (exit code: ${code})`, {
      cause: error,
    });
  }
  const pool = new Pool({ connectionString: config.dbosDatabaseUrl, max: 1 });
  try {
    await initializeHistoryStorage(pool, config.schema ?? "dbos");
    await initializeRuntimeStorage(pool);
    await new IntegrationAdmission(pool, config.schema).reconcile();
  } finally {
    await pool.end();
  }
}
