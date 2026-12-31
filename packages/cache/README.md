# @zaytra/cache

Private TypeScript library for request memoization, process LRU caching and a shared value store.
PostgreSQL owns tag versions. Use this when repeated reads justify the cost of version checks,
serialization and invalidation. Measure source calls, hit rates, latency and connections under
representative traffic before enabling it. For reads that require immediate visibility across
processes, disable version leases and start a fresh request session after external changes.

## Setup

Apply `CACHE_SCHEMA_SQL` from `@zaytra/cache/schema` in a database migration. Pass application-owned
pools and explicit settings. A listener reserves one direct session. Omit `listenerPool` for
short-lived workers or transaction pooling. Without it, the dead-channel lease applies (five seconds
by default). Set `dead_lease_ms: 0` for a fresh version read per session in this mode. If sharing
one pool with the listener, reserve capacity for reads as well as business transactions.

```ts
import {
  createPostgresCache,
  defineCachedQuery,
  defineCacheTags,
  bumpTags,
  UpstashValueStore,
  resolveCacheOptions,
} from "@zaytra/cache";

type Context = { tenant: string; language: string };
const tags = defineCacheTags("catalog", ["item"]);
const item = defineCachedQuery<string, Context>({
  service: "catalog",
  name: "item",
  version: 1,
  scope: "tenant",
  vary: ["language"],
  tags: (_, id) => [tags.item(id)],
});
const options = resolveCacheOptions({
  mode: "on",
  namespace: "catalog-v1",
  bypass: () => transactions.active(),
});
const values = new UpstashValueStore(url, token, options);
const runtime = await createPostgresCache<Context>({ pool, listenerPool, values }, options);
const { cache } = runtime;
const value = await cache.sessions.run(() => cache.get(item, id, () => loadItem(id)), {
  tenant,
  language,
});
```

Include every visibility dimension in the key. Use a distinct namespace per deployment sharing a
value store. Supply plain data, arrays, dates and primitive values. Cached reads return independent
copies. The optional `metric` callback, `strict` guard and `bypass` policy belong to the instance.
Use `cache.noStore(fn)` for a dynamically scoped bypass. The legacy TypeScript method decorator
takes an explicit resolver, e.g. `@Cacheable(item, (id: string) => id, () => cache)`. Provide a
fourth argument for key mappers with defaults or rest parameters. Method options may default to
`{}`. Configure the bypass policy for reads inside transactions.

Each cache owns its dependency and invalidation contexts. Use `captureCacheEnvelope(cache, fn)` and
`consumeCacheEnvelope(cache, envelope)` to transfer dependencies explicitly within the same version
domain. Nested calls to a different cache do not track its tags. If a result depends on a different
database, declare an appropriate local invalidation or call
`cache.dependencies.uncached("external-source")` in the outer loader.

`localOnly` skips the shared value store. The same plain-data checks and `max_entry_bytes` limit
apply to local entries for consistent copy semantics and L1 accounting. Unsupported or oversized
values go directly to the caller and must be loaded again on the next read.

## Writes and maintenance

Use one checked-out client for the business update and the bump. The transaction helper below must
resolve only after a successful commit. On rollback discard the result.

```ts
const generation = cache.lease.generation;
const changes = await transactions.run(async (tx) => {
  await updateItem(tx, id);
  return bumpTags(tx, [tags.item(id)]);
});
cache.afterCommit(changes, generation);
```

Versions are monotonic per tag. Never infer a write count from their difference. An update reserves
a proposed insert version and allocates its final version after locking the existing row. Rollbacks
can also leave gaps.

Collect tags with `cache.invalidations.collect` when writes span multiple methods. For writes
committed by a different component, call `cache.sessions.current()?.afterWrite()` before reading
again. Use `await runtime.close()` before closing the pools.

Schedule `await runtime.prune(1000)` in a maintenance worker. Repeat while a full batch is deleted
and bound the work per run. Retention defaults to 900 seconds. Keep it longer than lease and
reconnect windows plus the longest delay between bump and commit. Monitor journal age and size.

Version rows must survive journal cleanup. Deleting a single row can make an old version-zero entry
valid. Prefer bounded tag sets, such as a collection or partition tag for ephemeral IDs. Monitor
distinct tags and table size. For an offline reset, drain readers and writers, truncate both tag
tables and update the epoch UUID in one transaction, then restart all clients. Rotate the epoch
after restoring a database backup as well.

## Checks

Run `yarn build` and `yarn test` here. `CACHE_TEST_POSTGRES=1 yarn test` also starts a disposable
local PostgreSQL cluster using `initdb` and `pg_ctl` on PATH. It listens only on a private Unix
socket. The Upstash adapter test uses a mock HTTP transport.
