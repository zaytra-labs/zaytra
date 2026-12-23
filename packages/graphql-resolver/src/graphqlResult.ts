import type { GraphQLResolveInfo } from "graphql";
import type { QueryArgs } from "./types.js";

const GRAPHQL_QUERY_ARGS = Symbol("@zaytra/graphql-resolver/graphql-query-args");
const GRAPHQL_QUERY_BRANCHES = Symbol("@zaytra/graphql-resolver/graphql-query-branches");

export type GraphqlQueryBranch = {
  responseKey: string;
  query: QueryArgs;
};

type GraphqlQueryArgs = QueryArgs & {
  [GRAPHQL_QUERY_ARGS]?: true;
  [GRAPHQL_QUERY_BRANCHES]?: GraphqlQueryBranch[];
};

export function markGraphqlQueryArgs<T extends QueryArgs>(
  query: T,
  branches?: GraphqlQueryBranch[],
): T {
  if (!Object.prototype.hasOwnProperty.call(query, GRAPHQL_QUERY_ARGS)) {
    Object.defineProperty(query, GRAPHQL_QUERY_ARGS, {
      configurable: false,
      enumerable: false,
      value: true,
      writable: false,
    });
  }

  if (branches) {
    Object.defineProperty(query, GRAPHQL_QUERY_BRANCHES, {
      configurable: false,
      enumerable: false,
      value: branches,
      writable: false,
    });
  }

  return query;
}

export function isGraphqlQueryArgs(query: QueryArgs | undefined): query is GraphqlQueryArgs {
  return (query as GraphqlQueryArgs | undefined)?.[GRAPHQL_QUERY_ARGS] === true;
}

export function getGraphqlQueryBranches(query: QueryArgs | undefined): GraphqlQueryBranch[] {
  return (query as GraphqlQueryArgs | undefined)?.[GRAPHQL_QUERY_BRANCHES] ?? [];
}

type AliasDispatcher = (args: unknown, context: unknown, info: GraphQLResolveInfo) => unknown;

export async function executeGraphqlQuery<TResult>(
  query: QueryArgs | undefined,
  execute: (query: QueryArgs | undefined) => TResult | Promise<TResult>,
): Promise<TResult> {
  const branches = getGraphqlQueryBranches(query);

  if (branches.length === 0) {
    const result = await execute(query);
    return adaptResultForGraphql(result, query);
  }

  const branchResults = new Map<string, unknown>();
  await Promise.all(
    branches.map(async (branch) => {
      const result = await execute(branch.query);
      branchResults.set(branch.responseKey, adaptResultForGraphql(result, branch.query));
    }),
  );

  const dispatcher: AliasDispatcher = (_args, _context, info) => {
    const responseKey = info.path.key;
    return typeof responseKey === "string" ? branchResults.get(responseKey) : undefined;
  };

  return dispatcher as TResult;
}

/**
 * Executor results use GraphQL response keys, while GraphQL's default field resolver reads the
 * schema field name. When a parsed GraphQL query contains aliases, expose a non-enumerable
 * dispatcher under the schema field name. The default resolver invokes it with `info`, allowing
 * multiple aliases of one field (including different arguments) to coexist in one source object.
 */
export function adaptResultForGraphql<T>(value: T, query: QueryArgs | undefined): T {
  if (!isGraphqlQueryArgs(query)) {
    return value;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      adaptResultForGraphql(item, query);
    }
    return value;
  }

  if (value === null || typeof value !== "object" || value instanceof Date) {
    return value;
  }

  const result = value as Record<string, unknown>;
  if (!query?.populate) {
    return value;
  }

  for (const [responseKey, fieldQuery] of Object.entries(query.populate)) {
    adaptResultForGraphql(result[responseKey], fieldQuery);
  }

  const aliasesByField = new Map<string, Map<string, unknown>>();

  for (const [responseKey, fieldQuery] of Object.entries(query.populate)) {
    const fieldName = fieldQuery.fieldName ?? responseKey;
    if (fieldName === responseKey) {
      continue;
    }

    let responseValues = aliasesByField.get(fieldName);
    if (!responseValues) {
      responseValues = new Map<string, unknown>();
      aliasesByField.set(fieldName, responseValues);

      if (Object.prototype.hasOwnProperty.call(result, fieldName)) {
        responseValues.set(fieldName, result[fieldName]);
      }
    }

    responseValues.set(responseKey, result[responseKey]);
  }

  for (const [fieldName, responseValues] of aliasesByField) {
    const dispatcher: AliasDispatcher = (_args, _context, info) => {
      const responseKey = info.path.key;
      return typeof responseKey === "string" && responseValues.has(responseKey)
        ? responseValues.get(responseKey)
        : responseValues.get(fieldName);
    };

    Object.defineProperty(result, fieldName, {
      configurable: true,
      enumerable: Object.prototype.propertyIsEnumerable.call(result, fieldName),
      value: dispatcher,
      writable: false,
    });
  }

  return value;
}
