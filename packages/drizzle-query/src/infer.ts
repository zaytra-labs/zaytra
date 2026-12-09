import type { RuntimeWhereInput } from "./subquery-types.js";
/**
 * Type inference utilities for extracting types from query builders.
 *
 * @example
 * ```ts
 * const teamQuery = createQuery(teams).maxLimit(100);
 *
 * // Extract types from query
 * type TeamWhere = InferWhere<typeof teamQuery>;
 * type TeamOrder = InferOrder<typeof teamQuery>;
 * type TeamSelect = InferSelect<typeof teamQuery>;
 * type TeamResult = InferResult<typeof teamQuery>;
 *
 * // Use in function signatures
 * function getTeams(where: TeamWhere, order: TeamOrder[]) { ... }
 * ```
 */

import type { FluentQueryBuilder } from "./builder/fluent-query-builder.js";
import type {
  RelayQueryBuilder,
  CursorQueryBuilder,
  RelayQueryInput,
  CursorQueryInput,
} from "./builder/pagination-query-builder.js";
import type { FluentFieldsDef, ToFieldsDef, ExecuteOptions } from "./builder/fluent-types.js";
import type { NestedWhereInput, NestedPaths, OrderByItem, FieldsDef, Selectable } from "./types.js";

// =============================================================================
// FluentQueryBuilder type inference
// =============================================================================

/**
 * Extract the FieldsDef from a FluentQueryBuilder
 */
export type InferFields<Q> =
  Q extends FluentQueryBuilder<infer _T, infer Fields, infer _InferredFields, infer _Types>
    ? ToFieldsDef<Fields>
    : Q extends RelayQueryBuilder<infer _T, infer Fields, infer _InferredFields, infer _Types>
      ? ToFieldsDef<Fields>
      : Q extends CursorQueryBuilder<infer _T, infer Fields, infer _InferredFields, infer _Types>
        ? ToFieldsDef<Fields>
        : never;

/**
 * Extract the Where input type from a query builder
 *
 * @example
 * ```ts
 * const teamQuery = createQuery(teams);
 * type TeamWhere = InferWhere<typeof teamQuery>;
 * // { id?: FilterValue; name?: FilterValue; ... }
 * ```
 */
export type InferWhere<Q> =
  Q extends FluentQueryBuilder<infer _T, infer _Fields, infer InferredFields, infer _Types>
    ? NestedWhereInput<InferredFields>
    : Q extends RelayQueryBuilder<infer _T, infer _Fields, infer InferredFields, infer _Types>
      ? NestedWhereInput<InferredFields>
      : Q extends CursorQueryBuilder<infer _T, infer _Fields, infer InferredFields, infer _Types>
        ? NestedWhereInput<InferredFields>
        : never;

/** Internal filter with descriptors. InferWhere is intended for the serializable API. */
export type InferRuntimeWhere<Q> =
  Q extends FluentQueryBuilder<infer _T, infer Fields, infer Shape, infer _Types>
    ? RuntimeWhereInput<Shape, Fields>
    : Q extends RelayQueryBuilder<infer _T, infer Fields, infer Shape, infer _Types>
      ? RuntimeWhereInput<Shape, Fields>
      : Q extends CursorQueryBuilder<infer _T, infer Fields, infer Shape, infer _Types>
        ? RuntimeWhereInput<Shape, Fields>
        : never;

/**
 * Extract all valid Order fields from a query builder (union of strings)
 *
 * @example
 * ```ts
 * const teamQuery = createQuery(teams);
 * type TeamOrderField = InferOrderPath<typeof teamQuery>;
 * // "id" | "name" | "createdAt" | ...
 * ```
 */
export type InferOrderPath<Q> =
  Q extends FluentQueryBuilder<infer _T, infer _Fields, infer InferredFields, infer _Types>
    ? NestedPaths<InferredFields>
    : Q extends RelayQueryBuilder<infer _T, infer _Fields, infer InferredFields, infer _Types>
      ? NestedPaths<InferredFields>
      : Q extends CursorQueryBuilder<infer _T, infer _Fields, infer InferredFields, infer _Types>
        ? NestedPaths<InferredFields>
        : never;

/**
 * Extract the Order input type (array of OrderByItem) from a query builder
 *
 * @example
 * ```ts
 * const teamQuery = createQuery(teams);
 * type TeamOrder = InferOrder<typeof teamQuery>;
 * // OrderByItem<"id" | "name" | ...>[]
 * ```
 */
export type InferOrder<Q> = OrderByItem<InferOrderPath<Q>>[];

/**
 * Extract all valid Select paths from a query builder (union of strings)
 *
 * @example
 * ```ts
 * const teamQuery = createQuery(teams);
 * type TeamSelectPath = InferSelectPath<typeof teamQuery>;
 * // "id" | "name" | "code" | ...
 * ```
 */
export type InferSelectPath<Q> =
  Q extends FluentQueryBuilder<infer _T, infer _Fields, infer InferredFields, infer _Types>
    ? NestedPaths<InferredFields>
    : Q extends RelayQueryBuilder<infer _T, infer _Fields, infer InferredFields, infer _Types>
      ? NestedPaths<InferredFields>
      : Q extends CursorQueryBuilder<infer _T, infer _Fields, infer InferredFields, infer _Types>
        ? NestedPaths<InferredFields>
        : never;

