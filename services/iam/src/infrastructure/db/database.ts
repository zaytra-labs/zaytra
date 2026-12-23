import { TransactionManager, type DatabaseClient } from "@zaytra/service-runtime";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "../../repositories/models/index.js";

type DrizzleDatabase = NodePgDatabase<typeof schema>;

let database: DrizzleDatabase | null = null;

export type Database = DrizzleDatabase;

export function createDatabase(client: DatabaseClient): Database {
  database ??= drizzle({ client, schema });
  return database;
}

export function getDatabase(): Database {
  if (!database) {
    throw new Error("Database not initialized. Call createDatabase() first.");
  }
  return database;
}

// The kernel, DBOS steps and Better Auth must see the same transaction storage.
const managers = new WeakMap<Database, TransactionManager<Database>>();
export function iamTransactions(db: Database) {
  let manager = managers.get(db);
  if (!manager) {
    manager = TransactionManager.forService("iam", db);
    managers.set(db, manager);
  }
  return manager;
}
