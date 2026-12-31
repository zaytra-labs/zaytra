import { AsyncLocalStorage } from "node:async_hooks";
/**
 * Tags collected for one transaction. Each collect call has its own frame.
 */
export interface InvalidationFrame {
  readonly tags: Set<string>;
  /** The service that owns the transaction: `touch` accepts only tags with its prefix. */
  readonly service?: string;
}

export interface InvalidationResult<T> {
  value: T;
  tags: string[];
}
export class InvalidationScope {
  private readonly storage = new AsyncLocalStorage<InvalidationFrame>();
  active() {
    return this.storage.getStore() !== undefined;
  }
  current(): InvalidationFrame | undefined {
    return this.storage.getStore();
  }
  /**
   * Pass the collected tags to bumpTags before committing the transaction.
   */
  async collect<T>(
    fn: () => Promise<T>,
    options: { service?: string } = {},
  ): Promise<InvalidationResult<T>> {
    const frame: InvalidationFrame = { tags: new Set(), service: options.service };
    const value = await this.storage.run(frame, fn);
    return { value, tags: [...frame.tags].sort() };
  }
  /**
   * Adds tags to the transaction. Outside a manager transaction it throws
   * `CACHE_INVALIDATION_OUTSIDE_TRANSACTION`; a tag of another service throws `CACHE_FOREIGN_TAG`.
   */
  touch(...tags: string[]) {
    const frame = this.storage.getStore();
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
  resolve: (receiver: unknown) => InvalidationScope,
  tags: (input: InvalidationInput<A, R>) => readonly string[],
): MethodDecorator {
  return (_target, _key, descriptor: PropertyDescriptor) => {
    const original = descriptor.value;
    descriptor.value = async function (...args: A) {
      const scope = resolve(this);
      if (!scope.active()) {
        throw new Error("CACHE_INVALIDATION_OUTSIDE_TRANSACTION");
      }
      const result: R = await original.apply(this, args);
      scope.touch(...tags({ args, result }));
      return result;
    };
  };
}
