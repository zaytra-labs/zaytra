import type { FluentFieldsDef } from "./fluent-types.js";
import type { QuerySource } from "../subquery.js";
import type { Table } from "drizzle-orm";
import type { FieldsDef, QueryBuilderConfig } from "../types.js";
import { ObjectSchema } from "../schema.js";
import { QueryBuilder, type TypedInput } from "./query-builder.js";

// Fluent Query Builder
export { createQuery, FluentQueryBuilder, MaxLimitExceededError } from "./fluent-query-builder.js";
export type { FluentQueryBuilderLike } from "./fluent-types.js";

// Field helper
export { field, hasMany } from "./helpers.js";
export type { FieldBuilder, HasManyOptions, JoinOptions, ManyFieldDefinition } from "./helpers.js";

// Internal: used by cursor builders
export function createQueryBuilder<
  T extends Table,
  F extends string,
  Fields extends FieldsDef,
  Types = T["$inferSelect"],
  Defs extends FluentFieldsDef = FluentFieldsDef,
>(
  schema: ObjectSchema<T, F, Fields, Types, Defs>,
  config?: QueryBuilderConfig,
  source?: QuerySource,
): QueryBuilder<T, F, Fields, Types, Defs> {
  return new QueryBuilder(schema, config, source);
}

export { QueryBuilder, TypedInput };
