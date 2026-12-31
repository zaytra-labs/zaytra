import type { Cache } from "./Cache.js";
import type { CachedQuery } from "./types.js";
import type { ReadWave } from "./wave.js";
import { DependencyScope } from "./scope/DependencyScope.js";
/** Part of a `getMany` batch: dependencies collected inside `fn` go only to the `indices` keys. */
export type RunFor = <R>(indices: readonly number[], fn: () => Promise<R>) => Promise<R>;
/** Loading a batch of misses; an `Error` in place of a value rejects only that key. */
export type LoadMany<A, T> = (
  missing: readonly A[],
  runFor: RunFor,
) => Promise<readonly (T | Error)[]>;
export function batchRead<C extends object, A, T>(
  cache: Cache<C>,
  def: CachedQuery<A, C>,
  args: readonly A[],
  loadMany: LoadMany<A, T>,
  scopes?: readonly (DependencyScope | undefined)[],
  wave?: ReadWave,
) {
  const pending: {
    scope?: DependencyScope;
    arg: A;
    resolve: (value: T) => void;
    reject: (error: unknown) => void;
  }[] = [];
  let scheduled = false;
  const maxDeps = cache.options.max_deps;
  const enqueue = (arg: A) =>
    new Promise<T>((resolve, reject) => {
      pending.push({ arg, resolve, reject, scope: cache.dependencies.current() });
      if (scheduled) {
        return;
      }
      scheduled = true;
      const flush = () => {
        scheduled = false;
        const batch = pending.splice(0);
        const shared = new DependencyScope(
          Number.MAX_SAFE_INTEGER,
          maxDeps,
          "read",
          cache.options.metric,
        );
        const parts = batch.map((): DependencyScope[] => []);
        const runFor: RunFor = (indices, fn) => {
          const part = new DependencyScope(
            Number.MAX_SAFE_INTEGER,
            maxDeps,
            "read",
            cache.options.metric,
          );
          for (const index of indices) {
            parts[index]?.push(part);
          }
          return cache.dependencies.run(part, fn);
        };
        // A synchronous exception from `loadMany` rejects the batch, not the neighbouring groups
        // of the wave.
        new Promise<readonly (T | Error)[]>((resolve) =>
          resolve(
            cache.dependencies.run(shared, () =>
              loadMany(
                batch.map((item) => item.arg),
                runFor,
              ),
            ),
          ),
        )
          .then((values) => {
            if (values.length !== batch.length) {
              throw new Error("CACHE_BATCH_LENGTH");
            }
            const common = shared.dependencies();
            batch.forEach((item, i) => {
              item.scope?.merge(common);
              for (const part of parts[i]!) {
                item.scope?.merge(part.dependencies());
              }
              const value = values[i];
              if (value instanceof Error) {
                item.reject(value);
              } else {
                item.resolve(value as T);
              }
            });
          })
          .catch((error) => batch.forEach((item) => item.reject(error)));
      };
      if (wave) {
        wave.submit(flush);
      } else {
        setImmediate(flush);
      }
    });
  return args.map((arg, i) => {
    const read = wave
      ? () =>
          wave.track((leave) =>
            cache.get(
              def,
              arg,
              () => {
                leave();
                return enqueue(arg);
              },
              leave,
            ),
          )
      : () => cache.get(def, arg, () => enqueue(arg));
    if (!scopes) {
      return read();
    }
    const caller = scopes[i];
    return caller ? cache.dependencies.run(caller, read) : cache.dependencies.outside(read);
  });
}
