import { randomUUID } from "node:crypto";
import {
  Cache,
  CacheNotifier,
  CacheSession,
  MemoryCacheStore,
  PostgresVersionStore,
  VersionLease,
  defineCacheTags,
  defineCachedQuery,
  setCacheMetricSink,
  type CacheOptionsInput,
  type VersionChannelState,
} from "@zaytra/cache";

const testTags = defineCacheTags("test", ["item"]);
const tag = testTags.item("a");
const definition = {
  service: "test",
  name: "leased",
  version: 1,
  scope: "global",
  vary: [],
  tags: () => [tag],
  ttlSeconds: 60,
  cacheNull: false,
} as const;
const leased = defineCachedQuery<string>(definition);
const strict = defineCachedQuery<string>({ ...definition, name: "strict", versionLease: false });
const storeFree = defineCachedQuery<string>({
  ...definition,
  name: "storeFree",
  tags: () => [],
  localOnly: true,
});

const options = { aliveMaxAgeMs: 60_000, deadLeaseMs: 5000, maxTags: 10, driftGraceMs: 6000 };
const leaseIn = (state: VersionChannelState, overrides: Partial<typeof options> = {}) => {
  const lease = new VersionLease({ ...options, ...overrides });
  lease.state = () => state;
  return lease;
};
/** A database read completed at the `now` moment. */
const read = (lease: VersionLease, version: string, now: number, t = tag) =>
  lease.end(lease.begin([t]), [[t, version]], now);

const metrics: { name: string; value: number; labels?: Record<string, string> }[] = [];
beforeAll(() => setCacheMetricSink((name, value, labels) => metrics.push({ name, value, labels })));
afterAll(() => setCacheMetricSink(() => {}));
const count = (name: string) =>
  metrics.filter((m) => m.name === name).reduce((sum, m) => sum + m.value, 0);

describe("VersionLease: lease rule", () => {
  it("with a live channel a version is valid for alive_max_age_ms since the database read with ±10 % jitter", () => {
    const lease = leaseIn("alive");
    read(lease, "1", 0);
    expect(lease.get(tag, 53_000)).toBe("1");
    expect(lease.get(tag, 67_000)).toBeUndefined();
  });

  it("with a degraded or dead channel a version is valid for dead_lease_ms", () => {
    for (const state of ["degraded", "dead"] as const) {
      const lease = leaseIn(state);
      read(lease, "1", 0);
      expect(lease.get(tag, 4999)).toBe("1");
      expect(lease.get(tag, 5000)).toBeUndefined();
    }
  });

  it("the journal raises the version to the highest value and does not extend the term", () => {
    const lease = leaseIn("alive");
    read(lease, "5", 0);
    lease.applyJournal([[tag, "3"]]);
    expect(lease.get(tag, 1)).toBe("5");
    lease.applyJournal([[tag, "9"]]);
    expect(lease.get(tag, 1)).toBe("9");
    expect(lease.get(tag, 67_000)).toBeUndefined();
  });

  it("a journal row for a tag outside the lease and outside reads adds no entry", () => {
    const lease = leaseIn("alive");
    lease.applyJournal([[tag, "2"]]);
    expect(lease.size).toBe(0);
  });

  it("in-flight read: SELECT returned v1 after the journal brought v2, the lease holds v2", () => {
    const lease = leaseIn("alive");
    const pending = lease.begin([tag]);
    lease.applyJournal([[tag, "2"]]);
    expect(lease.end(pending, [[tag, "1"]], 0)).toEqual([[tag, "2"]]);
    expect(lease.get(tag, 1)).toBe("2");
  });

  it("a read response from a past generation is not put into the lease, the request gets it as is", () => {
    const lease = leaseIn("alive");
    const pending = lease.begin([tag]);
    lease.clear();
    expect(lease.end(pending, [[tag, "1"]], 0)).toEqual([[tag, "1"]]);
    expect(lease.size).toBe(0);
  });

  it("applyOwn raises only known tags and in-flight reads, and never lowers", () => {
    const lease = leaseIn("alive");
    lease.applyOwn([[tag, "4"]], lease.generation);
    expect(lease.size).toBe(0);

    read(lease, "6", 0);
    lease.applyOwn([[tag, "4"]], lease.generation);
    expect(lease.get(tag, 1)).toBe("6");

    const other = testTags.item("b");
    const pending = lease.begin([other]);
    lease.applyOwn([[other, "8"]], lease.generation);
    expect(lease.end(pending, [[other, "7"]], 0)).toEqual([[other, "8"]]);
  });

  it("applyOwn discards edit versions from a past generation", () => {
    const lease = leaseIn("alive");
    const generation = lease.generation;
    lease.clear();
    read(lease, "1", 0);
    lease.applyOwn([[tag, "9"]], generation);
    expect(lease.get(tag, 1)).toBe("1");
  });

  it("a divergence after expiry without a journal row increments lease_drift", () => {
    const lease = leaseIn("alive");
    read(lease, "1", 0);
    read(lease, "2", 70_000);
    const before = count("cache_versions_lease_drift_total");
    lease.checkDrift(70_000 + 5000);
    expect(count("cache_versions_lease_drift_total")).toBe(before);
    lease.checkDrift(70_000 + 6000);
    expect(count("cache_versions_lease_drift_total")).toBe(before + 1);
  });

  it("a divergence that the journal explained within tick_ms + 1 s is not a defect", () => {
    const lease = leaseIn("alive");
    read(lease, "1", 0);
    read(lease, "2", 70_000);
    lease.applyJournal([[tag, "2"]]);
    const before = count("cache_versions_lease_drift_total");
    lease.checkDrift(80_000);
    expect(count("cache_versions_lease_drift_total")).toBe(before);
  });

  it("keeps no more than version_lease_max_tags tags", () => {
    const lease = leaseIn("alive", { maxTags: 2 });
    for (const id of ["a", "b", "c"]) {
      read(lease, "1", 0, testTags.item(id));
    }
    expect(lease.size).toBe(2);
    expect(lease.get(testTags.item("a"), 1)).toBeUndefined();
  });
});

