import { getCache } from "./runtime.js";
import type { CachedQuery } from "./types.js";

/**
 * Read mode of a single call. The values follow the Fetch API: `default` uses the cache if it is
 * allowed; `no-store` reads the source and does not write the cache. `Cache.noStore()` and an open
 * transaction of this repository's manager make the read live regardless of the passed mode; so
 * does a workflow, unless the definition declared a reference read (`workflowRead: "cached"`).
 */
export type CacheMode = "default" | "no-store";
export interface CacheableOptions {
  readonly cache?: CacheMode;
}

type CacheableMethod<P extends unknown[], R> = (...args: [...P, CacheableOptions?]) => Promise<R>;

/** The repository's transaction manager; the same `txManager` convention as in `@Transactional`. */
interface TransactionalRepository {
  readonly txManager?: { isInTransaction(): boolean };
}

/**
 * Caches a repository read method. `CacheableOptions` options come right after the key arguments:
 * their position is checked when the class is loaded. The method body always performs a live read.
 */
export function Cacheable<P extends unknown[], A>(
  definition: CachedQuery<A>,
  key: (...args: P) => A,
) {
  return function <R>(
    _target: object,
    property: string | symbol,
    descriptor: TypedPropertyDescriptor<CacheableMethod<P, R>>,
  ): TypedPropertyDescriptor<CacheableMethod<P, R>> {
    const original = descriptor.value;
    if (typeof original !== "function") {
      throw new TypeError(`@Cacheable cannot decorate "${String(property)}"`);
    }
    if (original.length !== key.length + 1) {
      throw new TypeError(
        `CACHEABLE_SIGNATURE:${String(property)}: options must follow ${key.length} key arguments`,
      );
    }
    descriptor.value = function (this: unknown, ...all: [...P, CacheableOptions?]): Promise<R> {
      const args = all.slice(0, key.length) as P;
      const options = all[key.length] as CacheableOptions | undefined;
      const load = () => original.apply(this, all);
      const cache = getCache();
      // Only its own transaction: a read through it sees its writes and locks.
      if ((this as TransactionalRepository | undefined)?.txManager?.isInTransaction() === true) {
        return cache.uncached(definition, "transaction", load);
      }
      return options?.cache === "no-store"
        ? cache.live(definition, key(...args), load)
        : cache.get(definition, key(...args), load);
    };
    return descriptor;
  };
}
