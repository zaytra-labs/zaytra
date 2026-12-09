import dayjs from "dayjs";
import { checkWhereLimits, formatWhereLimitViolation } from "@zaytra/drizzle-query/limits";
import { FilterOperator, FilterType } from "../core/types";
import type { FilterScalar, IResolvedFilter } from "../core/types";
import { getFilterValues, getFirstFilterValue } from "../core/filter-value";
import { isRelativeDatePreset, relativeDatePresets } from "../core/relative-date-presets";
import {
  FilterExpressionError,
  buildFilterExpr,
  compileFilterExpr,
  parseFilterPath,
} from "../core/expression";
import type { FilterExprEntry, FilterNode, LeafCondition, NodeCondition } from "../core/expression";

/**
 * Converts a filter into an expression node. `null` skips the filter, `undefined` passes it to
 * the default handling (`createDefaultFilterNode`).
 */
export type FilterTransformer = (filter: IResolvedFilter) => FilterNode | null | undefined;

type GraphqlDateTimeFilter = Partial<Record<"_eq" | "_gt" | "_gte" | "_lt" | "_lte", string>>;

/** Positive operator for a negative one: negation is built via `not` rather than `_neq`. */
const positiveOperators: Partial<Record<FilterOperator, FilterOperator>> = {
  [FilterOperator.NotEq]: FilterOperator.Eq,
  [FilterOperator.NotIn]: FilterOperator.In,
  [FilterOperator.NotLike]: FilterOperator.Like,
  [FilterOperator.NotILike]: FilterOperator.ILike,
  [FilterOperator.NotStartsWith]: FilterOperator.StartsWith,
  [FilterOperator.NotEndsWith]: FilterOperator.EndsWith,
  [FilterOperator.IsNot]: FilterOperator.Is,
};

const comparisonOperators: Partial<Record<FilterOperator, string>> = {
  [FilterOperator.Eq]: "_eq",
  [FilterOperator.Is]: "_eq",
  [FilterOperator.Gt]: "_gt",
  [FilterOperator.Gte]: "_gte",
  [FilterOperator.Lt]: "_lt",
  [FilterOperator.Lte]: "_lte",
};

const textOperators: Partial<Record<FilterOperator, string>> = {
  [FilterOperator.Eq]: "_eq",
  [FilterOperator.Is]: "_eq",
  [FilterOperator.Like]: "_contains",
  [FilterOperator.ILike]: "_containsi",
  [FilterOperator.StartsWith]: "_startsWithi",
  [FilterOperator.EndsWith]: "_endsWithi",
};

const TEXT_TYPES = new Set([FilterType.String, FilterType.Translatable, FilterType.Locale]);
const NUMERIC_TYPES = new Set([FilterType.Number, FilterType.Integer]);

function toFiniteNumber(value: FilterScalar | undefined): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function buildGraphqlDateTimeFilter(
  filter: Pick<IResolvedFilter, "operator" | "value">,
): GraphqlDateTimeFilter | null {
  const value = getFirstFilterValue(filter);
  if (isRelativeDatePreset(value)) {
    const date = dayjs().subtract(relativeDatePresets[value].hours, "hour").toISOString();
    const gqlOperator = comparisonOperators[filter.operator];
    return gqlOperator ? { [gqlOperator]: date } : null;
  }
  if (typeof value !== "string") {
    return null;
  }
  const date = dayjs(value);
  if (!date.isValid()) {
    return null;
  }
  const start = date.startOf("day").toISOString();
  const nextDay = date.startOf("day").add(1, "day").toISOString();
  switch (filter.operator) {
    case FilterOperator.Gt:
      return { _gte: nextDay };
    case FilterOperator.Gte:
      return { _gte: start };
    case FilterOperator.Lt:
      return { _lt: start };
    case FilterOperator.Lte:
      return { _lt: nextDay };
    case FilterOperator.Eq:
      return { _gte: start, _lt: nextDay };
    default:
      return null;
  }
}

/** Node at the filter schema's `payloadKey` path with a ready condition. */
export function createFilterNode(
  filter: Pick<IResolvedFilter, "schema">,
  condition: NodeCondition,
  options: { not?: boolean } = {},
): FilterNode {
  return {
    ...parseFilterPath(filter.schema.payloadKey),
    condition,
    ...(options.not ? { not: true } : {}),
  };
}

