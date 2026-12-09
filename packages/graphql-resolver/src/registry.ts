import { BaseType } from "./baseType.js";
import { constructResolver } from "./construction.js";
import { markResolverFactoryFailure } from "./preloadFailure.js";
import type { TypeClass, TypeContext, TypeValue } from "./types.js";

/** Selects a resolver class from the factory value and request context. */
export interface DynamicResolverLoader<TContext extends object, T extends TypeClass = TypeClass> {
  readonly load: (value: TypeValue<T>, ctx: TContext) => Promise<T>;
}

/** Declares a polymorphic resolver factory without caching one class for the whole key. */
export function createDynamicResolverLoader<TContext extends object, T extends TypeClass>(
  load: DynamicResolverLoader<TContext, T>["load"],
): DynamicResolverLoader<TContext, T> {
  return Object.freeze({ load });
}

/** Resolver classes keyed by the factory method exposed by the registry. */
export type ResolverDefinitions<TContext extends object = object> = Record<
  string,
  TypeClass | DynamicResolverLoader<TContext>
>;

/** Resolver factories keyed by a resolver definition map. */
export type ResolverRegistry<TDefinitions> = {
  // Factories intentionally stay loose to avoid recursively resolving resolver
  // constructors through their registry-aware base classes.
  readonly [TKey in keyof TDefinitions]: (value?: any) => Promise<any>;
};

/** Request-scoped registry accessor. */
export type ResolverRegistryAccessor<
  TContext extends object,
  TDefinitions extends ResolverDefinitions<TContext>,
> = (ctx: TContext) => ResolverRegistry<TDefinitions>;

/**
 * Creates a typed, request-scoped resolver registry.
 *
 * Resolver classes are imported statically by the registry definition. Each call
 * creates a frozen facade bound to the supplied context, while resolver instances
 * are always created anew with that context.
 *
 * @example
 * ```ts
 * import { SectionResolver } from "./SectionResolver.js";
 * import { TaskResolver } from "./TaskResolver.js";
 *
 * const getResolverRegistry = createResolverRegistry<ServiceContext>()({
 *   task: TaskResolver,
 *   section: SectionResolver,
 * });
 *
 * const registry = getResolverRegistry(ctx);
 * const task = await registry.task(taskId);
 *
 * class TaskResolver extends BaseType<
 *   string,
 *   Task,
 *   ServiceContext,
 *   ReturnType<typeof getResolverRegistry>
 * > {
 *   async assignee() {
 *     const assigneeId = await this.$get("assigneeId");
 *     return this.resolvers.assignee(assigneeId);
 *   }
 * }
 * ```
 */
export function createResolverRegistry<TContext extends object>() {
  return (
    definitions: ResolverDefinitions<TContext>,
  ): ResolverRegistryAccessor<TContext, ResolverDefinitions<TContext>> => {
    type Registry = ResolverRegistry<ResolverDefinitions<TContext>>;

    const getRegistry = (ctx: TContext): Registry => {
      const registry = Object.create(null) as Registry;

      for (const key of Object.keys(definitions)) {
        Object.defineProperty(registry, key, {
          configurable: false,
          enumerable: true,
          value: async (value: any) => {
            const definition = definitions[key];
            let Type: TypeClass;
            if (typeof definition === "function") {
              Type = definition;
            } else {
              try {
                Type = await definition.load(value, ctx);
              } catch (error) {
                // Keep dynamic-selection failures distinct from the current
                // resolver's own lazy $preload() failure.
                throw markResolverFactoryFailure(error);
              }
            }
            if (!(Type.prototype instanceof BaseType)) {
              throw new TypeError(`Resolver registry entry "${String(key)}" must extend BaseType.`);
            }
            return constructResolver(Type, value, ctx as TypeContext<typeof Type>, registry);
          },
          writable: false,
        });
      }

      Object.freeze(registry);
      return registry;
    };

    return getRegistry;
  };
}
