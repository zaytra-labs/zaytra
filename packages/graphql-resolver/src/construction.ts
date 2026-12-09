import type { TypeClass, TypeContext, TypeValue } from "./types.js";

const resolverConstructionToken = Symbol("@zaytra/graphql-resolver/registry");

interface ResolverConstruction {
  readonly token: typeof resolverConstructionToken;
  readonly registry?: object;
}

export function assertResolverConstruction(value: unknown): object | undefined {
  if (
    typeof value !== "object" ||
    value === null ||
    (value as Partial<ResolverConstruction>).token !== resolverConstructionToken
  ) {
    throw new Error("Resolver instances must be created through createResolverRegistry().");
  }

  return (value as ResolverConstruction).registry;
}

/** Package-internal resolver construction entry point. */
export function constructResolver<T extends TypeClass>(
  Type: T,
  value: TypeValue<T>,
  ctx: TypeContext<T>,
  registry?: object,
): InstanceType<T> {
  const construction: ResolverConstruction = { token: resolverConstructionToken, registry };
  return Reflect.construct(Type, [value, ctx, construction]) as InstanceType<T>;
}

type ResolverTypeWithRegistry<T extends TypeClass> = T & {
  resolverRegistry?: (ctx: TypeContext<T>) => object;
};

/** Explicitly binds a resolver tree base class to its request-scoped registry accessor. */
export function bindResolverRegistry<TContext extends object>(
  ResolverBase: object,
  getRegistry: (ctx: TContext) => object,
): void {
  (ResolverBase as { resolverRegistry?: (ctx: TContext) => object }).resolverRegistry = getRegistry;
}

/** Package-internal construction entry point for GraphQL composition boundaries. */
export function constructResolverWithRegistry<T extends TypeClass>(
  Type: T,
  value: TypeValue<T>,
  ctx: TypeContext<T>,
): InstanceType<T> {
  const TypeWithRegistry = Type as ResolverTypeWithRegistry<T>;
  return constructResolver(Type, value, ctx, TypeWithRegistry.resolverRegistry?.(ctx));
}
