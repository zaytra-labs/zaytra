import type { RuntimeWhereInput } from "../subquery-types.js";
import type { QuerySource } from "../subquery.js";
import type {
  FieldsDef,
  NestedPaths,
  NestedWhereInput,
  OrderByItem,
  FilterValue,
} from "../types.js";
import type { ObjectSchema } from "../schema.js";
import type { WhereFieldMappers, WhereFieldMapperScope } from "../where-transform.js";
import type {
  SimpleFieldDefinition,
  JoinFieldDefinition,
  FieldBuilder,
  ManyFieldDefinition,
} from "./helpers.js";

/**
 * Join type
 */
export type JoinType = "left" | "right" | "inner" | "full";

/**
 * Fluent Query Builder interface for type inference
 */
export interface FluentQueryBuilderLike<Fields extends FluentFieldsDef = FluentFieldsDef> {
  getFieldsDef(): Fields;
  getSchema(): ObjectSchema;
  /** @internal */
  getWhereMapperScope(): WhereFieldMapperScope;
  /** @internal */
  getQuerySource(): QuerySource;
}

/**
 * Any field definition type (simple, with join, to-many relation or field builder)
 */
export type AnyFieldDefinition =
  | SimpleFieldDefinition
  // oxlint-disable-next-line typescript/no-explicit-any
  | JoinFieldDefinition<any>
  // oxlint-disable-next-line typescript/no-explicit-any
  | ManyFieldDefinition<any>
  | FieldBuilder;

/** Keys of one-to-many relations: they are available only in where. */
export type ManyRelationKeys<T extends FluentFieldsDef> = {
  // oxlint-disable-next-line typescript/no-explicit-any
  [K in keyof T & string]: T[K] extends ManyFieldDefinition<any> ? K : never;
}[keyof T & string];

/** Fields of the target of a one-to-many relation. */
export type ManyRelationFields<F> = F extends ManyFieldDefinition<infer Fields> ? Fields : never;

/**
 * Fields definition for FluentQueryBuilder
 */
export type FluentFieldsDef = {
  [key: string]: AnyFieldDefinition;
};

/**
 * Extract join fields from a JoinFieldDefinition.
 * Returns the nested FluentFieldsDef if the field has a join, otherwise never.
 */
type ExtractJoinFields<T> = T extends JoinFieldDefinition<infer Fields> ? Fields : never;

/**
 * Check if a field definition has a join (is a JoinFieldDefinition)
 */
// oxlint-disable-next-line typescript/no-explicit-any
type IsJoinField<T> = T extends JoinFieldDefinition<any> ? true : false;

/**
 * Convert FluentFieldsDef to FieldsDef for type inference.
 * This maps field definitions with joins to nested FieldsDef structures.
 *
 * @example
 * ```ts
 * // Given:
 * const addressQuery = createQuery(addresses, {
 *   id: field("id"),
 *   city: field("city"),
 * });
 *
 * const userQuery = createQuery(users, {
 *   id: field("id"),
 *   address: field("id", leftJoin(() => addressQuery, "userId")),
 * });
 *
 * // ToFieldsDef resolves to:
 * // { id: true; address: { id: true; city: true } }
 * ```
 */
export type ToFieldsDef<T extends FluentFieldsDef> = {
  // oxlint-disable-next-line typescript/no-explicit-any
  [K in keyof T & string as T[K] extends ManyFieldDefinition<any> ? never : K]: IsJoinField<
    T[K]
  > extends true
    ? ExtractJoinFields<T[K]> extends FluentFieldsDef
      ? ToFieldsDef<ExtractJoinFields<T[K]>>
      : true
    : true;
};

/**
 * Fluent Query Builder configuration (immutable)
 */
export type FluentQueryConfig<
  Fields extends FieldsDef = FieldsDef,
  _Defs extends FluentFieldsDef = FluentFieldsDef,
> = {
  /** Default order */
  defaultOrder?: OrderByItem<NestedPaths<Fields>>;
  /** Default fields to select */
  defaultSelect?: NestedPaths<Fields>[];
  /** Fields always included in select */
  include?: NestedPaths<Fields>[];
  /** Fields always excluded from select */
  exclude?: NestedPaths<Fields>[];
  /** Maximum allowed limit (throws if exceeded) */
  maxLimit?: number;
  /** Default limit when none specified */
  defaultLimit?: number;
  maxSubqueryDepth?: number;
  /** Field value mappers applied to where filters before SQL building */
  whereFieldMappers?: WhereFieldMappers<Fields>;
};

/**
 * Runtime execution options with full type inference
 */
export type ExecuteOptions<
  Fields extends FieldsDef,
  Defs extends FluentFieldsDef = FluentFieldsDef,
> = {
  /** Filter conditions */
  where?: RuntimeWhereInput<Fields, Defs>;
  /** A trusted service condition: added with AND, `where` limits do not apply to it. */
  scope?: RuntimeWhereInput<Fields, Defs>;
  /** Order fields */
  order?: OrderByItem<NestedPaths<Fields>>[];
  /** Fields to select */
  select?: NestedPaths<Fields>[];
  /** Maximum number of records to return */
  limit?: number;
  /** Number of records to skip */
  offset?: number;
};

/**
 * Count options - only where filter, no sorting or pagination
 */
export type CountOptions<
  Fields extends FieldsDef,
  Defs extends FluentFieldsDef = FluentFieldsDef,
> = {
  /** Filter conditions */
  where?: RuntimeWhereInput<Fields, Defs>;
  /** A trusted service condition: added with AND, `where` limits do not apply to it. */
  scope?: RuntimeWhereInput<Fields, Defs>;
};

/**
 * Query snapshot - current configuration state
 */
export type QuerySnapshot<
  Fields extends FieldsDef = FieldsDef,
  Defs extends FluentFieldsDef = FluentFieldsDef,
> = {
  tableName: string;
  fields: (keyof Fields & string)[];
  config: FluentQueryConfig<Fields, Defs>;
};

// Re-export types from main types.ts for convenience
export type { FieldsDef, NestedPaths, NestedWhereInput, OrderByItem, FilterValue };
