import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import type { DatabaseClient } from "@zaytra/service-runtime";
import * as schema from "../../repositories/models/index.js";

export const WORKFLOW_CONTROL_DATABASE = Symbol("WORKFLOW_CONTROL_DATABASE");

export type Database = NodePgDatabase<typeof schema>;

export function createDatabase(client: DatabaseClient): Database {
  return drizzle({ client, schema });
}
