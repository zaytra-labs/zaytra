import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import {
  Cache,
  CacheSession,
  DependencyScope,
  MemoryCacheStore,
  MemoryValueStore,
  MemoryVersionStore,
  ReadWave,
  defineCachedQuery,
  setCacheInstance,
} from "@zaytra/cache";
import { createCachedLoader } from "./createCachedLoader.js";

const query = defineCachedQuery<string>({
  service: "test",
  name: "loader.item",
  version: 1,
  scope: "global",
  vary: [],
  tags: (_s, id) => [`test:item:${id}`],
  ttlSeconds: 600,
});

const install = () =>
  setCacheInstance(
    new Cache(new MemoryCacheStore(), {
      mode: "on",
      namespace: randomUUID(),
      versions: { dead_lease_ms: 0 },
    }),
  );

afterEach(() => setCacheInstance(new Cache(new MemoryCacheStore(), { mode: "off" })));

describe("createCachedLoader", () => {
  it("gives the dependencies collected in runFor only to the keys of that part", async () => {
    const cache = install();
    const later = Date.now() + 60_000;
    const scopeA = DependencyScope.collecting();
    const scopeB = DependencyScope.collecting();
    await CacheSession.run(async () => {
      const loader = createCachedLoader<string, string>(query, async (keys, runFor) =>
        Promise.all(
          keys.map((key, index) =>
            runFor([index], async () => {
              // The time boundary of key `a` must not narrow the entry of key `b`.
              if (key === "a") {
                DependencyScope.current()?.expireAt(later);
              }
              return key.toUpperCase();
            }),
          ),
        ),
      );
      await Promise.all([
        DependencyScope.run(scopeA, () => loader.load("a")),
        DependencyScope.run(scopeB, () => loader.load("b")),
      ]);
    });
    // Each scope got the entry of its own key, not both of them (the scope of the first caller).
    expect(scopeA.u).toBe(later);
    expect(scopeB.u).toBeGreaterThan(later);
    expect([...scopeA.versions.keys()]).toEqual(["test:item:a"]);
    expect([...scopeB.versions.keys()]).toEqual(["test:item:b"]);
    expect(scopeA.complete && scopeB.complete).toBe(true);
    cache.close();
  });

  it("rejects only the key whose value is an Error and keeps the others cached", async () => {
    const cache = install();
    let loads = 0;
    const loadMany = async (keys: readonly string[]) => {
      loads += keys.length;
      return keys.map((key) => (key === "bad" ? new Error("not ready") : key));
    };
    await CacheSession.run(async () => {
      const loader = createCachedLoader<string, string>(query, loadMany);
      const results = await loader.loadMany(["ok", "bad"]);
      expect(results[0]).toBe("ok");
      expect(results[1]).toBeInstanceOf(Error);
    });
    await CacheSession.run(async () => {
      const loader = createCachedLoader<string, string>(query, loadMany);
      await expect(loader.load("ok")).resolves.toBe("ok");
    });
    // `ok` was stored after the first load, `bad` was not stored.
    expect(loads).toBe(2);
    cache.close();
  });
});

describe("createCachedLoader with a read wave", () => {
  const slow = defineCachedQuery<string>({
    service: "test",
    name: "loader.slow",
    version: 1,
    scope: "global",
    vary: [],
    tags: (_s, id) => [`test:slow:${id}`],
    ttlSeconds: 600,
  });

  /** The lookup of the slow query answers later than the others, as a later Upstash response. */
  class SlowValues extends MemoryValueStore {
    override async read(key: string) {
      if (key.includes(":loader.slow:")) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      return super.read(key);
    }
  }

  const installSlow = () =>
    setCacheInstance(
      new Cache(
        { values: new SlowValues(), versions: new MemoryVersionStore(), epoch: "memory" },
        { mode: "on", namespace: randomUUID(), versions: { dead_lease_ms: 0 } },
      ),
    );

  /** Counts the ticks in which loads ran: loads of one tick share one count. */
  function tickCounter() {
    let ticks = 0;
    let open = false;
    return {
      mark() {
        if (!open) {
          open = true;
          ticks++;
          setImmediate(() => (open = false));
        }
      },
      get ticks() {
        return ticks;
      },
    };
  }

  it("loads the misses of every loader of the wave in one tick", async () => {
    const cache = installSlow();
    const counter = tickCounter();
    const load = async (keys: readonly string[]) => {
      counter.mark();
      return keys.map((key) => key.toUpperCase());
    };
    await CacheSession.run(async () => {
      const wave = new ReadWave();
      const fast = createCachedLoader<string, string>(query, load, { wave });
      const later = createCachedLoader<string, string>(slow, load, { wave });
      expect(await Promise.all([fast.load("a"), later.load("b")])).toEqual(["A", "B"]);
    });
    expect(counter.ticks).toBe(1);
    cache.close();
  });

  it("loads each loader on its own without a wave", async () => {
    const cache = installSlow();
    const counter = tickCounter();
    const load = async (keys: readonly string[]) => {
      counter.mark();
      return keys.map((key) => key.toUpperCase());
    };
    await CacheSession.run(async () => {
      const fast = createCachedLoader<string, string>(query, load);
      const later = createCachedLoader<string, string>(slow, load);
      await Promise.all([fast.load("a"), later.load("b")]);
    });
    expect(counter.ticks).toBe(2);
    cache.close();
  });

  it("keeps the dependencies of every loader to its own keys", async () => {
    const cache = install();
    const scopeA = DependencyScope.collecting();
    const scopeB = DependencyScope.collecting();
    await CacheSession.run(async () => {
      const wave = new ReadWave();
      const first = createCachedLoader<string, string>(query, async (keys) => [...keys], { wave });
      const second = createCachedLoader<string, string>(slow, async (keys) => [...keys], { wave });
      await Promise.all([
        DependencyScope.run(scopeA, () => first.load("a")),
        DependencyScope.run(scopeB, () => second.load("b")),
      ]);
    });
    expect([...scopeA.versions.keys()]).toEqual(["test:item:a"]);
    expect([...scopeB.versions.keys()]).toEqual(["test:slow:b"]);
    cache.close();
  });

  it("does not wait for a read that joined the load of the same key", async () => {
    const cache = install();
    await CacheSession.run(async () => {
      const wave = new ReadWave();
      const load = async (keys: readonly string[]) => keys.map((key) => key.toUpperCase());
      // Without memo both loaders read one key: the second waits for the first one's load.
      const one = createCachedLoader<string, string>(query, load, { wave });
      const two = createCachedLoader<string, string>(query, load, { wave });
      const other = createCachedLoader<string, string>(slow, load, { wave });
      const all = Promise.all([one.load("a"), two.load("a"), other.load("b")]);
      const timeout = new Promise((_, reject) =>
        setTimeout(() => reject(new Error("wave is stuck")), 1000),
      );
      expect(await Promise.race([all, timeout])).toEqual(["A", "A", "B"]);
    });
    cache.close();
  });

  it("rejects only the loader whose load failed", async () => {
    const cache = install();
    await CacheSession.run(async () => {
      const wave = new ReadWave();
      const failing = createCachedLoader<string, string>(
        query,
        () => {
          throw new Error("load failed");
        },
        { wave },
      );
      const working = createCachedLoader<string, string>(slow, async (keys) => [...keys], {
        wave,
      });
      const [failed, loaded] = await Promise.allSettled([failing.load("a"), working.load("b")]);
      expect(failed.status).toBe("rejected");
      expect(loaded).toEqual({ status: "fulfilled", value: "b" });
    });
    cache.close();
  });
});
