export type CacheTag = string;
/** The single cap on the number of entry dependencies: config schema, envelope and scope. */
export const MAX_CACHE_DEPS = 256;
export interface Dependencies {
  d: [CacheTag, string][];
  u: number;
  complete: boolean;
  /** The first failure, overridden by a transaction read; `null` or absent for a complete entry. */
  r?: string | null;
}
export interface CacheEntry<T = unknown> extends Dependencies {
  v: T;
  conflict?: boolean;
}
export interface CacheContext {
  instanceId?: string;
  organizationId?: string;
  projectId?: string;
  locale?: string;
  user?: string;
}
export interface CachedQuery<A> {
  service: string;
  name: string;
  version: number;
  scope: "global" | "organization" | "project";
  vary: readonly ("locale" | "user")[];
  tags: (scope: CacheContext, args: A) => readonly CacheTag[];
  ttlSeconds?: number;
  cacheNull?: boolean;
  /**
   * Source policy: the reason to bypass all levels, computed before reading the cache and versions.
   */
  uncachedReason?: (args: A) => string | undefined;
  /** A query may reject a hit after normal freshness checks. Rejected values must be reloaded. */
  compatibleHit?: (args: A, value: unknown, coverage: Readonly<Dependencies>) => boolean;
  l1?: { maxBytes: number };
  /**
   * Process L1 only, without a copy of the value in Redis. A `localOnly` request without tags does
   * not touch Redis at all: it is a process TTL cache that works without Upstash too, including
   * with `mode: off`.
   */
  localOnly?: boolean;
  /**
   * Take tag versions from the process lease (lease rule based on the journal channel state).
   * Defaults to `true`; `false` reads versions from `cache.tag_versions` on every request (one
   * session — one read per tag).
   */
  versionLease?: boolean;
  /**
   * What to do if, after loading, the entry versions diverge from the process versions. `reload`
   * (the default) loads again; `return` returns the loaded value without storing it and
   * refreshes the lease of the diverging tags in the background.
   */
  afterLoadMismatch?: "reload" | "return";
  /**
   * L2 admission of an entry. `always` (the default) writes to Upstash right after loading;
   * `second-read` first keeps the entry only in L1 and writes it to Redis on the first hit.
   */
  l2Admission?: "always" | "second-read";
  /**
   * A read inside a DBOS workflow (reason `workflow`). `live` (the default) goes to the source.
   * `cached` declares the data as reference data: a read in a workflow uses the cache by the usual
   * rules: tags, `validUntil`, version lease. The read owner declares it; all definitions with a
   * shared key set the same value. `Cache.noStore`, `no-store` mode, an own transaction and
   * `CACHE_FORCE_NO_STORE` stay live for such a read too.
   */
  workflowRead?: "live" | "cached";
}
/**
 * Tag versions in Postgres (`cache.tag_versions`), the `cache.tag_changes` journal and the channel
 * `LISTEN/NOTIFY` (`cache_tag_changes`).
 */
export interface CacheVersionOptions {
  /** Connections of the version-read and signal pool per process. */
  pool_max: number;
  /** Coalescing window for `pg_notify` signals after changes are committed. */
  notify_coalesce_ms: number;
  /** Journal read tick through the listener connection. */
  tick_ms: number;
  /** Journal read timeout through the listener connection; exceeding it closes the connection. */
  read_timeout_ms: number;
  /**
   * The channel is `alive` while the last successful journal read is not older than this period.
   */
  alive_ms: number;
  /** Max age of a version in the lease with a live channel (with ±10 % jitter). */
  alive_max_age_ms: number;
  /** Max age of a version in the lease with a `degraded` or `dead` channel. */
  dead_lease_ms: number;
  /** Idleness longer than this period clears the lease instead of catching up on the journal. */
  reset_after_ms: number;
  /** Journal rows per read; exactly this many means the channel is `degraded`. */
  window_max_rows: number;
  /** Retention of journal rows before cleanup. */
  retention_seconds: number;
}
export interface CacheOptions {
  mode: "off" | "on";
  namespace: string;
  request_timeout_ms: number;
  default_ttl_seconds: number;
  max_entry_bytes: number;
  max_deps: number;
  clock_skew_ms: number;
  breaker: { failure_threshold: number; open_ms: number };
  versions: CacheVersionOptions;
  /** Number of tags in the lease (LRU). */
  version_lease_max_tags: number;
}
/** Partial settings: the nested `versions` is partial too. */
export type CacheOptionsInput = Partial<Omit<CacheOptions, "versions">> & {
  versions?: Partial<CacheVersionOptions>;
};
export const defaultCacheVersionOptions: CacheVersionOptions = {
  pool_max: 1,
  notify_coalesce_ms: 10,
  tick_ms: 15000,
  read_timeout_ms: 2000,
  alive_ms: 32000,
  alive_max_age_ms: 60000,
  dead_lease_ms: 5000,
  reset_after_ms: 60000,
  window_max_rows: 2000,
  retention_seconds: 900,
};
export const defaultCacheOptions: CacheOptions = {
  mode: "off",
  namespace: "development",
  request_timeout_ms: 150,
  default_ttl_seconds: 600,
  max_entry_bytes: 262144,
  max_deps: MAX_CACHE_DEPS,
  clock_skew_ms: 1000,
  breaker: { failure_threshold: 5, open_ms: 5000 },
  versions: defaultCacheVersionOptions,
  version_lease_max_tags: 50000,
};
export function resolveCacheOptions(input: CacheOptionsInput = {}): CacheOptions {
  return {
    ...defaultCacheOptions,
    ...input,
    versions: { ...defaultCacheVersionOptions, ...input.versions },
  };
}
/** Tag versions are decimal strings of a monotonic sequence; a missing tag is `"0"`. */
export const ABSENT_TAG_VERSION = "0";
export function compareVersions(a: string, b: string): number {
  const x = BigInt(a);
  const y = BigInt(b);
  if (x === y) {
    return 0;
  }
  return x > y ? 1 : -1;
}
export function maxVersion(a: string, b: string | undefined): string {
  return b === undefined || compareVersions(a, b) >= 0 ? a : b;
}
