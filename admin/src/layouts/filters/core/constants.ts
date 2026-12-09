import { FilterOperator, IFilterOption } from "./types";

/**
 * Operator presets for different filter types
 */

/** Operators for number fields */
export const numberOperators: FilterOperator[] = [
  FilterOperator.Eq,
  FilterOperator.Gt,
  FilterOperator.Gte,
  FilterOperator.Lt,
  FilterOperator.Lte,
];

/** Operators for string fields */
export const stringOperators: FilterOperator[] = [
  FilterOperator.ILike,
  FilterOperator.Eq,
  FilterOperator.NotEq,
  FilterOperator.NotILike,
  FilterOperator.StartsWith,
  FilterOperator.NotStartsWith,
  FilterOperator.EndsWith,
  FilterOperator.NotEndsWith,
];

/** Operators for date fields */
export const dateOperators: FilterOperator[] = [
  FilterOperator.Gt,
  FilterOperator.Gte,
  FilterOperator.Lt,
  FilterOperator.Lte,
  FilterOperator.Eq,
];

/** Operators for enum/constant fields */
export const enumOperators: FilterOperator[] = [FilterOperator.In];

/** Operators for boolean fields */
export const booleanOperators: FilterOperator[] = [FilterOperator.Is, FilterOperator.IsNot];

/** Operators for translatable fields (same as string) */
export const translatableOperators: FilterOperator[] = stringOperators;

/** Operators for locale fields */
export const localeOperators: FilterOperator[] = [FilterOperator.Is];

/**
 * Boolean filter options
 */
export const booleanOptions: IFilterOption[] = [
  {
    label: "admin.core.filters.core.constants.true",
    value: true,
  },
  {
    label: "admin.core.filters.core.constants.false",
    value: false,
  },
];

/**
 * Null filter options
 */
export const nullOptions: IFilterOption[] = [
  {
    label: "admin.core.filters.core.constants.null",
    value: null,
  },
  {
    label: "admin.core.filters.core.constants.notNull",
    value: "NOT_NULL",
  },
];
