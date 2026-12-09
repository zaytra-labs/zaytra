import { metric } from "../metrics.js";
import { AsyncLocalStorage } from "node:async_hooks";
import type { CacheEntry, CacheContext } from "../types.js";
const storage = new AsyncLocalStorage<CacheSession>();
export class CacheSession {
  generation = 0;
  l2Rtt = 0;
  private finished = false;
  finish() {
    if (!this.finished) {
      this.finished = true;
      metric("cache_l2_rtt_per_request", this.l2Rtt);
    }
  }
  snapshot = new Map<string, string>();
  /**
   * Snapshot tags taken from the process lease, not from Redis (replaced together with the
   * snapshot).
   */
  leased = new Set<string>();
  /**
   * The session performed a write: versions are taken from Redis so that the request sees its own
   * change.
   */
  written = false;
  memo = new Map<string, CacheEntry>();
  readonly loaders = new Set<{ clearAll(): unknown }>();
  constructor(readonly context: CacheContext = {}) {}
  static current() {
    return storage.getStore();
  }
  static run<T>(fn: () => T, existing?: CacheSession): T {
    const session = existing ?? new CacheSession();
    return storage.run(session, () => {
      try {
        const result = fn();
        if (existing) {
          return result;
        }
        if (result instanceof Promise) {
          return result.finally(() => session.finish()) as T;
        }
        session.finish();
        return result;
      } catch (error) {
        if (!existing) {
          session.finish();
        }
        throw error;
      }
    });
  }
  /**
   * Runs fn outside the current session: background work does not end up in its counters and
   * snapshot.
   */
  static outside<T>(fn: () => T): T {
    return storage.exit(fn);
  }
  static enter(session = new CacheSession()) {
    storage.enterWith(session);
    return session;
  }
  put(key: string, value: CacheEntry, generation: number) {
    if (generation === this.generation) {
      this.memo.set(key, value);
    }
  }
  afterWrite() {
    this.generation++;
    this.written = true;
    this.snapshot = new Map();
    this.leased = new Set();
    this.memo.clear();
    for (const loader of this.loaders) {
      loader.clearAll();
    }
  }
}
