import type { GraphQLResolveInfo } from "graphql";
import { parseResolveInfo, ResolveTree, FieldsByTypeName } from "graphql-parse-resolve-info";
import type { Executor } from "../executor.js";
import type { ArgsForField, QueryArgs, ResolverKeys, TypeClass, TypeContext } from "../types.js";
import {
  executeGraphqlQuery,
  markGraphqlQueryArgs,
  type GraphqlQueryBranch,
} from "../graphqlResult.js";

/**
 * Converts parsed resolve info fields to QueryArgs format.
 * Supports aliases: keys are aliases, fieldName contains the actual method name.
 */
function convertToQueryArgs(fieldsByTypeName: FieldsByTypeName): QueryArgs {
  const fields: string[] = [];
  const populate: Record<string, QueryArgs> = {};

  // Merge fields from all types (handles interface/union types)
  const allFields: Record<string, ResolveTree> = {};
  for (const typeFields of Object.values(fieldsByTypeName)) {
    Object.assign(allFields, typeFields);
  }

  for (const [alias, field] of Object.entries(allFields)) {
    // Skip introspection fields
    if (alias.startsWith("__")) {
      continue;
    }

    const hasChildren = Object.keys(field.fieldsByTypeName).length > 0;
    const hasArgs = Object.keys(field.args).length > 0;
    const isAlias = alias !== field.name;

    if (hasChildren || hasArgs || isAlias) {
      // Relation field or field with args
      populate[alias] = markGraphqlQueryArgs({
        fieldName: isAlias ? field.name : undefined,
        args: hasArgs ? field.args : undefined,
        ...convertToQueryArgs(field.fieldsByTypeName),
      });
    } else {
      // Scalar field
      fields.push(alias);
    }
  }

  return markGraphqlQueryArgs({
    fields: fields.length > 0 ? fields : undefined,
    populate: Object.keys(populate).length > 0 ? populate : undefined,
  });
}

/**
 * Parses GraphQL resolve info into QueryArgs format.
 *
 * @param info - GraphQL resolve info from resolver
 * @param fieldName - Optional field name to extract sub-fields from (e.g., "team", "task").
 *                    If not provided, returns top-level fields.
 * @returns QueryArgs that can be passed to executor
 *
 * @example
 * ```ts
 * // BaseType.load handles parsed GraphQL branches transparently:
 * const teamFields = parseGraphqlInfo(info, "team");
 * await TeamView.load(teamId, teamFields, ctx);
 *
 * // Direct Executor usage stays GraphQL-independent; use the explicit boundary helper:
 * await executeGraphql(info, (query) => executor.load(taskResolver, query));
 * ```
 */
export function parseGraphqlInfo(info: GraphQLResolveInfo, fieldName?: string): QueryArgs {
  const parsed = parseResolveInfo(info);
  if (!parsed) {
    return markGraphqlQueryArgs({});
  }

  const resolveTree = parsed as ResolveTree;

  // If fieldName provided, extract that field's children
  if (fieldName) {
    const matchingFields: GraphqlQueryBranch[] = [];

    for (const fields of Object.values(resolveTree.fieldsByTypeName)) {
      for (const [responseKey, field] of Object.entries(fields)) {
        if (field.name === fieldName) {
          matchingFields.push({
            responseKey,
            query: convertToQueryArgs(field.fieldsByTypeName),
          });
        }
      }
    }

    if (matchingFields.length === 1) {
      return matchingFields[0].query;
    }

    if (matchingFields.length > 1) {
      return markGraphqlQueryArgs({}, matchingFields);
    }

    return markGraphqlQueryArgs({});
  }

  // Otherwise return top-level fields
  return convertToQueryArgs(resolveTree.fieldsByTypeName);
}

/**
 * Executes a resolver operation at the GraphQL boundary.
 *
 * The executor callback receives neutral QueryArgs and may use any Executor API. Its raw result is
 * adapted exactly once for GraphQL's default field resolver after execution completes.
 */
export async function executeGraphql<TResult>(
  info: GraphQLResolveInfo,
  execute: (query: QueryArgs) => TResult | Promise<TResult>,
  fieldName?: string,
): Promise<TResult> {
  const query = parseGraphqlInfo(info, fieldName);
  return executeGraphqlQuery(query, (branchQuery) => execute(branchQuery ?? {}));
}

type ExecutableTypeClass<T extends TypeClass> = T & {
  executor?: Executor<TypeContext<T>>;
  name: string;
};

/**
 * Adapts one class-based resolver method to an Apollo object-field resolver.
 *
 * Federation entity fields use this adapter when they must execute at the field boundary rather
 * than eagerly inside `__resolveReference`. The parent must be a resolver instance created by the
 * request-scoped registry. Execution still goes through the type executor, preserving middleware,
 * recursive projection, aliases, and field-local GraphQL error paths.
 */
export function createApolloFieldResolver<
  T extends TypeClass,
  K extends Extract<ResolverKeys<T>, string>,
>(Type: ExecutableTypeClass<T>, fieldName: K) {
  return async (
    parent: InstanceType<T>,
    args: ArgsForField<T, K>,
    _ctx: TypeContext<T>,
    info: GraphQLResolveInfo,
  ): Promise<unknown> => {
    if (!(parent instanceof Type)) {
      throw new TypeError(`${Type.name}.${fieldName} requires a matching resolver instance parent`);
    }
    if (!Type.executor) {
      throw new TypeError(`${Type.name} must have a static executor`);
    }
    const executor = Type.executor;

    return executeGraphql(info, async (fieldQuery) => {
      const result = await executor.resolve(parent, {
        populate: {
          [fieldName]: {
            ...fieldQuery,
            args,
            fieldName,
          },
        },
      });
      return (result as Record<string, unknown> | null)?.[fieldName] ?? null;
    });
  };
}
