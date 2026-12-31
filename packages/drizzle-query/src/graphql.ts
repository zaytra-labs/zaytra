/**
 * GraphQL type definition generator for query builders.
 *
 * Generates GraphQL input types for filtering and ordering from FluentQueryBuilder.
 *
 * @example
 * ```ts
 * const teamQuery = createQuery(teams);
 *
 * // Generate GraphQL type definitions
 * const typeDefs = generateGraphQLTypes(teamQuery, "Team");
 *
 * // Output:
 * // input TeamWhereInput { ... }
 * // input TeamOrderInput { ... }
 * // enum TeamOrderField { ... }
 * ```
 */

import type { Table } from "drizzle-orm";
import type { FluentQueryBuilder } from "./builder/fluent-query-builder.js";
import type { RelayQueryBuilder, CursorQueryBuilder } from "./builder/pagination-query-builder.js";
import type { FluentFieldsDef } from "./builder/fluent-types.js";
import type { FieldsDef, Selectable } from "./types.js";

/**
 * Drizzle ORM symbol for accessing columns
 */
const DrizzleColumns = Symbol.for("drizzle:Columns");

/**
 * Column info from Drizzle table
 */
type DrizzleColumnInfo = {
  name: string;
  dataType: string;
  withTimezone?: boolean;
  columnType: string;
};

// =============================================================================
// Types
// =============================================================================

export type GraphQLFieldType =
  | "ID"
  | "String"
  | "Int"
  | "Float"
  | "Boolean"
  | "DateTime"
  | "CalendarDate"
  | "LocalDateTime"
  | "JSON";

export type GraphQLGeneratorOptions = {
  /**
   * Include base filter types (StringFilter, IntFilter, etc.)
   * Set to false if you already have them defined elsewhere.
   * @default true
   */
  includeBaseTypes?: boolean;

  /**
   * Field type overrides (e.g., { id: "ID", createdAt: "DateTime" })
   */
  fieldTypes?: Record<string, GraphQLFieldType>;

  /**
   * Fields to exclude from generated types
   */
  excludeFields?: string[];

  /**
   * Custom scalar name for JSON type
   * @default "JSON"
   */
  jsonScalar?: string;

  /**
   * Custom scalar name for DateTime type
   * @default "DateTime"
   */
  dateTimeScalar?: string;

  /**
   * Add descriptions to generated types
   * @default true
   */
  includeDescriptions?: boolean;

  /**
   * Base GraphQL type names for relations: a JOIN field gets `<Name>WhereInput`, a `hasMany`
   * relation gets `<Owner><Field>RelationFilter` with quantifiers over `<Name>WhereInput`.
   * Relations without a name do not get into the schema; relations never get into sorting.
   *
   * @example { primarySection: "Section", subtasks: "Subtask" }
   */
  relationTypes?: Record<string, string>;
};

// =============================================================================
// Base GraphQL filter types
// =============================================================================

