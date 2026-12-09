import type {
  IRuleCondition,
  IRuleField,
  IRuleGroup,
  IRuleIssue,
  IRuleOperator,
  TRuleMatch,
  TRuleNode,
  TRuleValueType,
  TStandardRuleOperator,
} from "./types";

/** Default operators for a value type (the order is the order in the list). */
export const DEFAULT_OPERATOR_KEYS: Record<TRuleValueType, TStandardRuleOperator[]> = {
  string: ["eq", "ne", "in"],
  number: ["eq", "ne", "gt", "gte", "lt", "lte"],
  boolean: ["eq"],
  enum: ["eq", "ne", "in"],
  date: ["eq", "gt", "gte", "lt", "lte"],
  entity: ["eq", "ne", "in"],
};

let nextNodeId = 1;
/** Stable node key for adapters that build the tree from external data. */
export const createRuleNodeId = () => `rule-node-${nextNodeId++}`;
const createNodeId = createRuleNodeId;

export function isRuleGroup(node: TRuleNode): node is IRuleGroup {
  return node.kind === "group";
}

export function createRuleGroup(match: TRuleMatch = "all", children: TRuleNode[] = []): IRuleGroup {
  return { kind: "group", id: createNodeId(), match, children };
}

/** Field operator values: from the domain registry or the standard ones for the type. */
export function fieldOperatorValues(field: IRuleField): string[] {
  return field.operators
    ? field.operators.map((operator) => operator.value)
    : DEFAULT_OPERATOR_KEYS[field.type];
}

export function isMultipleOperator(operator: IRuleOperator | undefined): boolean {
  return operator?.multiple === true;
}

/** Empty value of a new condition for a field and operator. */
export function createRuleValue(field: IRuleField, multiple: boolean, previous?: unknown): unknown {
  if (field.createValue) {
    return field.createValue(previous);
  }
  if (multiple) {
    return [];
  }
  switch (field.type) {
    case "string":
      return "";
    case "boolean":
      return true;
    default:
      return null;
  }
}

/** New condition for a field: the field's first operator and an empty value. */
export function createRuleCondition(
  field: IRuleField,
  operators: IRuleOperator[],
  previous?: IRuleCondition,
): IRuleCondition {
  const operator = operators.find((item) => item.value === previous?.operator) ?? operators[0];
  return {
    kind: "condition",
    id: previous?.id ?? createNodeId(),
    negated: previous?.negated,
    field: field.key,
    operator: operator?.value ?? "",
    value: createRuleValue(field, isMultipleOperator(operator), previous?.value),
  };
}

/** Coerces the value to the shape of the new operator: a list for `in`, a single value for the rest. */
export function coerceOperatorValue(
  field: IRuleField,
  nextOperator: IRuleOperator | undefined,
  value: unknown,
): unknown {
  if (nextOperator?.unary) {
    return null;
  }
  if (isMultipleOperator(nextOperator)) {
    if (Array.isArray(value)) {
      return value;
    }
    return value == null || value === "" ? [] : [value];
  }
  if (Array.isArray(value)) {
    return value[0] ?? createRuleValue(field, false);
  }
  return value;
}

export function countConditions(node: TRuleNode): number {
  return isRuleGroup(node)
    ? node.children.reduce((total, child) => total + countConditions(child), 0)
    : 1;
}

/** Default value validation rule, if the field does not define `isValueValid`. */
export function isDefaultValueValid(field: IRuleField, value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.length > 0;
  }
  switch (field.type) {
    case "string":
    case "entity":
      return typeof value === "string" && value.trim().length > 0;
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "boolean":
      return typeof value === "boolean";
    case "date":
      return typeof value === "string" && !Number.isNaN(Date.parse(value));
    case "enum":
      return value !== null && value !== undefined && value !== "";
  }
}

export interface IValidateRuleTreeOptions {
  fields: IRuleField[];
  /** How many group levels are allowed, including the root; 2 by default */
  maxGroupLevels?: number;
  maxConditions?: number;
  /** An empty root is allowed (a "no conditions" rule); yes by default */
  allowEmptyRoot?: boolean;
}

/** Validates the tree against the field registry. Returns error codes; the domain or the core builds texts by code. */
export function validateRuleTree(
  root: IRuleGroup,
  options: IValidateRuleTreeOptions,
): IRuleIssue[] {
  const { fields, maxGroupLevels = 2, maxConditions, allowEmptyRoot = true } = options;
  const byKey = new Map(fields.map((field) => [field.key, field]));
  const issues: IRuleIssue[] = [];

  const visit = (node: TRuleNode, path: number[], level: number) => {
    if (isRuleGroup(node)) {
      if (level >= maxGroupLevels) {
        issues.push({ path, code: "tooDeep" });
        return;
      }
      if (node.children.length === 0 && !(level === 0 && allowEmptyRoot)) {
        issues.push({ path, code: "emptyGroup" });
      }
      node.children.forEach((child, index) => visit(child, [...path, index], level + 1));
      return;
    }
    const field = byKey.get(node.field);
    if (!field) {
      issues.push({ path, code: "unknownField" });
      return;
    }
    const operator = fieldOperatorValues(field).find((value) => value === node.operator);
    if (operator === undefined) {
      issues.push({ path, code: "invalidOperator" });
      return;
    }
    const definition = field.operators?.find((item) => item.value === operator);
    if (definition?.unary) {
      return;
    }
    const valid = field.isValueValid
      ? field.isValueValid(node.value, node.operator)
      : isDefaultValueValid(field, node.value);
    if (!valid) {
      issues.push({ path, code: "invalidValue" });
    }
  };

  visit(root, [], 0);
  if (maxConditions !== undefined && countConditions(root) > maxConditions) {
    issues.push({ path: [], code: "tooManyConditions" });
  }
  return issues;
}