/**
 * Extract the Select input type (array of select paths) from a query builder
 *
 * @example
 * ```ts
 * const teamQuery = createQuery(teams);
 * type TeamSelect = InferSelect<typeof teamQuery>;
 * // ("id" | "name" | "code" | ...)[]
 * ```
 */
export type InferSelect<Q> = InferSelectPath<Q>[];

/**
 * Extract the result type from a query builder
 *
 * @example
 * ```ts
 * const teamQuery = createQuery(teams);
 * type Team = InferResult<typeof teamQuery>;
 * // { id: string; name: string; code: string; ... }
 * ```
 */
export type InferResult<Q> =
  Q extends FluentQueryBuilder<infer _T, infer _Fields, infer _InferredFields, infer Types>
    ? Types
    : Q extends RelayQueryBuilder<infer _T, infer _Fields, infer _InferredFields, infer Types>
      ? Types
      : Q extends CursorQueryBuilder<infer _T, infer _Fields, infer _InferredFields, infer Types>
        ? Types
        : never;

/**
 * Extract the full execute options type from a FluentQueryBuilder
 *
 * @example
 * ```ts
 * const teamQuery = createQuery(teams);
 * type TeamQueryOptions = InferExecuteOptions<typeof teamQuery>;
 * // { where?: ...; order?: ...; select?: ...; limit?: number; offset?: number }
 * ```
 */
export type InferExecuteOptions<Q> =
  Q extends FluentQueryBuilder<infer _T, infer Fields, infer InferredFields, infer _Types>
    ? ExecuteOptions<InferredFields, Fields>
    : never;

/**
 * Extract the RelayQueryInput type from a RelayQueryBuilder
 *
 * @example
 * ```ts
 * const teamRelay = createRelayQuery(teamQuery);
 * type TeamRelayInput = InferRelayInput<typeof teamRelay>;
 * // { first?: number; after?: string; last?: number; before?: string; where?: ...; order?: ... }
 * ```
 */
export type InferRelayInput<Q> =
  Q extends RelayQueryBuilder<infer _T, infer Fields, infer InferredFields, infer _Types>
    ? RelayQueryInput<InferredFields, Fields>
    : never;

/**
 * Extract the CursorQueryInput type from a CursorQueryBuilder
 *
 * @example
 * ```ts
 * const teamCursor = createCursorQuery(teamQuery);
 * type TeamCursorInput = InferCursorInput<typeof teamCursor>;
 * // { limit: number; direction: "forward" | "backward"; cursor?: string; where?: ...; order?: ... }
 * ```
 */
export type InferCursorInput<Q> =
  Q extends CursorQueryBuilder<infer _T, infer Fields, infer InferredFields, infer _Types>
    ? CursorQueryInput<InferredFields, Fields>
    : never;

// =============================================================================
// Query Input builder helpers
// =============================================================================

/**
 * Create a typed query input object for a FluentQueryBuilder
 *
 * This is a runtime identity function that provides type checking.
 *
 * @example
 * ```ts
 * const teamQuery = createQuery(teams);
 *
 * const input = queryInput(teamQuery, {
 *   where: { name: { $contains: "main" } },
 *   order: ["createdAt:desc"],
 *   limit: 10,
 * });
 * ```
 */
export function queryInput<
  Q extends FluentQueryBuilder<Selectable, FluentFieldsDef, FieldsDef, unknown>,
>(_query: Q, input: InferExecuteOptions<Q>): InferExecuteOptions<Q> {
  return input;
}

/**
 * Create a typed where object for a query builder
 *
 * @example
 * ```ts
 * const teamQuery = createQuery(teams);
 *
 * const where = queryWhere(teamQuery, {
 *   name: { $contains: "main" },
 *   isDefault: true,
 * });
 * ```
 */
export function queryWhere<
  Q extends FluentQueryBuilder<Selectable, FluentFieldsDef, FieldsDef, unknown>,
>(_query: Q, where: InferWhere<Q>): InferWhere<Q> {
  return where;
}

/**
 * Create a typed order array for a query builder
 *
 * @example
 * ```ts
 * const teamQuery = createQuery(teams);
 *
 * const order = queryOrder(teamQuery, ["createdAt:desc", "name:asc"]);
 * ```
 */
export function queryOrder<
  Q extends FluentQueryBuilder<Selectable, FluentFieldsDef, FieldsDef, unknown>,
>(_query: Q, order: InferOrder<Q>): InferOrder<Q> {
  return order;
}

/**
 * Create a typed relay input for a RelayQueryBuilder
 *
 * @example
 * ```ts
 * const teamRelay = createRelayQuery(teamQuery);
 *
 * const input = relayInput(teamRelay, {
 *   first: 10,
 *   where: { isDefault: true },
 *   order: ["createdAt:desc"],
 * });
 * ```
 */
export function relayInput<
  Q extends RelayQueryBuilder<Selectable, FluentFieldsDef, FieldsDef, unknown>,
>(_query: Q, input: InferRelayInput<Q>): InferRelayInput<Q> {
  return input;
}

/**
 * Create a typed cursor input for a CursorQueryBuilder
 *
 * @example
 * ```ts
 * const teamCursor = createCursorQuery(teamQuery);
 *
 * const input = cursorInput(teamCursor, {
 *   limit: 10,
 *   direction: "forward",
 *   where: { isDefault: true },
 * });
 * ```
 */
export function cursorInput<
  Q extends CursorQueryBuilder<Selectable, FluentFieldsDef, FieldsDef, unknown>,
>(_query: Q, input: InferCursorInput<Q>): InferCursorInput<Q> {
  return input;
}