function temporalFilter(name: string) {
  return `"""Filter operators for ${name} fields"""
input ${name}Filter {
  """Equals"""
  _eq: ${name}
  """Not equals"""
  _neq: ${name}
  """Greater than (after)"""
  _gt: ${name}
  """Greater than or equal (on or after)"""
  _gte: ${name}
  """Less than (before)"""
  _lt: ${name}
  """Less than or equal (on or before)"""
  _lte: ${name}
  """In array"""
  _in: [${name}!]
  """Not in array"""
  _notIn: [${name}!]
  """Is null"""
  _is: Boolean
  """Is not null"""
  _isNot: Boolean
  """Between range (inclusive)"""
  _between: [${name}!]
}`;
}
const BASE_FILTER_TYPES = `
"""Filter operators for String fields"""
input StringFilter {
  """Equals"""
  _eq: String
  """Not equals"""
  _neq: String
  """In array"""
  _in: [String!]
  """Not in array"""
  _notIn: [String!]
  """Is null"""
  _is: Boolean
  """Is not null"""
  _isNot: Boolean
  """Contains substring (case-sensitive)"""
  _contains: String
  """Contains substring (case-insensitive)"""
  _containsi: String
  """Does not contain substring (case-sensitive)"""
  _notContains: String
  """Does not contain substring (case-insensitive)"""
  _notContainsi: String
  """Starts with (case-sensitive)"""
  _startsWith: String
  """Starts with (case-insensitive)"""
  _startsWithi: String
  """Ends with (case-sensitive)"""
  _endsWith: String
  """Ends with (case-insensitive)"""
  _endsWithi: String
}

"""Filter operators for ID fields"""
input IDFilter {
  """Equals"""
  _eq: ID
  """Not equals"""
  _neq: ID
  """In array"""
  _in: [ID!]
  """Not in array"""
  _notIn: [ID!]
  """Is null"""
  _is: Boolean
  """Is not null"""
  _isNot: Boolean
}

"""Filter operators for Int fields"""
input IntFilter {
  """Equals"""
  _eq: Int
  """Not equals"""
  _neq: Int
  """Greater than"""
  _gt: Int
  """Greater than or equal"""
  _gte: Int
  """Less than"""
  _lt: Int
  """Less than or equal"""
  _lte: Int
  """In array"""
  _in: [Int!]
  """Not in array"""
  _notIn: [Int!]
  """Is null"""
  _is: Boolean
  """Is not null"""
  _isNot: Boolean
  """Between range (inclusive)"""
  _between: [Int!]
}

"""Filter operators for Float fields"""
input FloatFilter {
  """Equals"""
  _eq: Float
  """Not equals"""
  _neq: Float
  """Greater than"""
  _gt: Float
  """Greater than or equal"""
  _gte: Float
  """Less than"""
  _lt: Float
  """Less than or equal"""
  _lte: Float
  """In array"""
  _in: [Float!]
  """Not in array"""
  _notIn: [Float!]
  """Is null"""
  _is: Boolean
  """Is not null"""
  _isNot: Boolean
  """Between range (inclusive)"""
  _between: [Float!]
}

"""Filter operators for Boolean fields"""
input BooleanFilter {
  """Equals"""
  _eq: Boolean
  """Not equals"""
  _neq: Boolean
  """Is null"""
  _is: Boolean
  """Is not null"""
  _isNot: Boolean
}

${["DateTime", "LocalDateTime", "CalendarDate"].map(temporalFilter).join("\n\n")}

"""Sort direction"""
enum SortDirection {
  asc
  desc
}
`;

// =============================================================================
// Type inference from Drizzle column types
// =============================================================================

/**
 * Map Drizzle columnType to GraphQL type
 */
const COLUMN_TYPE_MAP: Record<string, GraphQLFieldType> = {
  // UUID -> ID
  PgUUID: "ID",

  // Text types -> String
  PgText: "String",
  PgVarchar: "String",
  PgChar: "String",
  PgCitext: "String",

  // Integer types -> Int
  PgInteger: "Int",
  PgSmallInt: "Int",
  PgBigInt53: "Int",
  PgBigInt64: "String", // BigInt64 can overflow JS number
  PgSerial: "Int",
  PgSmallSerial: "Int",
  PgBigSerial53: "Int",
  PgBigSerial64: "String",

  // Float types -> Float
  PgReal: "Float",
  PgDoublePrecision: "Float",
  PgNumeric: "Float", // numeric is string in drizzle but Float in GraphQL makes sense

  // Boolean -> Boolean
  PgBoolean: "Boolean",

  // Date/Time types -> DateTime
  PgDate: "CalendarDate",
  PgDateString: "CalendarDate",
  PgTime: "String", // Time without date is just string
  PgInterval: "String",

  // JSON types -> JSON
  PgJson: "JSON",
  PgJsonb: "JSON",

  // Array types -> String (simplified)
  PgArray: "String",

  // Enum -> String (could be improved)
  PgEnumColumn: "String",
};

/**
 * Extract columns info from Drizzle table
 */
function extractColumnsFromTable(table: Table): Record<string, DrizzleColumnInfo> {
  const tableAny = table as unknown as Record<
    symbol,
    Record<string, DrizzleColumnInfo> | undefined
  >;
  const view = (table as unknown as Record<symbol, unknown>)[
    Symbol.for("drizzle:ViewBaseConfig")
  ] as { selectedFields?: Record<string, DrizzleColumnInfo> } | undefined;
  return tableAny[DrizzleColumns] ?? view?.selectedFields ?? {};
}

/**
 * Get GraphQL type from Drizzle column type
 */
function getGraphQLTypeFromColumn({
  columnType,
  withTimezone,
}: DrizzleColumnInfo): GraphQLFieldType {
  if (columnType === "PgTimestamp" || columnType === "PgTimestampString") {
    return withTimezone ? "DateTime" : "LocalDateTime";
  }
  return COLUMN_TYPE_MAP[columnType] ?? "String";
}

/**
 * Field info with name and type
 */
export type FieldInfo = {
  name: string;
  graphqlType: GraphQLFieldType;
  columnType: string;
};

/** A query relation: JOIN (many-to-one) or `hasMany`. */
export type RelationInfo = {
  name: string;
  kind: "join" | "many";
};