describe("Cache: versions from the database and the lease", () => {
  let store: MemoryCacheStore;
  let versionReads: number;
  let loads: number;

  const create = (input: CacheOptionsInput = {}) =>
    new Cache(store, { mode: "on", namespace: randomUUID(), ...input });
  const load = async () => ++loads;
  /** An edit by another process: the version changes in the database, this process's lease does not know about it. */
  const bumpElsewhere = () => store.bump([tag]);

  beforeEach(() => {
    store = new MemoryCacheStore();
    versionReads = 0;
    loads = 0;
    const readVersions = store.versions.read.bind(store.versions);
    store.versions.read = async (tags) => {
      versionReads += tags.length;
      return readVersions(tags);
    };
  });

  it("does not read the database again within a tag's lease", async () => {
    const cache = create();
    await cache.get(leased, "a", load);
    const reads = versionReads;
    await expect(cache.get(leased, "a", load)).resolves.toBe(1);
    expect(versionReads).toBe(reads);
  });

  it("sees another process's edit without a journal after the dead channel lease term", async () => {
    const cache = create({ versions: { dead_lease_ms: 50 } });
    await cache.get(leased, "a", load);
    bumpElsewhere();
    await expect(cache.get(leased, "a", load)).resolves.toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 60));
    await expect(cache.get(leased, "a", load)).resolves.toBe(2);
  });

  it("a journal row makes another process's edit visible immediately", async () => {
    const cache = create();
    cache.setChannelState(() => "alive");
    await cache.get(leased, "a", load);
    cache.applyJournal(bumpElsewhere());
    await expect(cache.get(leased, "a", load)).resolves.toBe(2);
  });

  it("the own edit is visible immediately (applyOwn)", async () => {
    const cache = create();
    await cache.get(leased, "a", load);
    cache.applyOwn(store.bump([tag]), cache.lease.generation);
    await expect(cache.get(leased, "a", load)).resolves.toBe(2);
  });

  it("versionLease: false reads the database in every session", async () => {
    const cache = create();
    await cache.get(strict, "a", load);
    bumpElsewhere();
    await expect(cache.get(strict, "a", load)).resolves.toBe(2);
  });

  it("versionLease: false replaces the version that the session took from the lease", async () => {
    const cache = create();
    await cache.get(leased, "a", load);
    bumpElsewhere();
    await CacheSession.run(async () => {
      await expect(cache.get(leased, "a", load)).resolves.toBe(1);
      await expect(cache.get(strict, "a", load)).resolves.toBe(2);
    });
  });

  it("a session after its own write sees another process's edit", async () => {
    const cache = create();
    await cache.get(leased, "a", load);
    await CacheSession.run(async () => {
      await expect(cache.get(leased, "a", load)).resolves.toBe(1);
      bumpElsewhere();
      CacheSession.current()!.afterWrite();
      await expect(cache.get(leased, "a", load)).resolves.toBe(2);
    });
  });

  it("a version read error is a miss without a write", async () => {
    const cache = create();
    store.versions.read = async () => {
      throw new Error("timeout");
    };
    await expect(cache.get(leased, "a", load)).resolves.toBe(1);
    await expect(cache.get(leased, "a", load)).resolves.toBe(2);
    expect(store.entries.size).toBe(0);
  });

  it("the Upstash breaker disables only L2: L1 keeps working", async () => {
    const cache = new Cache(
      {
        values: {
          isAvailable: () => false,
          read: async () => {
            throw new Error("breaker");
          },
          write: async () => {
            throw new Error("breaker");
          },
        },
        versions: store.versions,
        epoch: "e",
      },
      { mode: "on", namespace: randomUUID() },
    );
    await expect(cache.get(leased, "a", load)).resolves.toBe(1);
    await expect(cache.get(leased, "a", load)).resolves.toBe(1);
  });

  it("an epoch change clears L1 and the lease and changes the L2 namespace", async () => {
    const cache = create();
    await cache.get(leased, "a", load);
    const [before] = [...store.entries.keys()];
    expect(before).toContain(":memory:");
    expect(cache.setEpoch("next")).toBe(true);
    expect(cache.lease.size).toBe(0);
    await expect(cache.get(leased, "a", load)).resolves.toBe(2);
    expect([...store.entries.keys()].some((key) => key.includes(":next:"))).toBe(true);
    expect(cache.setEpoch("next")).toBe(false);
  });

  it("without an epoch L2 is not used", async () => {
    const cache = new Cache(
      { values: store.values, versions: store.versions },
      { mode: "on", namespace: randomUUID() },
    );
    await cache.get(leased, "a", load);
    expect(store.entries.size).toBe(0);
  });

  it.each(["off", "on"] as const)(
    "localOnly without tags is a process TTL cache with no store access in mode %s",
    async (mode) => {
      const unavailable = async (): Promise<never> => {
        throw new Error("CACHE_STORE_REQUIRED");
      };
      const cache = new Cache(
        { values: { read: unavailable, write: unavailable }, versions: { read: unavailable } },
        { mode, namespace: randomUUID() },
      );
      await expect(cache.get(storeFree, "a", load)).resolves.toBe(1);
      await expect(cache.get(storeFree, "a", load)).resolves.toBe(1);
    },
  );
});

