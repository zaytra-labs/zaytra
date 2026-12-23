import pg from "pg";
import { POSTGRES_PORT } from "./stand.js";

export async function connectDatabase(database: string) {
  const client = new pg.Client({
    host: "127.0.0.1",
    port: POSTGRES_PORT,
    user: "postgres",
    password: "postgres",
    database,
  });
  await client.connect();
  return client;
}

export async function query(database: string, sql: string, params: unknown[] = []) {
  const client = await connectDatabase(database);
  try {
    return (await client.query(sql, params)).rows;
  } finally {
    await client.end();
  }
}

/**
 * Workflows of DBOS with their payload, as a relation for `FROM ${workflowHistory} w`. DBOS keeps
 * the arguments and the outcome in tables of their own; the columns of `workflow_status` with the
 * same names are always empty.
 */
export const workflowHistory = `(
  SELECT s.workflow_uuid, s.status, s.attributes, s.executor_id, s.recovery_attempts,
         s.queue_name, s.deduplication_id, s.queue_partition_key, i.inputs, o.output, o.error
  FROM dbos.workflow_status s
  LEFT JOIN dbos.workflow_input i USING (workflow_uuid)
  LEFT JOIN dbos.workflow_output o USING (workflow_uuid))`;
