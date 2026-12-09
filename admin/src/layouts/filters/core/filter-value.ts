import { booleanOptions } from "./constants";
import { findFilter } from "./find-filter";
import { resolveFilterPath } from "./filter-options";
import { isMultipleValueOperator, isValuelessOperator } from "./operators";
import { relativeDatePresets } from "./relative-date-presets";
import { FilterType } from "./types";
import type {
  FilterOperator,
  FilterScalar,
  IFilterOption,
  IFilterSchema,
  IFilterValue,
  IResolvedFilter,
} from "./types";

let fallbackId = 0;

export function createFilterId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  fallbackId += 1;
  return `filter-${fallbackId}`;
}

/** Value options for choosing from a list: the schema's `options`, or yes/no for Boolean. */
export function getFilterOptions(schema: IFilterSchema): IFilterOption[] | null {
  if (schema.options?.length) {
    return schema.options;
  }
  return schema.type === FilterType.Boolean ? booleanOptions : null;
}

/**
 * Default single-choice value: the first `options` entry, yes/no, or the first
 * relative date period. Multiple choice and other types stay empty.
 */
export function getDefaultFilterValue(
  schema: IFilterSchema,
  operator: FilterOperator,
): FilterScalar[] {
  if (isMultipleValueOperator(operator) || isValuelessOperator(operator)) {
    return [];
  }
  const options = getFilterOptions(schema);
  if (options) {
    return [options[0].value];
  }
  return schema.type === FilterType.Date ? [Object.keys(relativeDatePresets)[0]] : [];
}

/**
 * Value after the operator changes: single choice keeps the first value, and with no value
 * gets the default value.
 */
export function getValueForOperator(
  filter: Pick<IResolvedFilter, "schema" | "value">,
  operator: FilterOperator,
): FilterScalar[] {
  if (isMultipleValueOperator(operator)) {
    return filter.value;
  }
  const values = getFilterValues(filter);
  return values.length ? values.slice(0, 1) : getDefaultFilterValue(filter.schema, operator);
}

/** New filter with the schema's first operator. Single choice gets the first value. */
export function createFilterValue(schema: IFilterSchema, keyPath: string[]): IFilterValue {
  const operator = schema.operators[0];
  return {
    id: createFilterId(),
    keyPath,
    operator,
    value: getDefaultFilterValue(schema, operator),
  };
}

/** Matches filters against the schema; nodes without operators are dropped. */
export function resolveFilters(
  filters: IFilterValue[],
  schema: IFilterSchema[],
): IResolvedFilter[] {
  return filters.flatMap((filter) => {
    const filterSchema = findFilter(filter.keyPath, schema);
    if (!filterSchema?.operators.length) {
      return [];
    }
    const parents = resolveFilterPath(schema, filter.keyPath.slice(0, -1));
    return [{ ...filter, schema: filterSchema, parents }];
  });
}

export function isEmptyFilterScalar(value: FilterScalar | undefined): boolean {
  return value === null || value === undefined || value === "";
}

/** Values without empty elements. */
export function getFilterValues(filter: Pick<IFilterValue, "value">): FilterScalar[] {
  return filter.value.filter((item) => !isEmptyFilterScalar(item));
}

export function getFirstFilterValue(filter: Pick<IFilterValue, "value">): FilterScalar | undefined {
  return getFilterValues(filter)[0];
}

export function isEmptyFilterValue(filter: Pick<IFilterValue, "value">): boolean {
  return getFilterValues(filter).length === 0;
}

/**
 * Connectives are shown only between filters that take part in the expression: non-removable filters
 * are combined with the whole expression via AND.
 */
export function hasFilterLink(
  values: IFilterValue[],
  index: number,
  isFixed: (filter: IFilterValue) => boolean,
): boolean {
  return !isFixed(values[index]) && values.slice(0, index).some((filter) => !isFixed(filter));
}

/** Toggles the filter's connective with the previous one between AND and OR. */
export function toggleFilterLink(values: IFilterValue[], id: string): IFilterValue[] {
  return values.map((filter) => {
    if (filter.id !== id) {
      return filter;
    }
    const { link, ...rest } = filter;
    return link === "or" ? rest : { ...rest, link: "or" };
  });
}

/**
 * Removes a filter together with the connective before it; for the first filter of the expression, the connective after
 * it is removed. Connectives between the other filters do not change.
 */
export function removeFilterValue(
  values: IFilterValue[],
  id: string,
  isFixed: (filter: IFilterValue) => boolean = () => false,
): IFilterValue[] {
  const index = values.findIndex((filter) => filter.id === id);
  if (index < 0) {
    return values;
  }
  const wasFirst = !isFixed(values[index]) && !hasFilterLink(values, index, isFixed);
  const next = values.filter((filter) => filter.id !== id);
  if (!wasFirst) {
    return next;
  }
  const followerIndex = next.findIndex((filter, position) => position >= index && !isFixed(filter));
  const follower = next[followerIndex];
  if (!follower?.link) {
    return next;
  }
  const { link: _link, ...rest } = follower;
  return next.map((filter, position) => (position === followerIndex ? rest : filter));
}
