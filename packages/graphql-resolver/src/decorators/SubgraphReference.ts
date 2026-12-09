import { constructResolverWithRegistry } from "../construction.js";

type Extractor<TRef, TValue> = (ref: TRef) => TValue;

type RefWithId = { id: string; __typename?: string };

/**
 * Class decorator that adds __resolveReference to the prototype.
 * Used for Apollo Federation entity resolution.
 *
 * @param extractor - function that extracts the value from the federation reference (ref.id by
 * default)
 *
 * @example
 * ```typescript
 * // Simple case: extraction by id (default)
 * @SubgraphReference()
 * export class UserResolver extends IAMType<string, User | null> { ... }
 *
 * // Composite key
 * @SubgraphReference((ref) => ({ domain: ref.domain, organizationId: ref.organizationId }))
 * export class MembershipResolver extends IAMType<MembershipInput, ...> { ... }
 * ```
 */
export function SubgraphReference(): <T extends new (...args: any[]) => any>(TargetClass: T) => T;
export function SubgraphReference<TRef, TValue>(
  extractor: Extractor<TRef, TValue>,
): <T extends new (...args: any[]) => any>(TargetClass: T) => T;
export function SubgraphReference<TRef = RefWithId, TValue = string>(
  extractor?: Extractor<TRef, TValue>,
) {
  const extract = extractor ?? ((ref: RefWithId) => ref.id);

  return function <T extends new (...args: any[]) => any>(TargetClass: T) {
    // Add __resolveReference to the prototype so that it is available on every instance
    TargetClass.prototype.__resolveReference = function (ref: TRef, ctx: any) {
      const value = extract(ref as any);
      return constructResolverWithRegistry(TargetClass, value as any, ctx as any);
    };

    return TargetClass;
  };
}
