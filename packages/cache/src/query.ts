import type { CachedQuery } from "./types.js";
export function defineCachedQuery<A>(definition: CachedQuery<A>): CachedQuery<A> {
  return Object.freeze(definition);
}
