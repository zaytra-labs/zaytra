import type { Executor } from "./executor.js";
import { assertResolverConstruction, constructResolverWithRegistry } from "./construction.js";
import { markPreloadFailure } from "./preloadFailure.js";
import type { QueryArgs, TypeClass, TypeContext, TypeResult } from "./types.js";
import { executeGraphqlQuery } from "./graphqlResult.js";

/**
 * Abstract base class for type definitions.
 * Provides convenience methods for loading data and props.
 *
 * @template TProps - The type of the input props passed to the constructor
 * @template TData - The type of the loaded data entity (defaults to TProps)
 * @template TContext - The type of the context object (defaults to unknown)
 * @template TRegistry - The resolver registry available through `this.resolvers`
 */
export abstract class BaseType<
  TProps,
  TData = TProps,
  TContext = unknown,
  TRegistry extends object = Record<string, never>,
> {
  /**
   * Optional executor with middleware. Set this in subclass to enable middleware.
   *
   * @example
   * ```typescript
   * class BaseResolver extends BaseType {
   *   static executor = createExecutor({ middleware: [authMiddleware] });
   * }
   * ```
   */
  static executor?: Executor<unknown>;

  /**
   * Static method to load and resolve a value through the executor.
   * Uses static `executor` if defined, otherwise creates a plain executor.
   *
   * @param props - The props to resolve
   * @param query - Optional QueryArgs (use parseGraphqlInfo to convert from GraphQL info)
   * @param ctx - Context object to pass to type instances
   */
  static async load<T extends TypeClass, TResult = TypeResult<T>>(
    this: T & { executor?: Executor<TypeContext<T>> },
    value: ConstructorParameters<T>[0],
    query: QueryArgs | undefined,
    ctx: TypeContext<T>,
  ): Promise<TResult | null> {
    return executeGraphqlQuery(query, async (branchQuery) => {
      const instance = constructResolverWithRegistry(this, value, ctx) as unknown as BaseType<
        unknown,
        unknown,
        TypeContext<T>
      >;
      if (this.executor) {
        return this.executor.load(instance, branchQuery) as Promise<TResult | null>;
      }
      const { load } = await import("./executor.js");
      return load(instance, branchQuery) as Promise<TResult | null>;
    });
  }

  /**
   * Static method to load and resolve multiple values through the executor.
   * Uses static `executor` if defined, otherwise creates a plain executor.
   *
   * @param values - The values to resolve
   * @param query - Optional QueryArgs (use parseGraphqlInfo to convert from GraphQL info)
   * @param ctx - Context object to pass to type instances
   */
  static async loadMany<T extends TypeClass, TResult = TypeResult<T>>(
    this: T & { executor?: Executor<TypeContext<T>> },
    values: ConstructorParameters<T>[0][],
    query: QueryArgs | undefined,
    ctx: TypeContext<T>,
  ): Promise<(TResult | null)[]> {
    return executeGraphqlQuery(query, async (branchQuery) => {
      const instances = values.map(
        (value) =>
          constructResolverWithRegistry(this, value, ctx) as unknown as BaseType<
            unknown,
            unknown,
            TypeContext<T>
          >,
      );
      if (this.executor) {
        return this.executor.loadMany(instances, branchQuery) as Promise<(TResult | null)[]>;
      }
      const { loadMany } = await import("./executor.js");
      return loadMany(instances, branchQuery) as Promise<(TResult | null)[]>;
    });
  }

  private _dataPromise: Promise<TData> | null = null;
  private _ctx?: TContext;
  private _props: TProps;
  private _resolverRegistry?: TRegistry;

  constructor(props: TProps, ctx?: TContext, constructionToken?: unknown) {
    this._resolverRegistry = assertResolverConstruction(constructionToken) as TRegistry | undefined;
    this._props = props;
    this._ctx = ctx;
  }

  get $ctx(): TContext {
    return this._ctx as TContext;
  }

  get $props(): TProps {
    return this._props;
  }

  /**
   * Registry bound to this resolver instance and request context.
   * Resolver instances created outside `createResolverRegistry()` cannot access it.
   */
  protected get resolvers(): TRegistry {
    if (!this._resolverRegistry) {
      throw new Error("Resolver registry is unavailable for this resolver instance.");
    }
    return this._resolverRegistry;
  }

  /**
   * Optional hook to preload entity data before field resolution.
   * When declared on a subclass, the executor always calls it before resolving
   * any fields and caches the result for `this.$data` and `this.$get()`.
   *
   * @returns The loaded data entity
   */
  protected $preload?(): TData | Promise<TData>;

  /**
   * Gets the preloaded data.
   * Calls `$preload()` on first access if not yet started, and returns the cached promise.
   * Use with await: `const d = await this.$data;`
   */
  protected get $data(): Promise<TData> {
    if (!this._dataPromise) {
      this._dataPromise = Promise.resolve()
        .then(() => {
          if (typeof this.$preload !== "function") {
            throw new Error("not implemented");
          }
          return this.$preload();
        })
        .catch((error) => {
          throw markPreloadFailure(error);
        });
    }
    return this._dataPromise;
  }

  /**
   * Convenience accessor for loaded data properties.
   * Uses `$data` under the hood.
   *
   * @param key - The property key to access from loaded data
   * @returns The property value from loaded data
   */
  protected async $get<K extends keyof TData>(key: K): Promise<TData[K]> {
    const data = await this.$data;
    return data[key];
  }
}
