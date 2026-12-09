import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { Cache, InvalidationScope, MemoryCacheStore, setCacheInstance } from "@zaytra/cache";
import { TagChanges, type TagChangeWriter } from "@zaytra/workflow-runtime";
import { TransactionManager, type TransactionalDatabase } from "../../TransactionManager.js";

/** A Drizzle transaction to the extent the manager needs: `execute` and `select`. */
function fakeTransaction(options: { wrote?: boolean } = {}) {
  const statements: string[] = [];
  const tx = {
    select: () => undefined,
    execute: jest.fn(async (query: { queryChunks?: unknown[] } | string) => {
      const text = JSON.stringify(query);
      statements.push(text);
      if (text.includes("INSERT INTO cache.tag_versions")) {
        return { rows: [{ id: 1, tags: ["test:a"], versions: ["7"] }] };
      }
      return { rows: [{ wrote: options.wrote ?? false }] };
    }),
  };
  return { tx, statements };
}

type FakeDatabase = TransactionalDatabase<object>;

function fakeDatabase(tx: object, commit?: () => void): FakeDatabase {
  return {
    transaction: async (fn) => {
      const value = await fn(tx);
      commit?.();
      return value;
    },
  };
}

/** Journal writer on top of in-memory versions: the bump happens on the call, as in a transaction. */
function memoryWriter(store: MemoryCacheStore) {
  const calls: { tags: readonly string[] }[] = [];
  const writer: TagChangeWriter = async (_tx, input) => {
    calls.push(input);
    const versions = store.bump(input.tags);
    return {
      id: String(calls.length),
      tags: versions.map(([t]) => t),
      versions: versions.map(([, v]) => v),
    };
  };
  return { writer, calls };
}

const install = (mode: "on" | "off" = "on") => {
  const store = new MemoryCacheStore();
  const cache = setCacheInstance(new Cache(store, { mode, namespace: randomUUID() }));
  return { store, cache };
};

const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

afterEach(() => {
  setCacheInstance(new Cache(new MemoryCacheStore(), { mode: "off" }));
});

describe("TransactionManager: bump and journal", () => {
  it("one bump per transaction; after commit, applyOwn and one signal", async () => {
    const { store, cache } = install();
    await cache.readVersions(["test:a"]);
    const { writer, calls } = memoryWriter(store);
    const { tx } = fakeTransaction();
    const manager = TransactionManager.forService<FakeDatabase, object>("test", fakeDatabase(tx), {
      tagChanges: writer,
    });

    await manager.run(async () => {
      InvalidationScope.touch("test:b", "test:a");
      await manager.run(async () => InvalidationScope.touch("test:b"));
    });

    expect(calls).toEqual([{ tags: ["test:a", "test:b"] }]);
    // The tag was already in the lease: the own edit is visible immediately. A tag outside the lease is not put into it.
    expect(cache.lease.get("test:a")).toBe("1");
    expect(cache.lease.get("test:b")).toBeUndefined();
    expect(store.versions.notifications).toBe(0);
    await tick();
    expect(store.versions.notifications).toBe(1);
  });

  it("signals of transactions within one coalescing window yield a single notification", async () => {
    const { store } = install();
    const { writer } = memoryWriter(store);
    const { tx } = fakeTransaction();
    const manager = TransactionManager.forService<FakeDatabase, object>("test", fakeDatabase(tx), {
      tagChanges: writer,
    });
    for (let i = 0; i < 5; i++) {
      await manager.run(async () => InvalidationScope.touch(`test:${i}`));
    }
    await tick();
    expect(store.versions.notifications).toBe(1);
  });

  it("a rollback does not apply versions and does not send a signal", async () => {
    const { store, cache } = install();
    await cache.readVersions(["test:a"]);
    const { tx } = fakeTransaction();
    const manager = TransactionManager.forService<FakeDatabase, object>("test", {
      transaction: async (fn) => {
        await fn(tx);
        throw new Error("rollback");
      },
    });
    await expect(manager.run(async () => InvalidationScope.touch("test:a"))).rejects.toThrow(
      "rollback",
    );
    await tick();
    expect(cache.lease.get("test:a")).toBe("0");
    expect(store.versions.notifications).toBe(0);
  });

  it("the bump is a single Drizzle statement without NOTIFY", async () => {
    install();
    const { tx, statements } = fakeTransaction();
    const manager = TransactionManager.forService<FakeDatabase, object>("test", fakeDatabase(tx));
    await manager.run(async () => InvalidationScope.touch("test:a"));
    const bump = statements.filter((text) => text.includes("cache.tag_versions"));
    expect(bump).toHaveLength(1);
    expect(bump[0]).toContain("INSERT INTO cache.tag_changes");
    expect(statements.some((text) => /notify/i.test(text))).toBe(false);
  });

  it("rejects a tag of another service", async () => {
    install();
    const { tx } = fakeTransaction();
    const manager = TransactionManager.forService<FakeDatabase, object>("test", fakeDatabase(tx));
    await expect(manager.run(async () => InvalidationScope.touch("iam:user:1"))).rejects.toThrow(
      "CACHE_FOREIGN_TAG",
    );
  });

  it("DBOS path: the row and the generation go to the owner, applying happens after commit", async () => {
    const { store, cache } = install();
    await cache.readVersions(["test:a"]);
    const { writer } = memoryWriter(store);
    const { tx } = fakeTransaction();
    const manager = TransactionManager.forService<FakeDatabase, object>("test", fakeDatabase(tx), {
      tagChanges: writer,
    });

    const { value, rows } = await TagChanges.capture(() =>
      manager.runWithExistingTransaction(tx, async () => {
        InvalidationScope.touch("test:a");
        return "done";
      }),
    );

    expect(value).toBe("done");
    expect(rows).toEqual([
      { id: "1", tags: ["test:a"], versions: ["1"], generation: cache.lease.generation },
    ]);
    expect(cache.lease.get("test:a")).toBe("0");
    TagChanges.committed(rows);
    expect(cache.lease.get("test:a")).toBe("1");
  });

  it("edit versions from a past lease generation are discarded", async () => {
    const { store, cache } = install();
    await cache.readVersions(["test:a"]);
    const { writer } = memoryWriter(store);
    const { tx } = fakeTransaction();
    const manager = TransactionManager.forService<FakeDatabase, object>("test", fakeDatabase(tx), {
      tagChanges: writer,
    });
    const { rows } = await TagChanges.capture(() =>
      manager.runWithExistingTransaction(tx, async () => InvalidationScope.touch("test:a")),
    );
    // The lease is cleared between the bump and the commit; the tag is read again before the edit is visible.
    cache.resetLease();
    store.versions.tags.set("test:a", "0");
    await cache.readVersions(["test:a"]);
    TagChanges.committed(rows);
    expect(cache.lease.get("test:a")).toBe("0");
  });

  it("checks whether a transaction without tags wrote, only when the cache is on", async () => {
    install("off");
    const off = fakeTransaction({ wrote: true });
    await TransactionManager.forService<FakeDatabase, object>("test", fakeDatabase(off.tx)).run(
      async () => undefined,
    );
    expect(off.statements).toHaveLength(0);

    install("on");
    const on = fakeTransaction({ wrote: true });
    await TransactionManager.forService<FakeDatabase, object>("test", fakeDatabase(on.tx)).run(
      async () => undefined,
    );
    expect(on.statements.some((text) => text.includes("txid_current_if_assigned"))).toBe(true);
  });
});
