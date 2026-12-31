import type { CacheContext, CachedQuery } from "./types.js";
export function defineCachedQuery<A, C extends object = CacheContext>(
  definition: CachedQuery<A, C>,
): CachedQuery<A, C> {
  return Object.freeze(definition);
}
