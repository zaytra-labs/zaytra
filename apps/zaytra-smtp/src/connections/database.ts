import type { DatabaseClient } from "@zaytra/service-runtime";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "./models/index.js";

export type SmtpDatabase = NodePgDatabase<typeof schema>;

export function createSmtpDatabase(databaseClient: unknown): SmtpDatabase {
  if (!databaseClient || typeof databaseClient !== "object" || !("query" in databaseClient)) {
    throw new TypeError("SMTP App host.databaseClient must be a pg Pool");
  }
  return drizzle({ client: databaseClient as DatabaseClient, schema });
}
