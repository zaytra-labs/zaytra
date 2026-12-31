import type { EncodedEntry } from "../codec.js";
import type { CacheEntry } from "../types.js";
/** L2 values (Upstash): `read` is `HMGET`, `write` is `EVAL`. The breaker exists only here. */
export interface ValueStore {
  isAvailable?(): boolean;
  ping?(): Promise<boolean>;
  read(key: string): Promise<(CacheEntry & { bytes?: number }) | null>;
  write(key: string, entry: CacheEntry, fields: EncodedEntry): Promise<void>;
}
/**
 * Tag versions (`cache.tag_versions`): only reads and the signal; bump happens in the change
 * transaction.
 */
export interface VersionStore {
  /** Tag versions; a missing tag is `"0"`. */
  read(tags: readonly string[]): Promise<[string, string][]>;
  /** All versions from a single snapshot, without coalescing with in-flight reads. */
  readSnapshot(tags: readonly string[]): Promise<[string, string][]>;
  /** An empty `pg_notify('cache_tag_changes', '')` in a separate transaction. */
  notify?(): Promise<void>;
}
/** Process cache stores. `epoch` is the database epoch, if known at creation (tests). */
export interface CacheStores {
  readonly values: ValueStore;
  readonly versions: VersionStore;
  readonly epoch?: string;
}
