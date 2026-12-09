import { LRUCache } from "lru-cache";
import type { CacheEntry } from "../types.js";
export class ProcessCache {
  private readonly entries: LRUCache<string, CacheEntry>;
  constructor(maxBytes: number) {
    this.entries = new LRUCache({ maxSize: maxBytes });
  }
  get(key: string) {
    return this.entries.get(key);
  }
  set(key: string, entry: CacheEntry, bytes: number) {
    if (entry.u > Date.now()) {
      this.entries.set(key, entry, { size: Math.max(1, bytes), ttl: entry.u - Date.now() });
    }
  }
}
