import { AsyncLocalStorage } from "node:async_hooks";

type Loader = { clearAll(): unknown };
const storage = new AsyncLocalStorage<Set<Loader>>();

/** Request-local DataLoaders must forget earlier reads after a successful command. */
export const loaderScope = {
  enter() {
    storage.enterWith(new Set());
  },
  run<T>(work: () => T): T {
    return storage.run(new Set(), work);
  },
  track(value: unknown) {
    if (
      value &&
      typeof value === "object" &&
      "clearAll" in value &&
      typeof value.clearAll === "function"
    ) {
      storage.getStore()?.add(value as Loader);
    }
  },
  clear() {
    for (const loader of storage.getStore() ?? []) {
      loader.clearAll();
    }
  },
};
