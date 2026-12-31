import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { businessPoolOptions, consoleLogger, type DatabaseClient } from "@zaytra/service-runtime";
import { Pool } from "pg";
import * as schema from "../../repositories/models/index.js";

export type Database = NodePgDatabase<typeof schema>;

// A caller can hold the last shared connection while waiting for an Audit
// receipt. The writer must also bound checkout when all its own slots are busy.
export function createSecurityStore(shared: DatabaseClient) {
  const pool = new Pool({
    ...shared.options,
    ...businessPoolOptions,
    password: shared.options.password,
    min: 0,
    max: 4,
    application_name: "zaytra-audit-security",
    connectionTimeoutMillis: 500,
    lock_timeout: 750,
    statement_timeout: 1500,
    idle_in_transaction_session_timeout: 3000,
  });
  pool.on("error", () => {
    consoleLogger.error({ code: "AUDIT_CONNECTION_LOST" }, "Audit connection lost");
  });
  return { pool, db: drizzle({ client: pool, schema }) };
}

let database: Database | null = null;

export function createDatabase(client: DatabaseClient): Database {
  database ??= drizzle({ client, schema });
  return database;
}
