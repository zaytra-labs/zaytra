const rawResolverMethods = new WeakMap<object, Set<PropertyKey>>();

/**
 * Marks a resolver method result as an opaque value.
 *
 * The executor returns the value without recursively projecting it. This is
 * useful for DTOs that GraphQL will complete itself, including objects that
 * contain JSON custom scalar values.
 */
export function Raw() {
  return (target: object, propertyKey: PropertyKey): void => {
    const methods = rawResolverMethods.get(target) ?? new Set<PropertyKey>();
    methods.add(propertyKey);
    rawResolverMethods.set(target, methods);
  };
}

export function isRawResolverMethod(instance: object, propertyKey: PropertyKey): boolean {
  let prototype = Object.getPrototypeOf(instance) as object | null;
  while (prototype) {
    if (Object.prototype.hasOwnProperty.call(prototype, propertyKey)) {
      return rawResolverMethods.get(prototype)?.has(propertyKey) ?? false;
    }
    prototype = Object.getPrototypeOf(prototype) as object | null;
  }
  return false;
}
