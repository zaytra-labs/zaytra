import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import type { DatabaseClient } from "@zaytra/service-runtime";

export const WORKFLOW_CONTROL_DATABASE = Symbol("WORKFLOW_CONTROL_DATABASE");

export type Database = NodePgDatabase;

export function createDatabase(client: DatabaseClient): Database {
  return drizzle({ client });
}
