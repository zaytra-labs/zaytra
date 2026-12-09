import type { CacheStores, ValueStore, VersionStore } from "./CacheStore.js";
import { ABSENT_TAG_VERSION, type CacheEntry } from "../types.js";
/** In-memory L2 values (tests). */
export class MemoryValueStore implements ValueStore {
  readonly entries = new Map<string, CacheEntry>();
  before?: (operation: string) => Promise<void>;
  async read(key: string) {
    await this.before?.("read");
    return this.entries.get(key) ?? null;
  }
  async write(key: string, entry: CacheEntry) {
    await this.before?.("write");
    this.entries.set(key, structuredClone(entry));
  }
}
/** In-memory tag versions with a monotonic sequence, like `cache.tag_versions` (tests). */
export class MemoryVersionStore implements VersionStore {
  readonly tags = new Map<string, string>();
  notifications = 0;
  private sequence = 0n;
  before?: (operation: string) => Promise<void>;
  async read(tags: readonly string[]): Promise<[string, string][]> {
    await this.before?.("versions");
    return [...new Set(tags)].map((tag): [string, string] => [
      tag,
      this.tags.get(tag) ?? ABSENT_TAG_VERSION,
    ]);
  }
  readSnapshot(tags: readonly string[]) {
    return this.read(tags);
  }
  async notify() {
    this.notifications++;
  }
  /**
   * Bump of tags, like the bump statement of a change transaction; returns the new versions in tag
   * order.
   */
  bump(tags: readonly string[]): [string, string][] {
    return [...new Set(tags)].sort().map((tag): [string, string] => {
      const next = String(++this.sequence);
      this.tags.set(tag, next);
      return [tag, next];
    });
  }
}
/**
 * In-memory cache stores for tests. `bump` is a change by another process: this process's lease
 * learns about it only by reading versions (the journal is not connected).
 */
export class MemoryCacheStore implements CacheStores {
  readonly values = new MemoryValueStore();
  readonly versions = new MemoryVersionStore();
  readonly epoch = "memory";
  get entries() {
    return this.values.entries;
  }
  bump(tags: readonly string[]): [string, string][] {
    return this.versions.bump(tags);
  }
}