/**
 * Extract relation fields (JOIN and hasMany) from a query builder
 */
function extractRelations(query: unknown): RelationInfo[] {
  const fieldsDef =
    typeof query === "object" &&
    query !== null &&
    typeof (query as { getFieldsDef?: unknown }).getFieldsDef === "function"
      ? (
          query as { getFieldsDef(): Record<string, { join?: unknown; many?: unknown }> }
        ).getFieldsDef()
      : {};
  return Object.entries(fieldsDef).flatMap(([name, definition]): RelationInfo[] => {
    if (definition.many) {
      return [{ name, kind: "many" }];
    }
    if (definition.join) {
      return [{ name, kind: "join" }];
    }
    return [];
  });
}

function pascalCase(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function getFilterType(fieldType: GraphQLFieldType): string {
  switch (fieldType) {
    case "ID":
      return "IDFilter";
    case "String":
      return "StringFilter";
    case "Int":
      return "IntFilter";
    case "Float":
      return "FloatFilter";
    case "Boolean":
      return "BooleanFilter";
    case "DateTime":
    case "LocalDateTime":
    case "CalendarDate":
      return fieldType + "Filter";
    case "JSON":
      return "StringFilter"; // JSON fields use string filter for simple cases
    default:
      return "StringFilter";
  }
}

// =============================================================================
// Generator functions
// =============================================================================

/**
 * Resolve FluentQueryBuilder from any query type
 */
// oxlint-disable-next-line typescript/no-explicit-any
function resolveFluentQuery(query: any): any {
  // Check if this is RelayQueryBuilder or CursorQueryBuilder
  // They have getQueryBuilder that returns FluentQueryBuilder
  if (typeof query.getQueryBuilder === "function") {
    const inner = query.getQueryBuilder();
    // If the inner has getTable, it's a FluentQueryBuilder
    if (typeof inner.getTable === "function") {
      return inner;
    }
  }
  return query;
}

/**
 * Extract field info (name + type) from a query builder
 */
function extractFieldsWithTypes<Q>(query: Q): FieldInfo[] {
  if (typeof query !== "object" || query === null) {
    return [];
  }

  // oxlint-disable-next-line typescript/no-explicit-any
  const queryAny = query as any;

  // Get field names from snapshot
  let fieldNames: string[] = [];
  if (typeof queryAny.getSnapshot === "function") {
    const snapshot = queryAny.getSnapshot();
    const relations = new Set(extractRelations(query).map((relation) => relation.name));
    fieldNames = ((snapshot.fields ?? []) as string[]).filter((name) => !relations.has(name));
  }

  // Get table to extract column types
  let table: Table | null = null;
  if (typeof queryAny.getTable === "function") {
    table = queryAny.getTable();
  }

  if (!table) {
    // Fallback: return fields without type info
    return fieldNames.map((name) => ({
      name,
      graphqlType: "String" as GraphQLFieldType,
      columnType: "unknown",
    }));
  }

  // Extract column types from table
  const columns = extractColumnsFromTable(table);

  return fieldNames.map((name) => {
    const column = columns[name];
    if (column) {
      return {
        name,
        graphqlType: getGraphQLTypeFromColumn(column),
        columnType: column.columnType,
      };
    }
    return {
      name,
      graphqlType: "String" as GraphQLFieldType,
      columnType: "unknown",
    };
  });
}

/**
 * Generate WhereInput type for a query builder
 */
function generateWhereInput(
  name: string,
  fields: FieldInfo[],
  options: GraphQLGeneratorOptions,
  relations: RelationInfo[] = [],
): string {
  const {
    fieldTypes = {},
    excludeFields = [],
    includeDescriptions = true,
    relationTypes = {},
  } = options;

  const filteredFields = fields.filter((f) => !excludeFields.includes(f.name));

  const fieldDefs = filteredFields.map((field) => {
    // Override from options takes precedence, otherwise use inferred type
    const fieldType = fieldTypes[field.name] ?? field.graphqlType;
    const filterType = getFilterType(fieldType);
    const desc = includeDescriptions ? `  """Filter by ${field.name}"""\n` : "";
    return `${desc}  ${field.name}: ${filterType}`;
  });

  const relationFilters: string[] = [];
  for (const relation of relations) {
    const target = relationTypes[relation.name];
    if (!target || excludeFields.includes(relation.name)) {
      continue;
    }
    if (relation.kind === "join") {
      const desc = includeDescriptions ? `  """Filter by related ${relation.name}"""\n` : "";
      fieldDefs.push(`${desc}  ${relation.name}: ${target}WhereInput`);
      continue;
    }
    const filterName = `${name}${pascalCase(relation.name)}RelationFilter`;
    const desc = includeDescriptions ? `  """Filter by related ${relation.name} rows"""\n` : "";
    fieldDefs.push(`${desc}  ${relation.name}: ${filterName}`);
    relationFilters.push(generateRelationFilter(name, relation.name, filterName, target, options));
  }

  const desc = includeDescriptions ? `"""Filter conditions for ${name}"""\n` : "";

  const andDesc = includeDescriptions ? `  """Logical AND of multiple conditions"""\n` : "";
  const orDesc = includeDescriptions ? `  """Logical OR of multiple conditions"""\n` : "";
  const notDesc = includeDescriptions ? `  """Negate the condition"""\n` : "";

  return `${desc}input ${name}WhereInput {
${andDesc}  _and: [${name}WhereInput!]
${orDesc}  _or: [${name}WhereInput!]
${notDesc}  _not: ${name}WhereInput
${fieldDefs.join("\n")}
}${relationFilters.map((filter) => `\n\n${filter}`).join("")}`;
}

/**
 * Generate quantifier input for a hasMany relation
 */
function generateRelationFilter(
  owner: string,
  relation: string,
  filterName: string,
  target: string,
  options: GraphQLGeneratorOptions,
): string {
  const { includeDescriptions = true } = options;
  const line = (description: string, field: string) =>
    `${includeDescriptions ? `  """${description}"""\n` : ""}  ${field}: ${target}WhereInput`;
  const desc = includeDescriptions ? `"""Quantifiers for ${owner}.${relation}"""\n` : "";
  return `${desc}input ${filterName} {
${line("At least one related row matches", "_some")}
${line("Every related row matches; true when there are no rows", "_every")}
${line("No related row matches", "_none")}
}`;
}

/**
 * Generate OrderByInput type for a query builder
 */
function generateOrderByInput(
  name: string,
  fields: FieldInfo[],
  options: GraphQLGeneratorOptions,
): string {
  const { excludeFields = [], includeDescriptions = true } = options;

  const filteredFields = fields.filter((f) => !excludeFields.includes(f.name));

  const enumValues = filteredFields.map((field) => {
    const desc = includeDescriptions ? `  """Sort by ${field.name}"""\n` : "";
    return `${desc}  ${field.name}`;
  });

  const desc = includeDescriptions ? `"""Fields available for sorting ${name}"""\n` : "";

  const enumDef = `${desc}enum ${name}OrderField {
${enumValues.join("\n")}
}`;

  const inputDesc = includeDescriptions ? `"""Ordering configuration for ${name}"""\n` : "";

  const inputDef = `${inputDesc}input ${name}OrderByInput {
  """Field to order by"""
  field: ${name}OrderField!
  """Sort direction"""
  direction: SortDirection!
}`;

  return `${enumDef}\n\n${inputDef}`;
}

/**
 * Generate pagination input with filtering and ordering
 */
function generateQueryInput(name: string, options: GraphQLGeneratorOptions): string {
  const { includeDescriptions = true } = options;

  const desc = includeDescriptions
    ? `"""Query input for ${name} with filtering, ordering, and pagination"""\n`
    : "";

  return `${desc}input ${name}QueryInput {
  """Filter conditions"""
  where: ${name}WhereInput
  """Sort order (can specify multiple)"""
  orderBy: [${name}OrderByInput!]
  """Number of items to return"""
  limit: Int
  """Number of items to skip"""
  offset: Int
}`;
}

/**
 * Generate Relay-style pagination input
 */
function generateRelayInput(name: string, options: GraphQLGeneratorOptions): string {
  const { includeDescriptions = true } = options;

  const desc = includeDescriptions ? `"""Relay-style pagination input for ${name}"""\n` : "";

  return `${desc}input ${name}ConnectionInput {
  """Returns the first n items"""
  first: Int
  """Returns items after this cursor"""
  after: String
  """Returns the last n items"""
  last: Int
  """Returns items before this cursor"""
  before: String
  """Filter conditions"""
  where: ${name}WhereInput
  """Sort order"""
  orderBy: [${name}OrderByInput!]
}`;
}

// =============================================================================
// Main API
// =============================================================================

export type GeneratedGraphQLTypes = {
  /** All type definitions as a single string */
  typeDefs: string;
  /** Base filter types (StringFilter, IntFilter, etc.) */
  baseTypes: string;
  /** WhereInput type definition */
  whereInput: string;
  /** OrderByInput and enum definitions */
  orderByInput: string;
  /** Combined query input */
  queryInput: string;
  /** Relay-style connection input */
  relayInput: string;
  /** List of field names */
  fields: string[];
};

/**
 * Generate GraphQL type definitions from a query builder
 *
 * @param query - FluentQueryBuilder, RelayQueryBuilder, or CursorQueryBuilder
 * @param name - Base name for generated types (e.g., "Team" -> TeamWhereInput)
 * @param options - Generator options
 * @returns Generated GraphQL type definitions
 *
 * @example
 * ```ts
 * const teamQuery = createQuery(teams);
 *
 * const types = generateGraphQLTypes(teamQuery, "Team");
 * console.log(types.typeDefs);
 *
 * // Or include only specific parts:
 * console.log(types.whereInput);
 * console.log(types.orderByInput);
 * ```
 */
export function generateGraphQLTypes<
  T extends Selectable,
  Fields extends FluentFieldsDef,
  InferredFields extends FieldsDef,
  Types,
>(
  query:
    | FluentQueryBuilder<T, Fields, InferredFields, Types>
    | RelayQueryBuilder<T, Fields, InferredFields, Types>
    | CursorQueryBuilder<T, Fields, InferredFields, Types>,
  name: string,
  options: GraphQLGeneratorOptions = {},
): GeneratedGraphQLTypes {
  const { includeBaseTypes = true } = options;

  // Extract fields with types from query
  const fluentQuery = resolveFluentQuery(query);
  const fieldsWithTypes = extractFieldsWithTypes(fluentQuery);

  // Generate type definitions
  const baseTypes = BASE_FILTER_TYPES.trim();
  const whereInput = generateWhereInput(
    name,
    fieldsWithTypes,
    options,
    extractRelations(fluentQuery),
  );
  const orderByInput = generateOrderByInput(name, fieldsWithTypes, options);
  const queryInput = generateQueryInput(name, options);
  const relayInput = generateRelayInput(name, options);

  // Combine all types
  const parts: string[] = [];
  if (includeBaseTypes) {
    parts.push(baseTypes);
  }
  parts.push(whereInput);
  parts.push(orderByInput);
  parts.push(queryInput);
  parts.push(relayInput);

  return {
    typeDefs: parts.join("\n\n"),
    baseTypes,
    whereInput,
    orderByInput,
    queryInput,
    relayInput,
    fields: fieldsWithTypes.map((f) => f.name),
  };
}

/**
 * Generate only the base filter types (StringFilter, IntFilter, etc.)
 *
 * Use this once in your schema if you have multiple entities using filters.
 *
 * @example
 * ```ts
 * const baseTypes = generateBaseFilterTypes();
 * // Add to your schema once
 * ```
 */
export function generateBaseFilterTypes(): string {
  return BASE_FILTER_TYPES.trim();
}

/**
 * Generate only WhereInput for a query builder
 *
 * @example
 * ```ts
 * const whereInput = generateWhereInputType(teamQuery, "Team");
 * // input TeamWhereInput { ... }
 * ```
 */
export function generateWhereInputType<
  T extends Selectable,
  Fields extends FluentFieldsDef,
  InferredFields extends FieldsDef,
  Types,
>(
  query:
    | FluentQueryBuilder<T, Fields, InferredFields, Types>
    | RelayQueryBuilder<T, Fields, InferredFields, Types>
    | CursorQueryBuilder<T, Fields, InferredFields, Types>,
  name: string,
  options: GraphQLGeneratorOptions = {},
): string {
  const fluentQuery = resolveFluentQuery(query);
  const fields = extractFieldsWithTypes(fluentQuery);

  return generateWhereInput(name, fields, options, extractRelations(fluentQuery));
}

/**
 * Generate only OrderByInput for a query builder
 *
 * @example
 * ```ts
 * const orderInput = generateOrderByInputType(teamQuery, "Team");
 * // enum TeamOrderField { ... }
 * // input TeamOrderByInput { ... }
 * ```
 */
export function generateOrderByInputType<
  T extends Selectable,
  Fields extends FluentFieldsDef,
  InferredFields extends FieldsDef,
  Types,
>(
  query:
    | FluentQueryBuilder<T, Fields, InferredFields, Types>
    | RelayQueryBuilder<T, Fields, InferredFields, Types>
    | CursorQueryBuilder<T, Fields, InferredFields, Types>,
  name: string,
  options: GraphQLGeneratorOptions = {},
): string {
  const fluentQuery = resolveFluentQuery(query);
  const fields = extractFieldsWithTypes(fluentQuery);

  return generateOrderByInput(name, fields, options);
}
