import { randomBytes } from "node:crypto";
import { globSync, readFileSync } from "node:fs";
import { Pool } from "pg";
import { CACHE_SCHEMA_SQL, Cache, MemoryCacheStore, setCacheInstance } from "@zaytra/cache";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "../../repositories/models/index.js";
import { readPlatformSettings } from "../../auth/platformBootstrap.js";

export function platformSettings(required = false) {
  return readPlatformSettings({
    ADMIN_AUTH_CLIENT_SECRET: randomBytes(32).toString("base64url"),
    ADMIN_AUTH_CALLBACK_URLS: JSON.stringify(["http://localhost:3000/api/auth/callback"]),
    IAM_REQUIRE_EMAIL_VERIFICATION: String(required),
  });
}

/** Only migrate a new, test-owned database. The supplied URL is a maintenance connection. */
export async function realmDatabase(
  url: string,
  beforeIdentity?: (pool: Pool, sql: string) => Promise<void>,
) {
  const name = "iam_test_" + randomBytes(10).toString("hex");
  const admin = new Pool({ connectionString: url, max: 1 });
  try {
    await admin.query(`CREATE DATABASE ${name}`);
  } catch (error) {
    await admin.end();
    throw error;
  }
  const connection = new URL(url);
  connection.pathname = "/" + name;
  const pool = new Pool({
    connectionString: connection.toString(),
    application_name: "iam_test_first",
  });
  const replicaPool = new Pool({
    connectionString: connection.toString(),
    application_name: "iam_test_second",
  });
  const db = drizzle(pool, { schema });
  const second = drizzle(replicaPool, { schema });
  async function close() {
    try {
      await Promise.all([pool.end(), replicaPool.end()]);
      await admin.query(`DROP DATABASE ${name}`);
    } finally {
      await admin.end();
    }
  }
  try {
    const files = globSync("migrations/domains/*/*.sql").sort();
    for (const file of files) {
      const migration = readFileSync(file, "utf8").split(/^-- Down Migration/m)[0]!;
      if (file.endsWith("0800_identity__realms.sql")) {
        await beforeIdentity?.(pool, migration);
      }
      await pool.query(migration);
    }
    await pool.query(CACHE_SCHEMA_SQL);
    setCacheInstance(new Cache(new MemoryCacheStore()));
    return { db, second, pool, replicaPool, close };
  } catch (error) {
    await close();
    throw error;
  }
}
export type RealmDatabase = Awaited<ReturnType<typeof realmDatabase>>;
