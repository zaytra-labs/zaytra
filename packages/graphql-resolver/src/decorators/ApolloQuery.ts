import type { GraphQLResolveInfo } from "graphql";
import { constructResolverWithRegistry } from "../construction.js";
import { isRawResolverMethod } from "./Raw.js";
import { executeGraphql } from "../utils/graphqlArgsParser.js";
import type { Executor } from "../executor.js";
import type { TypeContext, TypeValue } from "../types.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyConstructor = new (...args: any[]) => any;

type BaseTypeClass = AnyConstructor & {
  executor?: Executor<unknown>;
};

/**
 * Creates Proxy handler for Apollo resolvers.
 * For each method call: creates instance with ctx, calls method with args,
 * then resolves result through executor.resolve() based on GraphQL query.
 */
function createResolverProxy<T extends BaseTypeClass>(Type: T): object {
  return new Proxy(
    {},
    {
      has(_, prop) {
        // Check if method exists on prototype
        return prop in Type.prototype;
      },
      ownKeys() {
        // Return method names from prototype (excluding constructor)
        return Object.getOwnPropertyNames(Type.prototype).filter((name) => name !== "constructor");
      },
      getOwnPropertyDescriptor(_, prop) {
        // Required for ownKeys to work - make properties enumerable
        if (prop in Type.prototype && prop !== "constructor") {
          return { enumerable: true, configurable: true };
        }
        return undefined;
      },
      get(_, prop) {
        // Return wrapped method
        return async function (
          _parent: unknown,
          args: unknown,
          ctx: unknown,
          info: GraphQLResolveInfo,
        ) {
          console.log(`Resolving ${Type.name}.${String(prop)}`);
          // Create instance
          const instance = constructResolverWithRegistry(
            Type,
            {} as TypeValue<T>,
            ctx as TypeContext<T>,
          ) as Record<string, unknown>;

          // Get method from instance
          const method = instance[prop as string];
          if (typeof method !== "function") {
            return method;
          }

          // Call method with args
          const result = method.call(instance, args);

          if (isRawResolverMethod(instance, prop)) {
            return result;
          }

          // Use static executor from Type
          if (!Type.executor) {
            throw new Error(`${Type.name} must have static executor set`);
          }

          // executor.resolve() handles all cases:
          // - BaseType → load()
          // - Array<BaseType> → loadMany()
          // - Plain object → resolveObject() recursively
          // - Scalar → return as is
          return executeGraphql(info, (query) => Type.executor!.resolve(result, query));
        };
      },
    },
  );
}

/**
 * Class decorator for root Query resolver.
 * Returns Proxy that creates new instance per request.
 *
 * @example
 * ```typescript
 * @ApolloQuery
 * class QueryResolver extends BaseType<{}, {}, Context> {
 *   projectQuery() {
 *     return new ProjectQueryResolver({}, this.ctx);
 *   }
 * }
 *
 * const resolvers = {
 *   Query: QueryResolver
 * };
 * ```
 */
export function ApolloQuery<T extends BaseTypeClass>(Target: T): T {
  return createResolverProxy(Target) as unknown as T;
}

/**
 * Class decorator for root Mutation resolver.
 * Same as ApolloQuery - provided for semantic clarity.
 */
export const ApolloMutation = ApolloQuery;
