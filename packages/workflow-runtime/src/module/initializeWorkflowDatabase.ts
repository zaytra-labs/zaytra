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
}
