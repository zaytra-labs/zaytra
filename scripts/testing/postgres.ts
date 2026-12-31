import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { businessPoolOptions } from "@zaytra/service-runtime";
import { runner } from "node-pg-migrate";

interface Transactions {
  getConnection(): Pick<NodePgDatabase, "execute">;
  run<T>(work: () => Promise<T>): Promise<T>;
}

export const postgresTestUrl = process.env.ZAYTRA_TEST_DATABASE_URL;
if (!postgresTestUrl && process.env.ZAYTRA_PG18_REQUIRED === "1") {
  throw new Error("ZAYTRA_TEST_DATABASE_URL is required for PostgreSQL 18 tests");
}

/** Only migrate and drop the randomly named database created by this invocation. */
export async function isolatedPostgres(
  service: "audit" | "media" | "events" | "notifications" | "apps" | "iam",
) {
  if (!postgresTestUrl) {
    throw new Error("Missing test database URL");
  }
  const url = new URL(postgresTestUrl);
  const admin = new Pool({
    connectionString: url.toString(),
    max: 1,
    connectionTimeoutMillis: 5000,
  });
  const name = "zaytra_test_" + service + "_" + randomUUID().replaceAll("-", "");
  url.pathname = "/" + name;
  let created = false;
  const pool = new Pool({
    ...businessPoolOptions,
    connectionString: url.toString(),
    max: 6,
    connectionTimeoutMillis: 5000,
  });
  async function close() {
    try {
      await pool.end();
      if (created) {
        await admin.query(`DROP DATABASE "${name}"`);
      }
    } finally {
      await admin.end();
    }
  }
  try {
    const version = (await admin.query("SHOW server_version_num")).rows[0].server_version_num;
    assert.equal(Math.floor(Number(version) / 10000), 18);
    await admin.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
    created = true;
    assert.equal((await pool.query("SELECT current_database() AS name")).rows[0].name, name);
    await runner({
      databaseUrl: url.toString(),
      dir: resolve("migrations/domains") + "/**/*.sql",
      useGlob: true,
      direction: "up",
      migrationsTable: "pgmigrations",
      migrationsSchema: service,
      createMigrationsSchema: true,
      singleTransaction: false,
      checkOrder: true,
      log: () => {},
    });
    return { pool, close };
  } catch (error) {
    await close();
    throw error;
  }
}

function gate<T>() {
  let open!: (value: T) => void;
  const wait = new Promise<T>((resolve) => {
    open = resolve;
  });
  return { wait, open };
}

/** Hold the first real transaction until a third connection proves the second one is waiting. */
export async function contend<A, B>(
  pool: Pool,
  tx: Transactions,
  first: () => Promise<A>,
  second: () => Promise<B>,
  rollback: boolean,
) {
  const held = gate<number>(),
    started = gate<number>(),
    release = gate<void>();
  const abort = new Error("Intentional rollback");
  async function pid() {
    await tx.getConnection().execute(sql`SET LOCAL lock_timeout = '8s'`);
    return (await tx.getConnection().execute<{ pid: number }>(sql`SELECT pg_backend_pid() AS pid`))
      .rows[0]!.pid;
  }
  const a = tx.run(async () => {
    const session = await pid();
    const result = await first();
    held.open(session);
    await release.wait;
    if (rollback) {
      throw abort;
    }
    return result;
  });
  const blocker = await Promise.race([
    held.wait,
    a.then(() => {
      throw new Error("First transaction exited early");
    }),
  ]);
  const b = tx.run(async () => {
    started.open(await pid());
    return second();
  });
  const settled = Promise.allSettled([a, b] as const);
  try {
    const waiter = await Promise.race([
      started.wait,
      b.then(() => {
        throw new Error("Second transaction exited early");
      }),
    ]);
    const deadline = Date.now() + 4000;
    for (;;) {
      const { rows } = await pool.query(
        "SELECT $1::int = ANY(pg_blocking_pids($2::int)) AS waiting",
        [blocker, waiter],
      );
      if (rows[0].waiting) {
        break;
      }
      if (Date.now() > deadline) {
        throw new Error("Expected PostgreSQL lock wait was not observed");
      }
      await delay(10);
    }
  } finally {
    release.open();
    await settled;
  }
  const [left, right] = await settled;
  if (rollback) {
    assert.ok(left.status === "rejected" && left.reason === abort);
  } else if (left.status === "rejected") {
    throw left.reason;
  }
  if (right.status === "rejected") {
    throw right.reason;
  }
  return right.value;
}
