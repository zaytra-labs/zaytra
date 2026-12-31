import type { Pool } from "pg";

/** Each process prepares the shared runtime tables before scheduling or admitting commands. */
export async function initializeRuntimeStorage(pool: Pool): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Serialize first startup across replicas, including concurrent schema creation.
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('zaytra.workflow_runtime', 0))",
    );
    await client.query(`
CREATE SCHEMA IF NOT EXISTS workflow_runtime;
CREATE TABLE IF NOT EXISTS workflow_runtime.executor_observation (
 deployment text NOT NULL, system_schema text NOT NULL, application text NOT NULL,
 executor_id text NOT NULL, version text NOT NULL, observed_at timestamptz NOT NULL,
 PRIMARY KEY (deployment,system_schema,application,executor_id,version)
);
CREATE TABLE IF NOT EXISTS workflow_runtime.scheduled_task_run (
  task text NOT NULL,
  scope text NOT NULL,
  bucket text NOT NULL,
  state text NOT NULL CHECK (state IN ('RUNNING', 'DONE')),
  attempt integer NOT NULL DEFAULT 1 CHECK (attempt >= 0),
  claimed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lease_until timestamptz NOT NULL,
  completed_at timestamptz,
  PRIMARY KEY (task, scope, bucket)
);
CREATE INDEX IF NOT EXISTS scheduled_task_run_retention_idx ON workflow_runtime.scheduled_task_run(task, claimed_at);

CREATE TABLE IF NOT EXISTS workflow_runtime.integration_admission (
  dispatcher text PRIMARY KEY,
  request_hash text NOT NULL,
  workflow_id text UNIQUE NOT NULL,
  enqueued_at timestamptz,
  claimed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  settled_at timestamptz
);
CREATE INDEX IF NOT EXISTS integration_outstanding ON workflow_runtime.integration_admission(workflow_id)
  WHERE settled_at IS NULL;

CREATE TABLE IF NOT EXISTS workflow_runtime.command_window (
  application text NOT NULL,
  semantic_key text NOT NULL,
  first_ms bigint NOT NULL,
  expires_ms bigint NOT NULL,
  command_id text NOT NULL,
  request_hash text NOT NULL,
  source_service text,
  scope jsonb NOT NULL,
  state text NOT NULL CHECK (state IN ('reserved', 'accepted')),
  PRIMARY KEY (application, command_id),
  UNIQUE (application, semantic_key, first_ms),
  CHECK (expires_ms > first_ms)
);
CREATE INDEX IF NOT EXISTS command_window_expiry ON workflow_runtime.command_window(application,semantic_key,expires_ms);
`);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
