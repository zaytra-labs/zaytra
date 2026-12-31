import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { Pool, escapeIdentifier } from "pg";

const url = process.env.BOOTSTRAP_TEST_DATABASE_URL;

// Run in different processes so no in-memory handle or cached step survives the failure.
const executor = `
import { DBOS } from "@dbos-inc/dbos-sdk";
const workflow = DBOS.registerWorkflow(async () => {
  const marker = await DBOS.runStep(async () => process.pid, {name:"rememberProcess"});
  if (process.env.CRASH === "yes") process.kill(process.pid, "SIGKILL");
  return marker;
}, {name:"nativeRecovery"});
DBOS.setConfig({
  systemDatabaseUrl:process.env.BOOTSTRAP_TEST_DATABASE_URL,
  systemDatabaseSchemaName:process.env.TEST_SCHEMA,
  name:"test-api", executorID:"api:1", applicationVersion:"v1", listenQueues:[],runAdminServer:false
});
await DBOS.launch();
if (process.env.CRASH === "yes") {
  await DBOS.withNextWorkflowID("interrupted", () => workflow());
} else {
  const result = await DBOS.getResult("interrupted",15);
  console.log("Recovered process " + result);
  await DBOS.shutdown();
}
`;

test(
  "SC-d7p5: restarting the same executor recovers a killed process without repeating its step",
  { skip: !url, timeout: 60000 },
  async (t) => {
    const schema = "native_" + randomUUID().replaceAll("-", "");
    const pool = new Pool({ connectionString: url, max: 1 });
    async function run(crash: boolean) {
      const child = spawn(process.execPath, ["--input-type=module", "-e", executor], {
        env: { ...process.env, TEST_SCHEMA: schema, CRASH: crash ? "yes" : "no" },
        signal: t.signal,
        timeout: 25000,
      });
      let log = "";
      child.stdout.on("data", (chunk) => (log += chunk));
      child.stderr.on("data", (chunk) => (log += chunk));
      const [code, signal] = await once(child, "close");
      assert.equal(signal, crash ? "SIGKILL" : null, log);
      if (!crash) {
        assert.equal(code, 0, log);
      }
      return { pid: child.pid, log };
    }
    try {
      const first = await run(true);
      const pending = await pool.query(
        `SELECT status,executor_id FROM ${escapeIdentifier(schema)}.workflow_status WHERE workflow_uuid='interrupted'`,
      );
      assert.deepEqual(pending.rows, [{ status: "PENDING", executor_id: "api:1" }]);
      const second = await run(false);
      assert.ok(second.log.includes("Recovered process " + first.pid), second.log);
    } finally {
      await pool.query(`DROP SCHEMA IF EXISTS ${escapeIdentifier(schema)} CASCADE`);
      await pool.end();
    }
  },
);
