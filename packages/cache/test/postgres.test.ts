import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { bumpTags, createPostgresCache, MemoryValueStore, pruneJournal } from "../src/index.js";
import { CACHE_SCHEMA_SQL } from "../src/postgres/schema.js";

async function until(check: () => boolean) {
  for (let i = 0; i < 200; i++) {
    if (check()) {
      return;
    }
    await delay(10);
  }
  assert.fail("Journal did not converge");
}

it(
  "commits tag versions atomically and recovers when late commits fill a journal page",
  { skip: process.env.CACHE_TEST_POSTGRES !== "1", timeout: 30000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "cache-pg-"));
    const data = join(dir, "db");
    let running = false;
    t.after(() => {
      if (running) {
        execFileSync("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"]);
      }
      rmSync(dir, { recursive: true, force: true });
    });
    execFileSync("initdb", [
      "-D",
      data,
      "-U",
      "postgres",
      "-A",
      "trust",
      "--no-locale",
      "-E",
      "UTF8",
    ]);
    execFileSync("pg_ctl", [
      "-D",
      data,
      "-l",
      join(dir, "server.log"),
      "-o",
      `-k ${dir} -h '' -p 5432`,
      "-w",
      "start",
    ]);
    running = true;
    const pool = new pg.Pool({
      host: dir,
      port: 5432,
      user: "postgres",
      database: "postgres",
      max: 6,
    });
    const first = await pool.connect(),
      second = await pool.connect();
    try {
      await pool.query(CACHE_SCHEMA_SQL);
      await pool.query(CACHE_SCHEMA_SQL);
      await first.query("BEGIN");
      assert.deepEqual(await bumpTags(first, []), []);
      await bumpTags(first, ["demo:rolled-back"]);
      await first.query("ROLLBACK");
      for (const table of ["tag_changes", "tag_versions"]) {
        assert.equal((await pool.query("SELECT * FROM cache." + table)).rowCount, 0);
      }
      await first.query("BEGIN");
      const a = await bumpTags(first, ["demo:b", "demo:a", "demo:b"]);
      assert.deepEqual(
        a.map(([key]) => key),
        ["demo:a", "demo:b"],
      );
      await second.query("BEGIN");
      await bumpTags(second, ["demo:c"]);
      const high = await pool.connect();
      try {
        await bumpTags(high, ["demo:visible"]);
      } finally {
        high.release();
      }
      const service = await createPostgresCache(
        { pool, listenerPool: pool, values: new MemoryValueStore() },
        { request_timeout_ms: 2000, versions: { tick_ms: 10000, window_max_rows: 2 } },
      );
      const cache = service.cache;
      try {
        await until(() => cache.lease.state() === "alive");
        const generation = cache.lease.generation;
        assert.deepEqual(await cache.versionStore.read(["demo:a"]), [["demo:a", "0"]]);
        await first.query("COMMIT");
        await second.query("COMMIT");
        await cache.versionStore.notify!();
        await until(() => cache.lease.generation > generation && cache.lease.state() === "alive");
        assert.deepEqual(await cache.versionStore.read(["demo:a", "demo:b"]), a);
        const journal = await pool.query(
          "SELECT tags,versions::text[] AS versions FROM cache.tag_changes ORDER BY id",
        );
        assert.deepEqual(
          journal.rows[0].versions,
          a.map(([, v]) => v),
        );
        assert.deepEqual(journal.rows[0].tags, ["demo:a", "demo:b"]);
        const read = cache.lease.begin(["demo:a"]);
        cache.lease.end(read, [a[0]!]);
        const updated = await bumpTags(first, ["demo:a"]);
        await cache.versionStore.notify!();
        await until(() => cache.lease.get("demo:a") === updated[0]![1]);
        assert.ok(BigInt(updated[0]![1]) > BigInt(a[0]![1]));
        await pool.query(
          "UPDATE cache.tag_changes SET created_at=now()-interval '1 hour' WHERE id IN (SELECT id FROM cache.tag_changes ORDER BY id LIMIT 2)",
        );
        assert.equal(await service.prune(1), 1);
        assert.equal(await service.prune(), 1);
        assert.equal(await service.prune(), 0);
        assert.equal((await pool.query("SELECT * FROM cache.tag_changes")).rowCount, 2);
        assert.deepEqual(await cache.versionStore.read(["demo:a"]), updated);
        await assert.rejects(
          pruneJournal(pool, { ...cache.options.versions, retention_seconds: 1 }),
          /UNSAFE_RETENTION/,
        );
      } finally {
        await service.close();
      }
    } finally {
      first.release(true);
      second.release(true);
      await pool.end();
    }
  },
);
