import assert from "node:assert/strict";
import { it } from "node:test";
import { setImmediate as tick } from "node:timers/promises";
import type { Pool } from "pg";
import {
  Cache,
  Cacheable,
  type CacheableOptions,
  defineCachedQuery,
  MemoryCacheStore,
  ReadWave,
  DependencyScope,
  captureCacheEnvelope,
  consumeCacheEnvelope,
} from "../src/index.js";
import { PostgresVersionStore } from "../src/postgres/PostgresVersionStore.js";
import { VersionLease } from "../src/lease/VersionLease.js";

const tag = "catalog:item:1";
const def = defineCachedQuery<string>({
  name: "lookup",
  service: "catalog",
  version: 1,
  vary: [],
  scope: "global",
  tags: () => [tag],
  versionLease: false,
});
const make = () => new Cache(new MemoryCacheStore(), { mode: "on" });

it("does not join a SELECT started before a write", async () => {
  const versions = new PostgresVersionStore({} as Pool, 1000);
  let current = "1";
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let delay = false;
  versions.readSnapshot = async () => {
    const value = current;
    if (delay) {
      await gate;
    }
    return [[tag, value]];
  };
  const cache = new Cache({ versions, values: new MemoryCacheStore().values }, { mode: "on" });
  const read = () => cache.get(def, "a", async () => current);
  assert.equal(await read(), "1");
  delay = true;
  const previous = versions.read([tag]);
  await tick();
  current = "2";
  delay = false;
  await cache.sessions.run(async () => {
    cache.sessions.current()!.afterWrite();
    setImmediate(release);
    assert.equal(await read(), "2");
  });
  assert.deepEqual(await previous, [[tag, "1"]]);
});

it("isolates loader references, shared fills, memo hits and process hits", async () => {
  const cache = make();
  let calls = 0;
  const source = { nested: [1], date: new Date(0) };
  const read = () =>
    cache.get(def, "a", async () => {
      calls++;
      await tick();
      return source;
    });
  await cache.sessions.run(async () => {
    const [a, b] = await Promise.all([read(), read()]);
    a.nested.push(2);
    a.date.setTime(1);
    source.nested.push(3);
    assert.deepEqual(b.nested, [1]);
    assert.equal(b.date.getTime(), 0);
    (await read()).nested.push(4);
  });
  assert.deepEqual((await read()).nested, [1]);
  assert.equal(calls, 1);
});

it("supports default options and honors no-store on decorated methods", async () => {
  const cache = make();
  let calls = 0;
  const method = Cacheable(
    def,
    (id: string) => id,
    () => cache,
  )({}, "find", {
    value: async (id: string, _options: CacheableOptions = {}) => id + ++calls,
  }).value!;
  assert.equal(await method("a"), "a1");
  assert.equal(await method("a"), "a1");
  assert.equal(await method("a", { cache: "no-store" }), "a2");
  assert.equal(await method("a"), "a1");
});

it("isolates sessions, metric sinks, context keys and bypass policy", async () => {
  type Context = { tenant: string; region: string };
  const names: string[] = [];
  const a = new Cache<Context>(new MemoryCacheStore(), {
    mode: "on",
    metric: (name) => names.push(name),
  });
  const b = make();
  const query = defineCachedQuery<string, Context>({
    ...def,
    scope: "tenant",
    vary: ["region"],
    tags: () => [tag],
  });
  let n = 0;
  const read = () => a.get(query, "a", async () => ++n);
  await assert.rejects(read(), /SCOPE_REQUIRED/);
  await a.sessions.run(
    async () => {
      assert.equal(await read(), 1);
      const count = names.length;
      assert.equal(await b.get(def, "a", async () => 42), 42);
      assert.equal(names.length, count);
      assert.equal(await a.noStore(read), 2);
      assert.equal(await read(), 1);
    },
    { tenant: "A", region: "west" },
  );
  assert.equal(await a.sessions.run(read, { tenant: "B", region: "west" }), 3);
  assert.equal(await a.sessions.run(read, { tenant: "B", region: "east" }), 4);
});

it("raises an in-flight version and rejects stale lease generations", () => {
  const lease = new VersionLease({
    aliveMaxAgeMs: 1000,
    deadLeaseMs: 1000,
    maxTags: 5,
    driftGraceMs: 5,
  });
  const first = lease.begin([tag]);
  lease.applyJournal([[tag, "9"]]);
  assert.deepEqual(lease.end(first, [[tag, "2"]]), [[tag, "9"]]);
  const next = lease.begin([tag]);
  lease.clear();
  lease.end(next, [[tag, "10"]]);
  lease.applyOwn([[tag, "11"]], next.generation);
  assert.equal(lease.get(tag), undefined);
});

it("keeps conflicting or oversized dependency sets incomplete", () => {
  const scope = DependencyScope.collecting(1);
  scope.merge({ d: [[tag, "1"]], u: 10, complete: true });
  scope.merge({ d: [[tag, "2"]], u: 5, complete: true });
  assert.equal(scope.envelope().r, "conflict");
  assert.equal(scope.u, 5);
  scope.markIncomplete("transaction");
  assert.equal(scope.reason, "transaction");
  const capped = DependencyScope.collecting(1);
  capped.merge({
    d: [
      [tag, "1"],
      ["catalog:b", "2"],
    ],
    u: 10,
    complete: true,
  });
  assert.equal(capped.envelope().r, "too-many-deps");
});

