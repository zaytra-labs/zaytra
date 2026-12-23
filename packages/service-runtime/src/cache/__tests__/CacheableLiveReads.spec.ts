import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { jest } from "@jest/globals";
import {
  Cache,
  Cacheable,
  MemoryCacheStore,
  MemoryVersionStore,
  defineCacheTags,
  defineCachedQuery,
  getCache,
  setCacheInstance,
  setCacheWorkflowGuard,
  type CacheableOptions,
} from "@zaytra/cache";
import type { Config } from "@zaytra/service-config";
import { ActionRegistry } from "../../broker/ActionRegistry.js";
import { BrokerDirectory } from "../../broker/BrokerDirectory.js";
import { BrokerHttpClient } from "../../broker/BrokerHttpClient.js";
import { BrokerHttpServer } from "../../broker/BrokerHttpServer.js";
import { BrokerManifestStore } from "../../broker/BrokerManifestStore.js";
import { BrokerRuntimeRouter } from "../../broker/BrokerRuntimeRouter.js";
import { ServiceBroker } from "../../broker/ServiceBroker.js";
import { TransactionManager, type TransactionalDatabase } from "../../TransactionManager.js";

const testTags = defineCacheTags("test", ["item"]);
const itemQuery = defineCachedQuery<string>({
  service: "test",
  name: "item",
  version: 1,
  scope: "global",
  vary: [],
  tags: (_scope, id) => [testTags.item(id)],
  ttlSeconds: 60,
  cacheNull: false,
});

interface Item {
  readonly id: string;
  readonly load: number;
}

class ItemRepository {
  loads = 0;

  constructor(readonly txManager: TransactionManager<TransactionalDatabase<object>, object>) {}

  @Cacheable(itemQuery, (id: string) => id)
  async find(id: string, _options?: CacheableOptions): Promise<Item> {
    this.loads += 1;
    return { id, load: this.loads };
  }
}

// Reference read: in a workflow it goes through the cache.
const referenceQuery = defineCachedQuery<string>({
  ...itemQuery,
  name: "reference",
  workflowRead: "cached",
});

class ReferenceRepository {
  loads = 0;

  constructor(readonly txManager: TransactionManager<TransactionalDatabase<object>, object>) {}

  @Cacheable(referenceQuery, (id: string) => id)
  async find(id: string, _options?: CacheableOptions): Promise<Item> {
    this.loads += 1;
    return { id, load: this.loads };
  }
}

const summaryQuery = defineCachedQuery<string>({
  service: "test",
  name: "summary",
  version: 1,
  scope: "global",
  vary: [],
  tags: () => [],
  ttlSeconds: 60,
  cacheNull: false,
});

class SummaryRepository {
  loads = 0;

  constructor(private readonly items: ItemRepository) {}

  @Cacheable(summaryQuery, (id: string) => id)
  async find(id: string, _options?: CacheableOptions): Promise<{ item: number; load: number }> {
    this.loads += 1;
    const item = await this.items.find(id, { cache: "no-store" });
    return { item: item.load, load: this.loads };
  }
}

// Process-local replacement of the DBOS context: an HTTP request does not inherit it, just like a real workflow.
const workflow = new AsyncLocalStorage<true>();
const inWorkflow = <T>(fn: () => Promise<T>) => workflow.run(true, fn);
const database: TransactionalDatabase<object> = { transaction: async (fn) => fn({}) };
const createTransactions = () =>
  new TransactionManager<TransactionalDatabase<object>, object>(database);