describe("PostgresVersionStore", () => {
  /** A `pg` pool to the extent the store needs. */
  function fakePool(rows: (tags: string[]) => { tag: string; version: string }[], delay = 0) {
    const queries: unknown[][] = [];
    const pool = {
      connect: async () => {
        await new Promise((resolve) => setTimeout(resolve, delay));
        return {
          query: async (_text: string, values: unknown[]) => {
            queries.push(values);
            return { rows: rows(values[0] as string[]) };
          },
          release: () => undefined,
        };
      },
    };
    return { pool: pool as never, queries };
  }

  it("coalesces reads of one event loop turn into a single SELECT; a missing tag is 0", async () => {
    const { pool, queries } = fakePool((tags) =>
      tags.filter((t) => t !== "test:z").map((t) => ({ tag: t, version: "3" })),
    );
    const versions = new PostgresVersionStore(pool, 150);
    const [a, b] = await Promise.all([
      versions.read(["test:a", "test:b"]),
      versions.read(["test:b", "test:z"]),
    ]);
    expect(queries).toHaveLength(1);
    expect(a).toEqual([
      ["test:a", "3"],
      ["test:b", "3"],
    ]);
    expect(b).toEqual([
      ["test:b", "3"],
      ["test:z", "0"],
    ]);
  });

  it("waiting for a connection longer than the limit rejects the read", async () => {
    const { pool } = fakePool(() => [], 100);
    const versions = new PostgresVersionStore(pool, 20);
    await expect(versions.read(["test:a"])).rejects.toThrow("CACHE_VERSIONS_TIMEOUT");
  });
});

describe("CacheNotifier", () => {
  it("N signals within a coalescing window yield a single pg_notify", async () => {
    let sent = 0;
    const notifier = new CacheNotifier(async () => {
      sent++;
    }, 10);
    for (let i = 0; i < 20; i++) {
      notifier.signal();
    }
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(sent).toBe(1);
    notifier.signal();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(sent).toBe(2);
    notifier.close();
  });
});
