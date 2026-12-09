import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import type { DatabaseClient } from "@zaytra/service-runtime";
import * as schema from "../../repositories/models/index.js";

export type Database = NodePgDatabase<typeof schema>;

let database: Database | null = null;

export function createDatabase(client: DatabaseClient): Database {
  database ??= drizzle({ client, schema });
  return database;
}