function scalarCondition(
  filter: IResolvedFilter,
  operator: FilterOperator,
  values: FilterScalar[],
): LeafCondition | null {
  const { type } = filter.schema;
  const isList = operator === FilterOperator.In;
  if (type === FilterType.Date) {
    return buildGraphqlDateTimeFilter({ operator, value: values });
  }
  if (NUMERIC_TYPES.has(type)) {
    const numbers = values.map(toFiniteNumber);
    if (numbers.some((value) => value === null)) {
      return null;
    }
    if (type === FilterType.Integer && numbers.some((value) => !Number.isInteger(value))) {
      // The API's Int filters do not accept fractional values (for example, from a manually edited link).
      throw new FilterExpressionError("value", "Integer filter value must be whole", filter.id);
    }
    const gqlOperator = isList ? "_in" : comparisonOperators[operator];
    return gqlOperator ? { [gqlOperator]: isList ? numbers : numbers[0] } : null;
  }
  if (type === FilterType.Boolean) {
    const value = values[0];
    return typeof value === "boolean" && comparisonOperators[operator] === "_eq"
      ? { _eq: value }
      : null;
  }
  if (isList) {
    return { _in: values };
  }
  if (TEXT_TYPES.has(type) && !filter.schema.options?.length) {
    // Text is compared without leading and trailing spaces; text empty after trimming is skipped.
    const text = String(values[0]).trim();
    const gqlOperator = textOperators[operator];
    return text && gqlOperator ? { [gqlOperator]: text } : null;
  }
  const gqlOperator = comparisonOperators[operator];
  return gqlOperator ? { [gqlOperator]: values[0] } : null;
}

function relationNode(filter: IResolvedFilter): FilterNode | null {
  const { relation } = filter.schema;
  const { scope, path } = parseFilterPath(filter.schema.payloadKey);
  const ids = getFilterValues(filter).filter((value): value is string => typeof value === "string");
  const { operator } = filter;
  if (relation?.kind === "many") {
    const rel = scope.at(-1);
    if (!rel) {
      throw new Error(`List relation filter "${filter.schema.payloadKey}" requires _some`);
    }
    const membership = relation.mode === "membership" ? { membership: true } : {};
    switch (operator) {
      case FilterOperator.In:
        return ids.length > 0 ? { scope, path, condition: { _in: ids }, ...membership } : null;
      case FilterOperator.NotIn:
        return ids.length > 0 ? { scope, negated: rel, path, condition: { _in: ids } } : null;
      case FilterOperator.Exists:
        return { scope, path: [], ...membership };
      case FilterOperator.NotExists:
        return { scope, negated: rel, path: [] };
      default:
        return null;
    }
  }
  // Single relation: negation is built from the positive predicate rather than via `_notIn`.
  switch (operator) {
    case FilterOperator.In:
    case FilterOperator.NotIn:
      return ids.length > 0
        ? {
            scope,
            path,
            condition: { _in: ids },
            ...(operator === FilterOperator.NotIn ? { not: true } : {}),
          }
        : null;
    case FilterOperator.Exists:
      return { scope, path, condition: { _isNot: null } };
    case FilterOperator.NotExists:
      return { scope, path, condition: { _is: null } };
    default:
      return null;
  }
}

/**
 * Default conversion of a filter into a node by schema type and operator. Negative operators
 * are built as `not` of the positive condition, so they include `NULL` values.
 */
export function createDefaultFilterNode(filter: IResolvedFilter): FilterNode | null {
  if (filter.schema.relation) {
    return relationNode(filter);
  }
  const values = getFilterValues(filter);
  if (values.length === 0) {
    return null;
  }
  const positive = positiveOperators[filter.operator] ?? filter.operator;
  const condition = scalarCondition(filter, positive, values);
  if (condition === null) {
    return null;
  }
  return createFilterNode(filter, condition, { not: positive !== filter.operator });
}

/**
 * Prefix search over several values (for example, `image` matches `image/png`). The values
 * are combined via `_or` inside the field condition.
 */
export function createStartsWithTransformer(): FilterTransformer {
  return (filter) => {
    const conditions = getFilterValues(filter).map((value) => ({ _startsWithi: String(value) }));
    if (conditions.length === 0) {
      return null;
    }
    const condition = conditions.length === 1 ? conditions[0] : { _or: conditions };
    return createFilterNode(filter, condition, {
      not: filter.operator === FilterOperator.NotIn,
    });
  };
}

