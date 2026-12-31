import type { Pool } from "pg";
import { Cache } from "./Cache.js";
import { PostgresVersionChannel } from "./postgres/PostgresVersionChannel.js";
import { PostgresVersionStore } from "./postgres/PostgresVersionStore.js";
import { pruneJournal } from "./postgres/writes.js";
import type { ValueStore } from "./store/CacheStore.js";
import { resolveCacheOptions, type CacheOptionsInput, type CacheContext } from "./types.js";

/** Pools belong to the caller. Only the optional listener requires a session connection. */
export async function createPostgresCache<C extends object = CacheContext>(
  stores: { pool: Pool; listenerPool?: Pool; values: ValueStore },
  options: CacheOptionsInput = {},
) {
  const config = resolveCacheOptions({ mode: "on", ...options });
  const versions = new PostgresVersionStore(stores.pool, config.request_timeout_ms, config.metric);
  const epoch = await versions.epoch();
  const cache = new Cache<C>({ versions, values: stores.values, epoch }, config);
  const channel =
    stores.listenerPool && config.mode === "on"
      ? new PostgresVersionChannel(stores.listenerPool, cache, config.versions, config.metric)
      : undefined;
  channel?.start();
  return {
    cache,
    prune: (limit?: number) => pruneJournal(stores.pool, config.versions, limit),
    async close() {
      cache.close();
      await channel?.close();
    },
  };
}
