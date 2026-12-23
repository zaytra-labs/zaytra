/**
 * Integration tests of tag versions, the journal and the channel against a real PostgreSQL.
 *
 * An empty database is required: `CACHE_PG_TEST_URL=postgres://…/cache_versions_test`. The test creates the
 * `cache` schema (`CACHE_SCHEMA_SQL`) itself and clears the tables before each case.
 */
import { randomUUID } from "node:crypto";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  jest,
  test,
} from "@jest/globals";
import pg from "pg";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import {
  Cache,
  InvalidationScope,
  MemoryValueStore,
  PostgresVersionChannel,
  PostgresVersionStore,
  CACHE_SCHEMA_SQL,
  resolveCacheOptions,
  setCacheInstance,
} from "@zaytra/cache";
import { TagChanges, drizzleTagChangeWriter } from "@zaytra/workflow-runtime";
import { TransactionManager } from "../../TransactionManager.js";

const url = process.env.CACHE_PG_TEST_URL;
const describePg = url ? describe : describe.skip;
jest.setTimeout(60_000);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check: () => boolean | Promise<boolean>, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) {
      throw new Error("timeout");
    }
    await sleep(20);
  }
}

describePg("cache.tag_versions and cache.tag_changes", () => {
  let pool: pg.Pool;
  let db: NodePgDatabase;
  let versions: PostgresVersionStore;
  let cache: Cache;

  const journal = async () =>
    (
      await pool.query<{ tags: string[]; versions: string[] }>(
        "SELECT tags, versions::text[] AS versions FROM cache.tag_changes ORDER BY id",
      )
    ).rows;
  const versionOf = async (tag: string) => (await versions.read([tag]))[0]![1];

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: url, max: 8 });
    db = drizzle(pool);
    await pool.query(CACHE_SCHEMA_SQL);
    await pool.query("CREATE TABLE IF NOT EXISTS public.cache_probe (id TEXT PRIMARY KEY)");
    versions = new PostgresVersionStore(pool, 2000);
  });

  afterAll(async () => {
    await pool.end();
  });

  beforeEach(async () => {
    await pool.query("TRUNCATE cache.tag_versions, cache.tag_changes, public.cache_probe");
    cache = setCacheInstance(
      new Cache(
        { values: new MemoryValueStore(), versions, epoch: "test" },
        { mode: "on", namespace: randomUUID() },
      ),
    );
  });

  test("SC-ou40 replaying a receipt after revocation does not bump access versions", async () => {
    const manager = TransactionManager.forService("test", db);
    const key = randomUUID();
    const grant = () =>
      manager.run(async () => {
        const rows = await manager
          .getConnection()
          .execute(
            sql`INSERT INTO public.cache_probe VALUES (${key}) ON CONFLICT DO NOTHING RETURNING id`,
          );
        if (rows.rows.length) {
          InvalidationScope.touch("test:access");
        }
      });
    await grant();
    await manager.run(async () => InvalidationScope.touch("test:access"));
    const after = await versionOf("test:access");
    await grant();
    expect(await versionOf("test:access")).toBe(after);
    expect(await journal()).toHaveLength(2);
  });

  test("run: the bump and the journal row are committed and rolled back together with the edit", async () => {
    const manager = TransactionManager.forService("test", db);
    await manager.run(async () => {
      await manager.getConnection().execute(sql`INSERT INTO public.cache_probe VALUES ('ok')`);
      InvalidationScope.touch("test:b", "test:a");
    });
    await expect(
      manager.run(async () => {
        await manager.getConnection().execute(sql`INSERT INTO public.cache_probe VALUES ('no')`);
        InvalidationScope.touch("test:rolled-back");
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");

    const rows = await journal();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.tags).toEqual(["test:a", "test:b"]);
    expect(await versionOf("test:rolled-back")).toBe("0");
    expect(BigInt(await versionOf("test:b"))).toBeGreaterThan(0n);
  });

  test("owner transaction: the row is invisible before commit and disappears on rollback", async () => {
    const manager = TransactionManager.forService("test", db);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const tx = drizzle(client);
      const { rows } = await TagChanges.capture(() =>
        manager.runWithExistingTransaction(tx, async () => InvalidationScope.touch("test:step")),
      );
      expect(rows).toHaveLength(1);
      expect(await journal()).toEqual([]);
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }
    expect(await journal()).toEqual([]);
    expect(await versionOf("test:step")).toBe("0");
  });

  test("versions of one tag follow the commit order of competing transactions", async () => {
    const order: string[] = [];
    const versionsByTx = new Map<string, string>();
    const bumpIn = async (name: string, holdMs: number, startDelayMs: number) => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await sleep(startDelayMs);
        const tx = drizzle(client);
        const manager = TransactionManager.forService("test", db);
        const { rows } = await TagChanges.capture(() =>
          manager.runWithExistingTransaction(tx, async () => InvalidationScope.touch("test:hot")),
        );
        versionsByTx.set(name, rows[0]!.versions[0]!);
        await sleep(holdMs);
        await client.query("COMMIT");
        order.push(name);
      } finally {
        client.release();
      }
    };
    // The second transaction starts earlier but bumps later: it waits for the row lock.
    await Promise.all([bumpIn("first", 200, 50), bumpIn("second", 0, 100)]);
    expect(order).toEqual(["first", "second"]);
    expect(BigInt(versionsByTx.get("second")!)).toBeGreaterThan(BigInt(versionsByTx.get("first")!));
    expect(await versionOf("test:hot")).toBe(versionsByTx.get("second"));
  });

  test("created_at is the bump time, not the transaction start", async () => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const started = (await client.query<{ now: Date }>("SELECT now() AS now")).rows[0]!.now;
      await sleep(300);
      const tx = drizzle(client);
      const manager = TransactionManager.forService("test", db);
      await TagChanges.capture(() =>
        manager.runWithExistingTransaction(tx, async () => InvalidationScope.touch("test:late")),
      );
      await client.query("COMMIT");
      const created = (
        await pool.query<{ created_at: Date }>("SELECT created_at FROM cache.tag_changes")
      ).rows[0]!.created_at;
      expect(created.getTime() - started.getTime()).toBeGreaterThanOrEqual(250);
    } finally {
      client.release();
    }
  });

  describe("journal channel", () => {
    let listenerPool: pg.Pool;
    let channel: PostgresVersionChannel;
    const options = resolveCacheOptions({
      versions: { tick_ms: 200, read_timeout_ms: 1000, window_max_rows: 5 },
    }).versions;

    beforeEach(async () => {
      listenerPool = new pg.Pool({
        connectionString: url,
        max: 1,
        application_name: "cache-test-listener",
      });
      channel = new PostgresVersionChannel(listenerPool, cache, options);
      channel.start();
      await until(() => channel.state() === "alive");
    });

    afterEach(async () => {
      await channel.close();
      await listenerPool.end();
    });

    /** An edit by another process: bump and journal without this process's `applyOwn`. */
    const writeElsewhere = async (tag: string, client?: pg.PoolClient) => {
      const own = !client;
      const connection = client ?? (await pool.connect());
      try {
        if (own) {
          await connection.query("BEGIN");
        }
        await drizzleTagChangeWriter(drizzle(connection), { tags: [tag] });
        if (own) {
          await connection.query("COMMIT");
        }
      } finally {
        if (own) {
          connection.release();
        }
      }
    };
    /** Journal rows applied by the channel to the lease: one row per `applyJournal` call. */
    const observeJournal = () => {
      const seen: string[] = [];
      const applyJournal = cache.applyJournal.bind(cache);
      const spy = jest
        .spyOn(cache, "applyJournal")
        .mockImplementation((versions: readonly (readonly [string, string])[]) => {
          seen.push(versions.map(([tag]) => tag).join(","));
          applyJournal(versions);
        });
      return { seen, restore: () => spy.mockRestore() };
    };
    const writeAndSignal = async (tag: string) => {
      await writeElsewhere(tag);
      await versions.notify();
    };

    test("NOTIFY wakes the process, and the journal row raises the version in the lease", async () => {
      await cache.readVersions(["test:a"]);
      expect(cache.lease.get("test:a")).toBe("0");
      await writeAndSignal("test:a");
      await until(() => cache.lease.get("test:a") !== "0", 2000);
    });

    test("the tick picks up an edit without a signal", async () => {
      await cache.readVersions(["test:a"]);
      await writeElsewhere("test:a");
      await until(() => cache.lease.get("test:a") !== "0", 2000);
    });

    test("the row of a transaction committed after a transaction with a larger number is not lost", async () => {
      await cache.readVersions(["test:early", "test:late"]);
      const early = await pool.connect();
      try {
        await early.query("BEGIN");
        await early.query("SELECT pg_current_xact_id()");
        // The transaction with the smaller xid commits last: its xid is in the in-progress list.
        await writeAndSignal("test:late");
        await until(() => cache.lease.get("test:late") !== "0", 2000);
        await writeElsewhere("test:early", early);
        await early.query("COMMIT");
      } finally {
        early.release();
      }
      await versions.notify();
      await until(() => cache.lease.get("test:early") !== "0", 2000);
    });

    test("a row with a smaller id committed later is read exactly once", async () => {
      const { seen, restore } = observeJournal();
      try {
        await cache.readVersions(["test:low", "test:high"]);
        const low = await pool.connect();
        try {
          await low.query("BEGIN");
          // This transaction's row gets a smaller id but commits after the row with the larger one.
          await writeElsewhere("test:low", low);
          await writeAndSignal("test:high");
          await until(() => cache.lease.get("test:high") !== "0", 2000);
          expect(cache.lease.get("test:low")).toBe("0");
          await low.query("COMMIT");
        } finally {
          low.release();
        }
        await versions.notify();
        await until(() => cache.lease.get("test:low") !== "0", 2000);
        // Several ticks: rows already read do not arrive again.
        await sleep(options.tick_ms * 3);
        const rows = (await journal()).map((row) => row.tags.join(",")).sort();
        expect([...seen].sort()).toEqual(rows);
      } finally {
        restore();
      }
    });

    test("after a connection drop the listener reconnects and reads the rest of the journal", async () => {
      await cache.readVersions(["test:gap"]);
      await pool.query(
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = 'cache-test-listener'",
      );
      await writeElsewhere("test:gap");
      await until(() => channel.state() === "alive" && cache.lease.get("test:gap") !== "0", 5000);
      expect(BigInt(cache.lease.get("test:gap") ?? "0")).toBeGreaterThan(0n);
    });

    test("a window larger than the limit is read through at once; a long transaction does not repeat rows", async () => {
      const { seen, restore } = observeJournal();
      const blocker = await pool.connect();
      try {
        await blocker.query("BEGIN");
        await blocker.query("SELECT pg_current_xact_id()");
        const tags = Array.from({ length: 12 }, (_, i) => `test:w${i}`);
        await cache.readVersions(tags);
        const manager = TransactionManager.forService("test", db);
        for (const tag of tags) {
          await manager.run(async () => InvalidationScope.touch(tag));
        }
        // Window limit 5: 12 rows are read in consecutive parts, none is lost.
        await versions.notify();
        await until(() => tags.every((tag) => cache.lease.get(tag) !== "0"), 2000);
        // The horizon is held by the open transaction, but rows already read are not re-read.
        await sleep(options.tick_ms * 3);
        expect(new Set(seen).size).toBe(seen.length);
        expect(seen).toHaveLength(tags.length);
        await blocker.query("COMMIT");
      } finally {
        blocker.release();
        restore();
      }
      await until(() => channel.state() === "alive", 2000);
    });

    test("an epoch change clears the lease", async () => {
      await cache.readVersions(["test:a"]);
      await pool.query("UPDATE cache.epoch SET value = gen_random_uuid()");
      await versions.notify();
      await until(() => cache.lease.size === 0, 2000);
      expect(cache.epoch).not.toBe("test");
      const { rows } = await pool.query<{ value: string }>(
        "SELECT value::text AS value FROM cache.epoch",
      );
      expect(cache.epoch).toBe(rows[0]!.value);
    });
  });
});
