import pg from "pg";
import { Cache } from "./Cache.js";
import { PostgresVersionChannel } from "./postgres/PostgresVersionChannel.js";
import { PostgresVersionStore } from "./postgres/PostgresVersionStore.js";
import type { ValueStore, VersionStore } from "./store/CacheStore.js";
import { UpstashValueStore } from "./store/UpstashValueStore.js";
import {
  MAX_CACHE_DEPS,
  resolveCacheOptions,
  type CacheOptions,
  type CacheOptionsInput,
} from "./types.js";
let instance: Cache | undefined;
let versions: PostgresCacheVersions | undefined;
function cacheModeFromEnv(): CacheOptions["mode"] {
  const value = process.env.CACHE_MODE ?? "off";
  if (value === "off" || value === "on") {
    return value;
  }
  throw new Error(`CACHE_MODE: unsupported value "${value}"`);
}
/**
 * Connection to the business database: `cache.tag_versions`, `cache.tag_changes`, `cache.epoch`.
 */
export type CacheDatabaseConnection = Pick<
  pg.PoolConfig,
  "connectionString" | "host" | "port" | "user" | "password" | "database" | "ssl"
>;
export interface CacheRuntimeOptions extends CacheOptionsInput {
  upstash_url?: string;
  upstash_token?: string;
  /** Tag version database; without it `mode: on` is unavailable. */
  database?: CacheDatabaseConnection;
}
/**
 * Process version pools: the read and signal pool (`versions.pool_max`, `statement_timeout` and
 * connection wait `request_timeout_ms`) and one session connection for the channel listener.
 * A pooler is not used: `LISTEN` requires a direct endpoint.
 */
export class PostgresCacheVersions {
  readonly pool: pg.Pool;
  readonly listenerPool: pg.Pool;
  readonly store: PostgresVersionStore;
  private channel?: PostgresVersionChannel;
  constructor(connection: CacheDatabaseConnection, options: CacheOptions) {
    const timeout = options.request_timeout_ms;
    this.pool = new pg.Pool({
      ...connection,
      max: options.versions.pool_max,
      statement_timeout: timeout,
      connectionTimeoutMillis: timeout,
      keepAlive: true,
      application_name: "zaytra-cache-versions",
    });
    this.listenerPool = new pg.Pool({
      ...connection,
      max: 1,
      statement_timeout: options.versions.read_timeout_ms,
      connectionTimeoutMillis: options.versions.read_timeout_ms,
      keepAlive: true,
      application_name: "zaytra-cache-listener",
    });
    // An error of an idle connection does not crash the process: the next read opens a new one.
    this.pool.on("error", () => {});
    this.listenerPool.on("error", () => {});
    this.store = new PostgresVersionStore(this.pool, timeout);
  }
  /** The epoch before the first L2 access, then the journal channel. */
  async start(cache: Cache): Promise<void> {
    try {
      cache.setEpoch(await this.store.epoch());
    } catch {
      // The epoch arrives with the first journal read; until then L2 is not used.
    }
    this.channel = new PostgresVersionChannel(this.listenerPool, cache, cache.options.versions);
    this.channel.start();
  }
  async close(): Promise<void> {
    await this.channel?.close();
    await Promise.allSettled([this.pool.end(), this.listenerPool.end()]);
  }
}
const unavailable = async (): Promise<never> => {
  throw new Error("CACHE_STORE_REQUIRED");
};
export function configureCache(options: CacheRuntimeOptions = {}): Cache {
  const config = resolveCacheOptions({
    namespace: process.env.ZAYTRA_COMMIT ?? "development",
    mode: cacheModeFromEnv(),
    ...options,
  });
  config.max_deps = Math.min(config.max_deps, MAX_CACHE_DEPS);
  const url = options.upstash_url || process.env.UPSTASH_REDIS_REST_URL;
  const token = options.upstash_token || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (config.mode !== "off" && (!url || !token)) {
    throw new Error("CACHE_REDIS_REQUIRED");
  }
  if (config.mode !== "off" && !options.database) {
    throw new Error("CACHE_DATABASE_REQUIRED");
  }
  void versions?.close();
  versions = options.database ? new PostgresCacheVersions(options.database, config) : undefined;
  const values: ValueStore =
    url && token
      ? new UpstashValueStore(url, token, config)
      : { read: unavailable, write: unavailable, isAvailable: () => false };
  const versionStore: VersionStore = versions?.store ?? { read: unavailable };
  instance = new Cache({ values, versions: versionStore }, config);
  return instance;
}
/**
 * Epoch and journal channel of the process; called by the composition root before accepting
 * requests.
 */
export async function startCache(): Promise<void> {
  if (instance && versions && instance.options.mode !== "off") {
    await versions.start(instance);
  }
}
export async function closeCache(): Promise<void> {
  instance?.close();
  await versions?.close();
  versions = undefined;
}
export function getCache(): Cache {
  return instance ?? configureCache();
}
/** Explicit instance setup: a composition root with its own store, and tests. */
export function setCacheInstance(cache: Cache): Cache {
  instance = cache;
  return cache;
}