it("rejects foreign invalidations and deduplicates transaction tags", async () => {
  const cache = make();
  const result = await cache.invalidations.collect(
    async () => {
      cache.touch(tag, tag);
      assert.throws(() => cache.touch("other:item"), /FOREIGN_TAG/);
    },
    { service: "catalog" },
  );
  assert.deepEqual(result.tags, [tag]);
  assert.throws(() => cache.touch(tag), /OUTSIDE_TRANSACTION/);
});

it(
  "releases a wave after a failed reader and settles errors per key",
  { timeout: 2000 },
  async () => {
    const wave = new ReadWave(),
      cache = make();
    await assert.rejects(
      wave.track(async () => {
        throw new Error("failed");
      }),
    );
    const calls: string[][] = [];
    const load = async (keys: readonly string[]) => {
      calls.push([...keys]);
      return keys.map((k) => (k === "x" ? new Error("missing") : k));
    };
    const [values, other] = await Promise.all([
      cache.getManySettled(def, ["a", "x", "a"], load, undefined, wave),
      cache.getMany(def, ["b"], load, { wave }),
    ]);
    assert.deepEqual(other, ["b"]);
    assert.equal(values[0], "a");
    assert.ok(values[1] instanceof Error);
    assert.equal(values[2], "a");
    assert.equal(calls.length, 2);
  },
);

it("publishes a committed write and clears the request memo and loaders", async () => {
  const stores = new MemoryCacheStore();
  const cache = new Cache(stores, { mode: "on" });
  let n = 0,
    cleared = false;
  const read = () => cache.get({ ...def, versionLease: true }, "a", async () => ++n);
  await cache.sessions.run(async () => {
    cache.sessions.current()!.loaders.add({
      clearAll() {
        cleared = true;
      },
    });
    assert.equal(await read(), 1);
    const generation = cache.lease.generation;
    cache.afterCommit(stores.bump([tag]), generation);
    assert.ok(cleared);
    assert.equal(await read(), 2);
  });
  assert.equal(await read(), 2);
  cache.close();
});

it("never publishes an earlier epoch's fill under the replacement epoch", async () => {
  const stores = new MemoryCacheStore(),
    cache = new Cache(stores, { mode: "on" });
  let calls = 0;
  const read = () =>
    cache.get(def, "a", async () => {
      if (++calls === 1) {
        cache.setEpoch("replacement");
      }
      return calls;
    });
  assert.equal(await read(), 2);
  assert.equal(stores.entries.size, 0);
  assert.equal(await read(), 3);
});

it("isolates nested strict reads, envelopes and invalidations across cache instances", async () => {
  const a = new Cache(new MemoryCacheStore(), { mode: "on", strict: true });
  const b = new Cache(new MemoryCacheStore(), { mode: "on", strict: true });
  const other = { ...def, tags: () => ["catalog:other"] };
  const direct = await captureCacheEnvelope(a, () =>
    a.get(def, "direct", () => b.get(other, "nested", async () => 6)),
  );
  assert.equal(direct.cache.complete, true);
  assert.deepEqual(direct.cache.d, [[tag, "0"]]);
  const outer = await captureCacheEnvelope(a, () =>
    a.get(def, "a", async () => {
      const inner = await captureCacheEnvelope(b, () => b.get(other, "b", async () => 7));
      assert.deepEqual(inner.cache.d, [["catalog:other", "0"]]);
      return inner.result;
    }),
  );
  assert.deepEqual(outer.cache.d, [[tag, "0"]]);
  const forwarded = await captureCacheEnvelope(a, async () =>
    consumeCacheEnvelope<number>(a, outer),
  );
  assert.deepEqual(forwarded, outer);
  const changes = await a.invalidations.collect(async () => {
    assert.throws(() => b.touch("catalog:other"), /OUTSIDE_TRANSACTION/);
    const inner = await b.invalidations.collect(async () => {
      a.touch(tag);
      b.touch("catalog:other");
    });
    assert.deepEqual(inner.tags, ["catalog:other"]);
  });
  assert.deepEqual(changes.tags, [tag]);
});

it("preserves each submitting session when two caches share a read wave", async () => {
  const wave = new ReadWave();
  const read = (cache: Cache, id: string) =>
    cache.sessions.run(
      () =>
        cache.getMany(
          def,
          [id],
          async () => {
            return [cache.sessions.current()?.context.id];
          },
          { wave },
        ),
      { id },
    );
  assert.deepEqual(await Promise.all([read(make(), "first"), read(make(), "second")]), [
    ["first"],
    ["second"],
  ]);
});

it("applies size and value restrictions to local-only reads without accessing L2", async () => {
  const stores = new MemoryCacheStore();
  let requests = 0;
  stores.values.before = async () => {
    requests++;
  };
  const cache = new Cache(stores, { max_entry_bytes: 64 });
  const local = { ...def, localOnly: true, tags: () => [] };
  for (const [key, value] of Object.entries({
    small: "ok",
    large: "x".repeat(100),
    unsupported: new Map(),
  })) {
    let loads = 0;
    const read = () =>
      cache.get(local, key, async () => {
        loads++;
        return value;
      });
    assert.deepEqual(await read(), value);
    assert.deepEqual(await read(), value);
    assert.equal(loads, key === "small" ? 1 : 2);
  }
  assert.equal(requests, 0);
});
