import { escapeIdentifier, type Pool } from "pg";
import { historyMutationLockKey } from "./historyRetention.js";

// Zaytra owns the retention fences. Install them once after the official DBOS schema.
export async function initializeHistoryStorage(pool: Pool, schemaName: string) {
  const schema = escapeIdentifier(schemaName);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1::bigint)", [
      historyMutationLockKey(schemaName),
    ]);
    if (
      !(await client.query("SELECT to_regclass($1) AS installed", [schema + ".history_gc_state"]))
        .rows[0].installed
    ) {
      const guardedTables = [
        "workflow_input",
        "workflow_output",
        "notifications",
        "workflow_events",
        "workflow_events_history",
        "streams",
      ];
      const statements = [
        `CREATE TABLE IF NOT EXISTS ${schema}.history_gc_state (
          singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton), cursor jsonb NOT NULL)`,
        `CREATE TABLE IF NOT EXISTS ${schema}.history_gc_pending (workflow_uuid text PRIMARY KEY)`,
        // Fences cover SDK starts, imports and SQL enqueue without adding a polling query.
        // Only a status write or a child reference can race a GC page that is deciding
        // ownership, so only those serialize on the mutation lock; every other insert
        // belongs to a workflow whose status already exists, or is refused by a committed fence.
        `CREATE OR REPLACE FUNCTION ${schema}.history_gc_guard() RETURNS trigger AS $$
        DECLARE target text; child text;
        BEGIN
          IF TG_TABLE_NAME = 'notifications' THEN target := NEW.destination_uuid;
          ELSE target := NEW.workflow_uuid; END IF;
          IF TG_TABLE_NAME = 'operation_outputs' THEN child := NEW.child_workflow_id; END IF;
          IF TG_TABLE_NAME = 'workflow_status' THEN child := NEW.forked_from; END IF;
          IF TG_TABLE_NAME = 'workflow_status' OR child IS NOT NULL THEN
            PERFORM pg_advisory_xact_lock_shared(${historyMutationLockKey(schemaName)}::bigint);
          END IF;
          IF EXISTS (SELECT 1 FROM ${schema}.history_gc_pending WHERE workflow_uuid=target OR workflow_uuid=child) THEN
            RAISE EXCEPTION 'Workflow history has expired and is being collected' USING ERRCODE='55000';
          END IF;
          RETURN NEW;
        END; $$ LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp`,
        ...guardTrigger("history_gc_status_guard", "workflow_status", "BEFORE INSERT"),
        ...guardTrigger("history_gc_child_guard", "operation_outputs", "BEFORE INSERT"),
        ...guardTrigger(
          "history_gc_resume_guard",
          "workflow_status",
          "BEFORE UPDATE",
          "WHEN (OLD.completed_at IS NOT NULL AND NEW.completed_at IS NULL)",
        ),
        ...guardedTables.flatMap((table) =>
          guardTrigger("history_gc_payload_guard", table, "BEFORE INSERT"),
        ),
        `CREATE INDEX IF NOT EXISTS idx_workflow_status_history_gc
          ON ${schema}.workflow_status(completed_at,workflow_uuid) WHERE completed_at IS NOT NULL`,
        `CREATE INDEX IF NOT EXISTS idx_operation_outputs_child_gc
          ON ${schema}.operation_outputs(child_workflow_id,workflow_uuid) WHERE child_workflow_id IS NOT NULL`,
      ];
      for (const statement of statements) {
        await client.query(statement);
      }
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  function guardTrigger(name: string, table: string, timing: string, condition?: string): string[] {
    return [
      `DROP TRIGGER IF EXISTS ${name} ON ${schema}.${table}`,
      `CREATE TRIGGER ${name} ${timing} ON ${schema}.${table}
          FOR EACH ROW ${condition ? `${condition} ` : ""}EXECUTE FUNCTION ${schema}.history_gc_guard()`,
    ];
  }
}
