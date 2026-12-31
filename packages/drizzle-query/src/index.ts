// Query Builder
export {
  createQuery,
  FluentQueryBuilder,
  MaxLimitExceededError,
  field,
  hasMany,
} from "./builder/index.js";
export type {
  FieldBuilder,
  FluentQueryBuilderLike,
  HasManyOptions,
  JoinOptions,
  ManyFieldDefinition,
} from "./builder/index.js";

// Pagination Query Builders
export {
  createCursorQuery,
  createRelayQuery,
  CursorQueryBuilder,
  RelayQueryBuilder,
} from "./builder/pagination-query-builder.js";

export type {
  CountInput,
  CursorQueryConfig,
  CursorQueryInput,
  CursorQueryResult,
  RelayQueryConfig,
  RelayConnectionKey,
  RelayConnectionResult,
  RelayQueryInput,
  RelayQueryResult,
} from "./builder/pagination-query-builder.js";

// Relay Connection types
export type { Connection, Edge, PageInfo } from "./cursor/connection.js";

// Cursor types
export type { SeekTransform, SeekTransforms } from "./cursor/types.js";
export { InvalidCursorError } from "./cursor/cursor.js";

// Types
export type { DrizzleExecutor, Selectable } from "./types.js";

// Type helpers for nested paths
export type {
  FieldsDef,
  LocalLeafPaths,
  NestedPaths,
  NestedWhereInput,
  FilterOperators,
  FilterValue,
  ScalarValue,
  QueryBuilderConfig,
} from "./types.js";

export type {
  WhereFieldMapper,
  WhereFieldMapperConfig,
  WhereFieldMapperContext,
  WhereFieldOperator,
  WhereFieldMappers,
} from "./where-transform.js";

// Type inference utilities
export type {
  InferFields,
  InferWhere,
  InferOrder,
  InferOrderPath,
  InferSelect,
  InferSelectPath,
  InferResult,
  InferExecuteOptions,
  InferRelayInput,
  InferCursorInput,
} from "./infer.js";

export { queryInput, queryWhere, queryOrder, relayInput, cursorInput } from "./infer.js";

// GraphQL type generation
export {
  generateGraphQLTypes,
  generateBaseFilterTypes,
  generateWhereInputType,
  generateOrderByInputType,
} from "./graphql.js";

export type {
  GraphQLFieldType,
  GraphQLGeneratorOptions,
  GeneratedGraphQLTypes,
} from "./graphql.js";

// GraphQL schema file generation
export {
  createGraphQLSchema,
  generateGraphQLSchema,
  generateBaseTypesSchema,
  generateQuerySchema,
  defineGraphQLFilters,
  renderGraphQLFilters,
} from "./graphql-codegen.js";

export type {
  GraphQLFilterDefinition,
  GraphQLSchemaConfig,
  QueryDefinition,
} from "./graphql-codegen.js";

// Validation errors (moved from graphql-mapper)
export {
  InvalidFieldError,
  InvalidFilterError,
  InvalidOperatorError,
  QueryBuilderError,
  WhereLimitExceededError,
} from "./errors.js";

// User where limits and marking of trusted service conditions
export { checkWhereLimits, isTrusted, trusted } from "./limits/index.js";
export { assertWhereLimits } from "./where-limits.js";
export type { WhereLimits, WhereLimitViolation } from "./limits/index.js";

// OrderByItem type
export type { OrderByItem } from "./types.js";

export type {
  SubqueryDescriptor,
  OuterFieldRef,
  SubqueryOptions,
  RuntimeWhereInput,
  RuntimeMembershipOperand,
  RuntimeFilterValue,
  FieldPathValue,
  ScalarPaths,
  LocalScalarPaths,
  ManyRelationWhereInput,
} from "./subquery-types.js";
export type { InferRuntimeWhere } from "./infer.js";

export type { BatchOptions } from "./builder/batch-executor.js";

export type { ToFieldsDef } from "./builder/fluent-types.js";
export type { JoinFieldDefinition } from "./builder/helpers.js";
export * from "./temporal/index.js";
