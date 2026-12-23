/**
 * Filter type definitions
 */
export enum FilterType {
  String = "String",
  Number = "Number",
  Date = "Date",
  Boolean = "Boolean",
  Enum = "Enum",
  Relation = "Relation",
  Integer = "Integer",
  Translatable = "Translatable",
  Locale = "Locale",
}

/**
 * Filter operator definitions
 */
export enum FilterOperator {
  Eq = "Eq",
  NotEq = "NotEq",
  Gt = "Gt",
  Gte = "Gte",
  Lt = "Lt",
  Lte = "Lte",
  In = "In",
  NotIn = "NotIn",
  Like = "Like",
  NotLike = "NotLike",
  ILike = "ILike",
  NotILike = "NotILike",
  StartsWith = "StartsWith",
  NotStartsWith = "NotStartsWith",
  EndsWith = "EndsWith",
  NotEndsWith = "NotEndsWith",
  Is = "Is",
  IsNot = "IsNot",
  Between = "Between",
  /** "Exists": the relation exists. No value. */
  Exists = "Exists",
  /** "Does not exist": the relation is absent. No value. */
  NotExists = "NotExists",
}

/**
 * A single filter value. Dates are stored as a string: a relative preset key
 * (`relative:7d`) or a calendar date `YYYY-MM-DD`.
 */
export type FilterScalar = string | number | boolean | null;

/**
 * Option for enum/select filters
 */
export interface IFilterOption {
  /** Translation message id. */
  label: string;
  value: FilterScalar;
}

/**
 * Filter schema definition (configuration)
 * Defines what filters are available for an entity
 */
export interface IFilterSchema {
  /** Unique key for the filter */
  key: string;
  /** Filter type */
  type: FilterType;
  /** Available operators for this filter */
  operators: FilterOperator[];
  /**
   * Dot-separated field path in GraphQL `where`. A nested path is expanded into a nested object:
   * `owner.name` → `{ owner: { name: … } }`; relation quantifiers are specified
   * as a segment, for example `roles._some.name`.
   */
  payloadKey: string;
  /** Message id of the field name; without it the technical key is shown. */
  label?: string;
  /** Translation message id. */
  description?: string;
  /** For Relation type - entity identifier */
  entity?: string;
  /**
   * Relation kind of an entity selection filter. For a single relation `payloadKey` points to the
   * identifier (`primaryCategory.id`, `vendorId`); for a list relation, to the identifier inside
   * the last `_some` relation (`tags._some.id`). Operators are defined by `getRelationOperators`.
   */
  relation?: IFilterRelation;
  /** For Enum type - available options */
  options?: IFilterOption[];
  /** Nested filters (for relations) */
  children?: IFilterSchema[];
  /** Whether filter cannot be removed */
  fixed?: boolean;
}

/**
 * Merge mode for list relation filters: `element` means all filters refer to one element,
 * `membership` means each filter is checked by a separate existence condition.
 */
export type FilterRelationMode = "element" | "membership";

export type IFilterRelation =
  | {
      kind: "single";
      /** Every row has the relation: "Exists" and "Does not exist" are not offered. */ required?: boolean;
    }
  | { kind: "many"; /** Defaults to `element`. */ mode?: FilterRelationMode };

/** Connective of a filter with the previous one: AND binds tighter than OR. */
export type FilterLink = "and" | "or";

/**
 * State of a selected filter. Stores only the user's choice; the name, type and API key
 * are derived from the schema by `keyPath`.
 */
export interface IFilterValue {
  /** Stable token identifier within the state. */
  id: string;
  /** Path to filter schema (for nested) */
  keyPath: string[];
  /** Selected operator */
  operator: FilterOperator;
  /** Filter values; for single-value operators, at most one element. */
  value: FilterScalar[];
  /** Connective with the previous filter; absent means `and`. Ignored for the first filter. */
  link?: FilterLink;
}

/**
 * Filter matched against the schema.
 */
export interface IResolvedFilter extends IFilterValue {
  schema: IFilterSchema;
  /** Sections through which a nested filter was chosen, from the root to the parent; empty for the root. */
  parents: IFilterSchema[];
}

/**
 * Operator metadata for UI
 */
export interface IOperatorMeta {
  /** Operator enum value */
  value: FilterOperator;
  /** Short literal (e.g., '=', '>', 'in') */
  literal: string;
}

/**
 * Props for relation controls
 */
export interface IRelationControlProps {
  value: string[];
  onChange: (value: string[]) => void;
  isMultiple: boolean;
  entity: string;
  autoFocus?: boolean;
  /** The value was applied: focus moves to the filter search field. */
  onSubmit?: () => void;
}

/**
 * Relation control component type
 */
export type RelationControlComponent = React.ComponentType<IRelationControlProps>;
