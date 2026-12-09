import { FilterOperator, FilterType } from "./types";
import type { IFilterRelation, IFilterSchema, IOperatorMeta } from "./types";

export const dateOperatorLabels: Partial<Record<FilterOperator, string>> = {
  [FilterOperator.Gt]: "is after",
  [FilterOperator.Gte]: "is on or after",
  [FilterOperator.Lt]: "is before",
  [FilterOperator.Lte]: "is on or before",
  [FilterOperator.Eq]: "is",
};

/**
 * Operator metadata map
 */
export const operatorsMeta: Record<FilterOperator, IOperatorMeta> = {
  [FilterOperator.Eq]: {
    value: FilterOperator.Eq,
    literal: "=",
  },
  [FilterOperator.NotEq]: {
    value: FilterOperator.NotEq,
    literal: "!=",
  },
  [FilterOperator.Gt]: {
    value: FilterOperator.Gt,
    literal: ">",
  },
  [FilterOperator.Gte]: {
    value: FilterOperator.Gte,
    literal: ">=",
  },
  [FilterOperator.Lt]: {
    value: FilterOperator.Lt,
    literal: "<",
  },
  [FilterOperator.Lte]: {
    value: FilterOperator.Lte,
    literal: "<=",
  },
  [FilterOperator.In]: {
    value: FilterOperator.In,
    literal: "in",
  },
  [FilterOperator.NotIn]: {
    value: FilterOperator.NotIn,
    literal: "not in",
  },
  [FilterOperator.Like]: {
    value: FilterOperator.Like,
    literal: "contains",
  },
  [FilterOperator.NotLike]: {
    value: FilterOperator.NotLike,
    literal: "does not contain",
  },
  [FilterOperator.ILike]: {
    value: FilterOperator.ILike,
    literal: "contains",
  },
  [FilterOperator.NotILike]: {
    value: FilterOperator.NotILike,
    literal: "does not contain",
  },
  [FilterOperator.StartsWith]: {
    value: FilterOperator.StartsWith,
    literal: "starts with",
  },
  [FilterOperator.NotStartsWith]: {
    value: FilterOperator.NotStartsWith,
    literal: "does not start with",
  },
  [FilterOperator.EndsWith]: {
    value: FilterOperator.EndsWith,
    literal: "ends with",
  },
  [FilterOperator.NotEndsWith]: {
    value: FilterOperator.NotEndsWith,
    literal: "does not end with",
  },
  [FilterOperator.Is]: {
    value: FilterOperator.Is,
    literal: "is",
  },
  [FilterOperator.IsNot]: {
    value: FilterOperator.IsNot,
    literal: "is not",
  },
  [FilterOperator.Between]: {
    value: FilterOperator.Between,
    literal: "<>",
  },
  [FilterOperator.Exists]: {
    value: FilterOperator.Exists,
    literal: "exists",
  },
  [FilterOperator.NotExists]: {
    value: FilterOperator.NotExists,
    literal: "not exists",
  },
};

/**
 * Get operator metadata
 */
export const getOperatorMeta = (operator: FilterOperator): IOperatorMeta => {
  return operatorsMeta[operator];
};

/**
 * Check if operator expects multiple values
 */
export const isMultipleValueOperator = (operator: FilterOperator): boolean => {
  return [FilterOperator.In, FilterOperator.NotIn].includes(operator);
};

/** Operator without a value: "Exists" / "Does not exist". */
export const isValuelessOperator = (operator: FilterOperator): boolean =>
  operator === FilterOperator.Exists || operator === FilterOperator.NotExists;

/**
 * Entity selection operators by relation kind: "Exists" and "Does not exist" are not offered for a required
 * single relation.
 */
export const getRelationOperators = (relation: IFilterRelation): FilterOperator[] =>
  relation.kind === "single" && relation.required
    ? [FilterOperator.In, FilterOperator.NotIn]
    : [FilterOperator.In, FilterOperator.NotIn, FilterOperator.Exists, FilterOperator.NotExists];

/**
 * Negation of a list relation inside an element of another list relation: "Variants.Stock.Warehouse is not
 * one of Kyiv" means "there is a variant without a stock row in Kyiv".
 */
export const isNestedRelationNegation = (
  operator: FilterOperator,
  schema: Pick<IFilterSchema, "relation" | "payloadKey">,
): boolean =>
  (operator === FilterOperator.NotIn || operator === FilterOperator.NotExists) &&
  schema.relation?.kind === "many" &&
  schema.payloadKey.split(".").filter((segment) => segment === "_some").length > 1;

/**
 * Check if operator is a range operator
 */
export const isRangeOperator = (operator: FilterOperator): boolean => {
  return operator === FilterOperator.Between;
};

/** Short operator label in the token. Operators are not localized. */
export type OperatorDisplay = { literal: string };

export const getOperatorDisplay = (
  operator: FilterOperator,
  type: FilterType,
  schema?: Pick<IFilterSchema, "relation" | "payloadKey">,
): OperatorDisplay => {
  if (schema && isNestedRelationNegation(operator, schema)) {
    return { literal: "has an item without" };
  }
  if (operator === FilterOperator.Exists || operator === FilterOperator.NotExists) {
    return { literal: operator === FilterOperator.Exists ? "exists" : "none" };
  }
  const dateLabel = type === FilterType.Date ? dateOperatorLabels[operator] : undefined;
  if (dateLabel) {
    return { literal: dateLabel };
  }
  if (type === FilterType.String || type === FilterType.Translatable) {
    if (operator === FilterOperator.Eq || operator === FilterOperator.Is) {
      return { literal: "is" };
    }
    if (operator === FilterOperator.NotEq || operator === FilterOperator.IsNot) {
      return { literal: "is not" };
    }
    return { literal: operatorsMeta[operator].literal };
  }
  if (operator === FilterOperator.Eq || operator === FilterOperator.Is) {
    return { literal: "is" };
  }
  if (operator === FilterOperator.NotEq || operator === FilterOperator.IsNot) {
    return { literal: "is not" };
  }
  return { literal: operatorsMeta[operator].literal };
};

const comparisonOrder = [
  FilterOperator.Eq,
  FilterOperator.NotEq,
  FilterOperator.Gte,
  FilterOperator.Lte,
  FilterOperator.Gt,
  FilterOperator.Lt,
];

const textOrder = [
  FilterOperator.Eq,
  FilterOperator.NotEq,
  FilterOperator.ILike,
  FilterOperator.NotILike,
  FilterOperator.StartsWith,
  FilterOperator.NotStartsWith,
  FilterOperator.EndsWith,
  FilterOperator.NotEndsWith,
];

/** Operators in menu order: comparisons (except dates) are ordered from equality to strict ones. */
export const sortOperatorsForDisplay = (
  operators: FilterOperator[],
  type: FilterType,
): FilterOperator[] => {
  if (
    (type === FilterType.String || type === FilterType.Translatable) &&
    operators.every((op) => textOrder.includes(op))
  ) {
    return operators.toSorted((a, b) => textOrder.indexOf(a) - textOrder.indexOf(b));
  }
  if (type === FilterType.Date || !operators.every((op) => comparisonOrder.includes(op))) {
    return operators;
  }
  return operators.toSorted((a, b) => comparisonOrder.indexOf(a) - comparisonOrder.indexOf(b));
};