describe("@Cacheable live reads", () => {
  let transactions: TransactionManager<TransactionalDatabase<object>, object>;
  let repository: ItemRepository;
  let references: ReferenceRepository;

  beforeAll(() => {
    setCacheWorkflowGuard(() => workflow.getStore() === true);
  });

  afterAll(() => {
    setCacheWorkflowGuard(() => false);
  });

  beforeEach(() => {
    setCacheInstance(new Cache(new MemoryCacheStore(), { mode: "on", namespace: randomUUID() }));
    transactions = createTransactions();
    repository = new ItemRepository(transactions);
    references = new ReferenceRepository(transactions);
  });

  it("rejects options that do not follow the key arguments", () => {
    // Types reject such a signature at compile time; this checks the guard against bypassing via any.
    const decorate = Cacheable(itemQuery, (id: string) => id) as unknown as (
      target: object,
      property: string,
      descriptor: PropertyDescriptor,
    ) => void;
    const descriptor = {
      value: async (id: string, _extra?: string, _options?: CacheableOptions) => ({ id, load: 0 }),
    };
    expect(() => decorate({}, "find", descriptor)).toThrow("CACHEABLE_SIGNATURE:find");
  });

  it("uses the cache by default and reads the source for cache: no-store", async () => {
    await expect(repository.find("a")).resolves.toEqual({ id: "a", load: 1 });
    await expect(repository.find("a")).resolves.toEqual({ id: "a", load: 1 });
    await expect(repository.find("a", { cache: "no-store" })).resolves.toEqual({
      id: "a",
      load: 2,
    });
    // no-store does not overwrite the cache.
    await expect(repository.find("a")).resolves.toEqual({ id: "a", load: 1 });
  });

  it("CACHE_FORCE_NO_STORE bypasses populated caches, including localOnly", async () => {
    await repository.find("a");
    let loads = 0;
    const local = defineCachedQuery<string>({
      service: "test",
      name: "force-local",
      version: 1,
      scope: "global",
      vary: [],
      tags: () => [],
      localOnly: true,
      ttlSeconds: 60,
    });
    const read = () => getCache().get(local, "a", async () => ++loads);
    expect(await read()).toBe(1);
    expect(await read()).toBe(1);
    const previous = process.env.CACHE_FORCE_NO_STORE;
    try {
      process.env.CACHE_FORCE_NO_STORE = "1";
      expect(await read()).toBe(2);
      expect(await read()).toBe(3);
      expect((await repository.find("a")).load).toBe(2);
      expect((await repository.find("a")).load).toBe(3);
    } finally {
      if (previous === undefined) {
        delete process.env.CACHE_FORCE_NO_STORE;
      } else {
        process.env.CACHE_FORCE_NO_STORE = previous;
      }
    }
    expect(await read()).toBe(1);
    expect((await repository.find("a")).load).toBe(1);
  });

  it("R27: reads inside the repository's own transaction are live and are not cached", async () => {
    await expect(repository.find("a")).resolves.toEqual({ id: "a", load: 1 });

    await expect(transactions.run(() => repository.find("a"))).resolves.toEqual({
      id: "a",
      load: 2,
    });
    await expect(
      transactions.run(async () => {
        await repository.find("a");
        return transactions.run(() => repository.find("a"));
      }),
    ).resolves.toEqual({ id: "a", load: 4 });
    await expect(
      transactions.runWithExistingTransaction({}, () => repository.find("a")),
    ).resolves.toEqual({ id: "a", load: 5 });

    await expect(repository.find("a")).resolves.toEqual({ id: "a", load: 1 });
  });

  it("R27: a transaction of another TransactionManager does not affect the read", async () => {
    const other = createTransactions();
    await expect(repository.find("a")).resolves.toEqual({ id: "a", load: 1 });
    await expect(other.run(() => repository.find("a"))).resolves.toEqual({ id: "a", load: 1 });
    expect(repository.loads).toBe(1);
  });

  it("R30: Cache.noStore() applies to nested and asynchronous reads", async () => {
    await expect(repository.find("a")).resolves.toEqual({ id: "a", load: 1 });

    const nested = await Cache.noStore(async () => {
      const direct = await repository.find("a");
      await new Promise((resolve) => setTimeout(resolve, 1));
      const parallel = await Promise.all([
        repository.find("a"),
        Promise.resolve().then(() => repository.find("a")),
      ]);
      const timer = await new Promise<Item>((resolve, reject) => {
        setImmediate(() => repository.find("a").then(resolve, reject));
      });
      return [direct, ...parallel, timer].map((item) => item.load);
    });

    expect(nested).toEqual([2, 3, 4, 5]);
    await expect(repository.find("a")).resolves.toEqual({ id: "a", load: 1 });
  });

  it("reads inside a workflow are live unless the query declares workflowRead: cached", async () => {
    await expect(repository.find("a")).resolves.toEqual({ id: "a", load: 1 });
    await expect(references.find("a")).resolves.toEqual({ id: "a", load: 1 });

    await expect(inWorkflow(() => repository.find("a"))).resolves.toEqual({ id: "a", load: 2 });
    await expect(inWorkflow(() => references.find("a"))).resolves.toEqual({ id: "a", load: 1 });
    await expect(Cache.workflowReads(() => repository.find("a"))).resolves.toEqual({
      id: "a",
      load: 3,
    });
    await expect(Cache.workflowReads(() => references.find("a"))).resolves.toEqual({
      id: "a",
      load: 1,
    });

    // The other live read reasons also apply to a reference read.
    await expect(inWorkflow(() => references.find("a", { cache: "no-store" }))).resolves.toEqual({
      id: "a",
      load: 2,
    });
    await expect(Cache.noStore(() => inWorkflow(() => references.find("a")))).resolves.toEqual({
      id: "a",
      load: 3,
    });
    await expect(
      Cache.noStore(() => Cache.workflowReads(() => references.find("a"))),
    ).resolves.toEqual({ id: "a", load: 4 });
    await expect(inWorkflow(() => transactions.run(() => references.find("a")))).resolves.toEqual({
      id: "a",
      load: 5,
    });

    await expect(references.find("a")).resolves.toEqual({ id: "a", load: 1 });
  });

  it("a reference read inside a workflow sees an invalidation of its tags", async () => {
    await expect(inWorkflow(() => references.find("a"))).resolves.toEqual({ id: "a", load: 1 });
    await expect(inWorkflow(() => references.find("a"))).resolves.toEqual({ id: "a", load: 1 });

    const cache = getCache();
    cache.applyOwn(
      (cache.versionStore as MemoryVersionStore).bump([testTags.item("a")]),
      cache.lease.generation,
    );
    await expect(inWorkflow(() => references.find("a"))).resolves.toEqual({ id: "a", load: 2 });
  });

  it("R28: no-store inside a parent fill keeps the parent complete and dependent on its tags", async () => {
    const summaries = new SummaryRepository(repository);

    await expect(summaries.find("a")).resolves.toEqual({ item: 1, load: 1 });
    await expect(summaries.find("a")).resolves.toEqual({ item: 1, load: 1 });
    expect(repository.loads).toBe(1);

    const cache = getCache();
    cache.applyOwn(
      (cache.versionStore as MemoryVersionStore).bump([testTags.item("a")]),
      cache.lease.generation,
    );
    await expect(summaries.find("a")).resolves.toEqual({ item: 2, load: 2 });
  });

  it.each([false, true])(
    "preserves cacheNull: %s for a live child inside a parent fill",
    async (cacheNull) => {
      const cache = getCache();
      let loads = 0;
      const read = () =>
        cache.get(summaryQuery, "a", async () => {
          loads += 1;
          return {
            item: await cache.live({ ...itemQuery, cacheNull }, "a", async () => null),
            load: loads,
          };
        });

      await expect(read()).resolves.toEqual({ item: null, load: 1 });
      // Each call creates a separate CacheSession: this checks the cache across requests.
      await expect(read()).resolves.toEqual({ item: null, load: cacheNull ? 1 : 2 });
    },
  );

  it.each([
    { label: "declared TTL", ttlSeconds: 30, expiresAfter: 30, explicitExpiry: false },
    { label: "default TTL", ttlSeconds: undefined, expiresAfter: 30, explicitExpiry: false },
    { label: "expireAt", ttlSeconds: 30, expiresAfter: 10, explicitExpiry: true },
  ])(
    "limits the parent lifetime by the live child's $label",
    async ({ ttlSeconds, expiresAfter, explicitExpiry }) => {
      const cache = setCacheInstance(
        new Cache(new MemoryCacheStore(), {
          mode: "on",
          namespace: randomUUID(),
          default_ttl_seconds: 30,
          clock_skew_ms: 0,
        }),
      );
      const started = Date.now();
      const now = jest.spyOn(Date, "now").mockReturnValue(started);
      let loads = 0;
      const read = () =>
        cache.get({ ...summaryQuery, ttlSeconds: 600 }, "a", async () => ({
          item: await cache.live({ ...itemQuery, ttlSeconds }, "a", async () => {
            if (explicitExpiry) {
              cache.expireAt(Date.now() + expiresAfter * 1000);
            }
            return ++loads;
          }),
        }));

      try {
        await expect(read()).resolves.toEqual({ item: 1 });
        now.mockReturnValue(started + expiresAfter * 1000 - 1);
        await expect(read()).resolves.toEqual({ item: 1 });
        now.mockReturnValue(started + expiresAfter * 1000);
        await expect(read()).resolves.toEqual({ item: 2 });
      } finally {
        now.mockRestore();
      }
    },
  );

  describe("R29: broker call to another runtime", () => {
    let server: BrokerHttpServer | undefined;

    afterEach(async () => {
      await server?.onModuleDestroy();
      server = undefined;
    });

    async function createRemoteCaller(): Promise<ServiceBroker> {
      const config = createConfig();
      const registry = new ActionRegistry();
      const directory = new BrokerDirectory();
      const media = new ServiceBroker(
        registry,
        { serviceName: "media" },
        null,
        undefined,
        directory,
      );
      media.register("item", async (params) => repository.find((params as { id: string }).id));
      media.register("reference", async (params) => references.find((params as { id: string }).id));
      server = createServer(config, directory, registry);
      await server.onApplicationBootstrap();
      server.markReady();
      const address = server.address() as AddressInfo;
      config.runtimes.media!.broker!.base_url = `http://127.0.0.1:${address.port}`;
      const options = { config, authToken: "test-secret", requestTimeoutMs: 5_000 };
      const router = new BrokerRuntimeRouter(
        options,
        new BrokerHttpClient(options),
        new BrokerManifestStore(),
      );
      return new ServiceBroker(registry, { serviceName: "caller" }, null, router);
    }

    it("reads live data on the remote runtime when the caller runs in a workflow", async () => {
      const caller = await createRemoteCaller();
      const read = () => caller.call<Item>("media.item", { id: "a" });

      await expect(read()).resolves.toEqual({ id: "a", load: 1 });
      await expect(read()).resolves.toEqual({ id: "a", load: 1 });

      await expect(inWorkflow(read)).resolves.toEqual({ id: "a", load: 2 });
      await expect(Cache.noStore(read)).resolves.toEqual({ id: "a", load: 3 });
      // The caller's transaction is not the receiver's transaction and is not passed along.
      await expect(transactions.run(read)).resolves.toEqual({ id: "a", load: 1 });

      await expect(read()).resolves.toEqual({ id: "a", load: 1 });
    });

    it("serves reference reads from the remote cache when the caller runs in a workflow", async () => {
      const caller = await createRemoteCaller();
      const read = () => caller.call<Item>("media.reference", { id: "a" });

      await expect(read()).resolves.toEqual({ id: "a", load: 1 });
      await expect(inWorkflow(read)).resolves.toEqual({ id: "a", load: 1 });
      await expect(Cache.noStore(read)).resolves.toEqual({ id: "a", load: 2 });
      await expect(Cache.noStore(() => inWorkflow(read))).resolves.toEqual({ id: "a", load: 3 });
      await expect(inWorkflow(read)).resolves.toEqual({ id: "a", load: 1 });
    });
  });
});

function createConfig(): Config {
  return {
    global: { environment: "development", log_level: "debug", runtime: "core", instance: "test" },
    runtimes: {
      core: {
        services: ["caller"],
        roles: ["api"],
        broker: { base_url: "http://core:8080" },
        health_port: 8081,
        provenance: [],
      },
      media: {
        services: ["media"],
        roles: ["api"],
        broker: { base_url: "http://127.0.0.1:1" },
        health_port: 8081,
        provenance: [],
      },
    },
    services: { caller: {}, media: {} },
  };
}

function createServer(
  config: Config,
  directory: BrokerDirectory,
  registry: ActionRegistry,
): BrokerHttpServer {
  return new BrokerHttpServer(
    {
      config: { ...config, global: { ...config.global, runtime: "media" } },
      authToken: "test-secret",
      authTokens: { core: "test-secret", media: "test-secret" },
      listenHost: "127.0.0.1",
      listenPort: 0,
    },
    directory,
    registry,
    null,
  );
}
