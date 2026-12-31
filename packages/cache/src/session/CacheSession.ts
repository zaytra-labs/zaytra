import { AsyncLocalStorage } from "node:async_hooks";
import type { CacheEntry, CacheContext } from "../types.js";
import type { CacheMetricSink } from "../metrics.js";

export class CacheSession<C extends object = CacheContext> {
  generation = 0;
  l2Rtt = 0;
  snapshot = new Map<string, string>();
  leased = new Set<string>();
  written = false;
  memo = new Map<string, CacheEntry>();
  readonly loaders = new Set<{ clearAll(): unknown }>();
  constructor(readonly context: Readonly<Partial<C>>) {}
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

/** An independent async context for each cache, even in a shared request. */
export class Sessions<C extends object> {
  private readonly storage = new AsyncLocalStorage<CacheSession<C>>();
  constructor(private readonly metric: CacheMetricSink) {}
  current() {
    return this.storage.getStore();
  }
  outside<T>(fn: () => T) {
    return this.storage.exit(fn);
  }
  run<T>(fn: () => Promise<T>, context: Partial<C> = {}): Promise<T> {
    const session = new CacheSession<C>({ ...context });
    return this.storage.run(session, async () => {
      try {
        return await fn();
      } finally {
        this.metric("cache_l2_rtt_per_request", session.l2Rtt);
      }
    });
  }
}
