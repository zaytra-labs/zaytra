import type { GraphQLFieldResolver } from "graphql";
import { constructResolverWithRegistry } from "../construction.js";
import type { Executor } from "../executor.js";
import { executeGraphql } from "../utils/graphqlArgsParser.js";
import type { ResolverKeys, TypeClass, TypeContext, TypeValue } from "../types.js";
import { isRawResolverMethod } from "./Raw.js";

/** Only explicitly named public methods become Apollo root fields. */
export function ApolloQuery<T extends TypeClass, K extends Extract<ResolverKeys<T>, string>>(
  Type: T & { executor?: Executor<TypeContext<T>> },
  ...fields: K[]
): Record<K, GraphQLFieldResolver<unknown, TypeContext<T>>> {
  const executor = Type.executor;
  if (!executor) {
    throw new TypeError(Type.name + " must have a static executor");
  }
  const resolvers = Object.create(null) as Record<K, GraphQLFieldResolver<unknown, TypeContext<T>>>;
  for (const field of fields) {
    if (
      Object.prototype.hasOwnProperty.call(resolvers, field) ||
      typeof Type.prototype[field] !== "function" ||
      field.startsWith("$") ||
      field === "constructor" ||
      field in Object.prototype
    ) {
      throw new TypeError("Invalid or duplicate root method: " + Type.name + "." + field);
    }
    resolvers[field] = (_parent, args, ctx, info) => {
      const owner = constructResolverWithRegistry(Type, {} as TypeValue<T>, ctx);
      const raw = isRawResolverMethod(owner, field);
      // Apollo completes @Raw results directly, including opaque JSON and nested aliases.
      if (raw) {
        return executor.resolveRoot(owner, field, args, ctx);
      }
      return executeGraphql(info, (selection) =>
        executor.resolveRoot(owner, field, args, ctx, selection),
      );
    };
  }
  return resolvers;
}

export const ApolloMutation = ApolloQuery;