export interface BuildFilterWhereOptions<TWhereInput extends object> {
  transformers?: Record<string, FilterTransformer>;
  /** Search, picker context restrictions and server conditions: added via AND as is. */
  conditions?: Partial<TWhereInput>[];
  /** Search that takes part in the filter expression. */
  searchCondition?: Partial<TWhereInput>;
  /** Position of the search among filters; after them by default. */
  searchPosition?: number;
  /** Connective of the search with the previous element of the expression. */
  searchLink?: "and" | "or";
  /**
   * The list API supports `_and`, `_or` and `_not`. Without this support connectives are ignored, and filters,
   * search and additional conditions are merged into one flat object; a repeated field and negation
   * produce a `logical` error. Defaults to `true`.
   */
  logicalOperators?: boolean;
}

const LOGICAL_KEYS = new Set(["_and", "_or", "_not"]);

/**
 * Flat condition for an API without logical operators: the parts are merged by field, `_and`
 * is expanded. Such an API cannot express a repeated field, `_or` or `_not`.
 */
function mergeFlat(parts: object[]): object {
  const result: Record<string, unknown> = {};
  const visit = (part: object) => {
    for (const [key, value] of Object.entries(part)) {
      if (key === "_and" && Array.isArray(value)) {
        value.forEach((item: object) => visit(item));
        continue;
      }
      if (LOGICAL_KEYS.has(key) || key in result) {
        throw new FilterExpressionError(
          "logical",
          `Filter cannot be expressed without logical operators: "${key}"`,
        );
      }
      result[key] = value;
    }
  };
  parts.forEach(visit);
  return result;
}

export type FilterWhereResult<TWhereInput> =
  | { where: TWhereInput | undefined; error: null }
  | { where: undefined; error: FilterExpressionError };

function toNode(
  filter: IResolvedFilter,
  transformers: Record<string, FilterTransformer>,
): FilterNode | null {
  const transformed = transformers[filter.schema.payloadKey]?.(filter);
  return transformed === undefined ? createDefaultFilterNode(filter) : transformed;
}

/**
 * Builds `where` from filters with connectives. Non-removable filters and additional conditions
 * are combined with the expression via a top-level `_and` and do not take part in building it. The resulting `where`
 * is checked against the server limits.
 */
export function buildFilterWhere<TWhereInput extends object>(
  filters: IResolvedFilter[],
  {
    transformers = {},
    conditions = [],
    searchCondition,
    searchPosition = filters.length,
    searchLink = "and",
    logicalOperators = true,
  }: BuildFilterWhereOptions<TWhereInput> = {},
): FilterWhereResult<TWhereInput> {
  try {
    const entries: FilterExprEntry[] = [];
    const fixed: object[] = [];
    const addSearch = () => {
      if (searchCondition) {
        entries.push({
          condition: searchCondition as Record<string, unknown>,
          link: logicalOperators ? searchLink : "and",
        });
      }
    };
    for (const [index, filter] of filters.entries()) {
      if (index === searchPosition) {
        addSearch();
      }
      const node = toNode(filter, transformers);
      if (!node) {
        continue;
      }
      if (filter.schema.fixed) {
        fixed.push(compileFilterExpr({ kind: "token", node }));
      } else {
        entries.push({ node, link: logicalOperators ? filter.link : "and" });
      }
    }
    if (searchPosition >= filters.length) {
      addSearch();
    }
    const expr = buildFilterExpr(entries);
    const parts = [...(expr ? [compileFilterExpr(expr)] : []), ...fixed, ...conditions];
    const where = (
      parts.length === 0
        ? undefined
        : !logicalOperators
          ? mergeFlat(parts)
          : parts.length === 1
            ? parts[0]
            : { _and: parts }
    ) as TWhereInput | undefined;
    const violation = where ? checkWhereLimits(where) : null;
    if (violation) {
      throw new FilterExpressionError("limit", formatWhereLimitViolation(violation));
    }
    return { where, error: null };
  } catch (error) {
    if (error instanceof FilterExpressionError) {
      return { where: undefined, error };
    }
    throw error;
  }
}
