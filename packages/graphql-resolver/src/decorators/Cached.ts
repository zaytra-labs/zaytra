import { getCache, type CachedQuery } from "@zaytra/cache";
/** Arguments and the verified scope are set explicitly; only DTOs are serialized. */
export function Cached<A extends unknown[], R>(definition: CachedQuery<A>): MethodDecorator {
  return (_target, _key, descriptor: PropertyDescriptor) => {
    const original = descriptor.value;
    descriptor.value = function (...args: A): Promise<R> {
      return getCache().get(definition, args, () => original.apply(this, args));
    };
  };
}
