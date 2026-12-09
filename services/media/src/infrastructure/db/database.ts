import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import type { DatabaseClient } from "@zaytra/service-runtime";
import * as schema from "../../repositories/models";

type DrizzleDatabase = NodePgDatabase<typeof schema>;

let database: DrizzleDatabase | null = null;

export type Database = DrizzleDatabase;

/**
 * Create Drizzle database instance using shared postgres client
 * The client pool is managed by DatabaseModule in bootstrap
 */
export function createDatabase(client: DatabaseClient): Database {
  if (database) {
    return database;
  }

  database = drizzle({ client, schema });
  return database;
}

export function getDatabase(): Database {
  if (!database) {
    throw new Error("Database not initialized. Call createDatabase() first.");
  }
  return database;
}
