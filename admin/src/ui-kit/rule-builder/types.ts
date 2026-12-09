import type { ReactNode } from "react";

/** How group conditions are combined: `all` is AND, `any` is OR. */
export type TRuleMatch = "all" | "any";

/** The field value type determines the default editor and the default set of operators. */
export type TRuleValueType = "string" | "number" | "boolean" | "enum" | "date" | "entity";

/** Standard core operators; a domain may declare its own operator values too. */
export type TStandardRuleOperator = "eq" | "ne" | "in" | "gt" | "gte" | "lt" | "lte";

export interface IRuleOperator {
  /** Machine value of the operator; goes into the serialized condition */
  value: string;
  label: ReactNode;
  /** The operator takes a list of values (`in`, "any of"): the condition value is an array */
  multiple?: boolean;
  /** Operator without a value (for example, "is empty"): the value editor is not rendered */
  unary?: boolean;
}

export interface IRuleOption {
  value: string | number | boolean;
  label: ReactNode;
}

/** Value render context: the domain renders an editor for a complex type (entity picker, price, range). */
export interface IRuleValueContext {
  field: IRuleField;
  /** Value of the condition's operator (`IRuleOperator.value`) */
  operator: string;
  /** Description of the selected operator, if it is in the field's registry */
  operatorDefinition?: IRuleOperator;
  value: unknown;
  onChange: (value: unknown) => void;
  disabled: boolean;
  /** The condition failed validation with `showErrors` enabled */
  invalid: boolean;
  testId?: string;
}

/** Field definition from the domain registry. The core knows neither GraphQL nor entities. */
export interface IRuleField {
  /** Unique field key; goes into the serialized condition */
  key: string;
  label: ReactNode;
  type: TRuleValueType;
  /** Field operators; defaults to the standard set for `type` */
  operators?: IRuleOperator[];
  /** Options for `enum` (and an override of "Yes / No" for `boolean`) */
  options?: IRuleOption[];
  /** The field is not offered when choosing, but existing conditions with it are displayed and saved */
  hidden?: boolean;
  placeholder?: string;
  min?: number;
  max?: number;
  /** Value of a new condition and the value after the field changes; `previous` is the previous condition value */
  createValue?: (previous: unknown) => unknown;
  /** Value validation; defaults to the rule for `type` */
  isValueValid?: (value: unknown, operator: string) => boolean;
  /** A custom value editor; without it the editor for `type` is rendered */
  renderValue?: (context: IRuleValueContext) => ReactNode;
}

/** Condition row: field, operator, value. `negated` means the condition is wrapped in NOT (the core only displays it). */
export interface IRuleCondition {
  kind: "condition";
  /** Stable row key; without it the index serves as the key */
  id?: string;
  negated?: boolean;
  field: string;
  operator: string;
  value: unknown;
}

/** Group of conditions with a shared `match`; the tree root is always a group. */
export interface IRuleGroup {
  kind: "group";
  id?: string;
  negated?: boolean;
  match: TRuleMatch;
  children: TRuleNode[];
}

export type TRuleNode = IRuleCondition | IRuleGroup;

export type TRuleIssueCode =
  | "unknownField"
  | "invalidOperator"
  | "invalidValue"
  | "emptyGroup"
  | "tooDeep"
  | "tooManyConditions";

/** Tree validation error; `path` is child indexes from the root (an empty path is the root itself). */
export interface IRuleIssue {
  path: number[];
  code: TRuleIssueCode;
}
