import { AsyncLocalStorage } from "node:async_hooks";
/**
 * Tags of one `TransactionManager` transaction. A nested `run` of the same manager writes to the
 * store of the outer transaction; a transaction of another manager opens its own.
 */
export interface InvalidationFrame {
  readonly tags: Set<string>;
  /** The service that owns the transaction: `touch` accepts only tags with its prefix. */
  readonly service?: string;
}
const storage = new AsyncLocalStorage<InvalidationFrame>();
export interface InvalidationResult<T> {
  value: T;
  tags: string[];
}
export class InvalidationScope {
  static active() {
    return storage.getStore() !== undefined;
  }
  static current(): InvalidationFrame | undefined {
    return storage.getStore();
  }
  /**
   * Opens the transaction tag store. Called only by `TransactionManager` (both paths) and tests;
   * the outbox row for the collected tags is written by the caller in the same transaction.
   */
  static async collect<T>(
    fn: () => Promise<T>,
    options: { service?: string } = {},
  ): Promise<InvalidationResult<T>> {
    const frame: InvalidationFrame = { tags: new Set(), service: options.service };
    const value = await storage.run(frame, fn);
    return { value, tags: [...frame.tags].sort() };
  }
  /**
   * Adds tags to the transaction. Outside a manager transaction it throws
   * `CACHE_INVALIDATION_OUTSIDE_TRANSACTION`; a tag of another service throws `CACHE_FOREIGN_TAG`.
   */
  static touch(...tags: string[]) {
    const frame = storage.getStore();
    if (!frame) {
      throw new Error("CACHE_INVALIDATION_OUTSIDE_TRANSACTION");
    }
    for (const tag of tags) {
      if (frame.service && !tag.startsWith(`${frame.service}:`)) {
        throw new Error(`CACHE_FOREIGN_TAG:${frame.service}:${tag}`);
      }
      frame.tags.add(tag);
    }
  }
}
export interface InvalidationInput<A extends unknown[], R> {
  args: A;
  result: R;
}
export function Invalidates<A extends unknown[], R>(
  tags: (input: InvalidationInput<A, R>) => readonly string[],
): MethodDecorator {
  return (_target, _key, descriptor: PropertyDescriptor) => {
    const original = descriptor.value;
    descriptor.value = async function (...args: A) {
      if (!InvalidationScope.active()) {
        throw new Error("CACHE_INVALIDATION_OUTSIDE_TRANSACTION");
      }
      const result: R = await original.apply(this, args);
      InvalidationScope.touch(...tags({ args, result }));
      return result;
    };
  };
}
