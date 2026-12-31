import type { Cache } from "./Cache.js";
import type { CachedQuery, CacheContext } from "./types.js";

export interface CacheableOptions {
  readonly cache?: "default" | "no-store";
}
type CacheableMethod<P extends unknown[], R> = (...args: [...P, CacheableOptions?]) => Promise<R>;

/** The key mapper declares the number of required positional key arguments.
 * Supply keyCount for a mapper with default or rest arguments. */
export function Cacheable<P extends unknown[], A, C extends object = CacheContext>(
  definition: CachedQuery<A, C>,
  key: (...args: P) => A,
  resolve: (receiver: unknown) => Cache<C>,
  keyCount = key.length,
) {
  if (!Number.isSafeInteger(keyCount) || keyCount < 0) {
    throw new RangeError("CACHEABLE_KEY_COUNT");
  }
  return function <R>(
    _target: object,
    property: string | symbol,
    descriptor: TypedPropertyDescriptor<CacheableMethod<P, R>>,
  ) {
    const original = descriptor.value;
    if (typeof original !== "function") {
      throw new TypeError(`@Cacheable cannot decorate "${String(property)}"`);
    }
    descriptor.value = function (this: unknown, ...all: [...P, CacheableOptions?]) {
      const cache = resolve(this);
      const load = () => original.apply(this, all);
      const options = all[keyCount] as CacheableOptions | undefined;
      const args = all.slice(0, keyCount) as P;
      return options?.cache === "no-store"
        ? cache.live(definition, key(...args), load)
        : cache.get(definition, key(...args), load);
    };
    return descriptor;
  };
}
