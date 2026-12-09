import DataLoader from "dataloader";
import {
  CacheSession,
  DependencyScope,
  getCache,
  type CachedQuery,
  type LoadMany,
  type ReadWave,
} from "@zaytra/cache";
/**
 * Loader of a cacheable read. DataLoader batches calls; L0 with an absolute expiry lives only in
 * `CacheSession`, so a repeated read of a key within a request returns L0 without SQL. `loadMany`
 * receives `runFor(indices, fn)`: dependencies of a part of the batch go only to its keys. An
 * `Error` in place of a value rejects only its own key. `{ cache: true }` adds a request memo; the
 * session resets it after a write. `{ wave }` starts misses together with the misses of the other
 * loaders of the wave (`ReadWave`), so that their SQL goes out as a single statement.
 */
export function createCachedLoader<K, V, C = K>(
  definition: CachedQuery<K>,
  loadMany: LoadMany<K, V>,
  options: Pick<DataLoader.Options<K, V, C>, "cache" | "cacheKeyFn"> & { wave?: ReadWave } = {},
): DataLoader<K, V, C> {
  const { wave, ...loaderOptions } = options;
  const session = CacheSession.current();
  const keyOf = (key: K): unknown => (options.cacheKeyFn ? options.cacheKeyFn(key) : key);
  /**
   * Caller scopes per key in call order. DataLoader runs the batch in the context of the first
   * caller; each key's record must end up in the scope of the one who requested it.
   */
  const callers = new Map<unknown, (DependencyScope | undefined)[]>();
  // With memo (`cache: true`) a repeated key does not get into the batch: records merge into the
  // batch context.
  const perCaller = options.cache !== true;
  const loader = new DataLoader<K, V, C>(
    async (keys) => {
      const scopes = !perCaller
        ? undefined
        : keys.map((key) => {
            const id = keyOf(key);
            const queue = callers.get(id);
            const scope = queue?.shift();
            if (queue && !queue.length) {
              callers.delete(id);
            }
            return scope;
          });
      const run = () => getCache().getManySettled(definition, keys, loadMany, scopes, wave);
      return session ? CacheSession.run(run, session) : run();
    },
    { cache: false, ...loaderOptions },
  );
  if (perCaller) {
    const load = loader.load.bind(loader);
    loader.load = (key: K) => {
      const id = keyOf(key);
      const queue = callers.get(id) ?? [];
      queue.push(DependencyScope.current());
      callers.set(id, queue);
      return load(key);
    };
  }
  session?.loaders.add(loader);
  return loader;
}
