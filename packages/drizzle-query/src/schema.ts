import type { FluentFieldsDef } from "./builder/fluent-types.js";
import { getTableColumns, type Table, type Column } from "drizzle-orm";
import type {
  FieldsDef,
  InferFieldsDef,
  InferFieldTypes,
  SchemaWithFields,
  SchemaWithTypes,
  Selectable,
} from "./types.js";
import { UnknownFieldError } from "./errors.js";
import type { QuerySource } from "./subquery.js";
import type { PreparedWhere } from "./builder/prepare-where.js";

/**
 * Aliased table type - a table with columns accessible by name
 */
export type AliasedTable = Table & Record<string, Column>;

/**
 * Join type
 */
export type JoinType = "left" | "right" | "inner" | "full";

function asObjectSchema(
  schema: ObjectSchema<any, any, any, any>,
): ObjectSchema<any, any, any, any> {
  return schema;
}

/**
 * Join configuration for a field
 */
export type Join = {
  /** Join type (default: 'left') */
  type?: JoinType;
  /** Target schema for the join (lazy reference to avoid circular dependencies) */
  schema: () => ObjectSchema<Selectable, string>;
  /** Field name in target schema to join on */
  column: string;
  /** Composite key fields */
  composite?: Array<{
    field: string;
    column: string;
  }>;
  /**
   * Additional correlation pairs: target field → owner field. Written into `ON`, so a mismatch (for
   * example, another project) yields `NULL` in the target fields instead of dropping the row.
   */
  on?: Readonly<Record<string, string>>;
  /** Trusted condition of the target scope (for example, soft delete). Written into `ON`. */
  where?: unknown;
  /** Target source for preparing the scope's `where`: mappers and one-to-many relations. */
  source?: () => QuerySource;
};

/**
 * Field configuration in schema
 */
export type FieldConfig = {
  /** Column name in the table */
  column: string;
  /** Join configuration */
  join?: Join;
};

/**
 * Schema configuration with typed fields
 */
export type SchemaConfig<T extends Selectable, F extends string = string> = {
  /** Source table or view */
  table: T;
  /** Table name (for aliasing) */
  tableName: string;
  /** Field configurations */
  fields: Record<F, FieldConfig>;
  /** Default fields to select */
  defaultFields?: F[];
  /** Default order */
  defaultOrder?: F[];
};

/**
 * Object schema for query building (matches goqutil.ObjectSchema)
 * @template T - Drizzle table or view type
 * @template F - Field names (union of string literals)
 * @template Fields - Nested fields structure for type-safe path access
 * @template Types - Inferred field types from table columns
 */
export class ObjectSchema<
  T extends Selectable = Selectable,
  F extends string = string,
  Fields extends FieldsDef = FieldsDef,
  Types = T["$inferSelect"],
  Defs extends FluentFieldsDef = FluentFieldsDef,
>
  implements SchemaWithFields<Fields>, SchemaWithTypes<T, Types>
{
  readonly table: T;
  readonly tableName: string;
  readonly fields: Map<string, FieldConfig>;
  readonly fieldNames: F[];
  readonly defaultFields: F[];
  readonly defaultOrder: F[];
  readonly cacheKey: string;
  private readonly pathCache = new Map<string, FieldConfig[]>();
  private readonly notNullCache = new Map<string, boolean>();

  /**
   * Type-level field structure for nested path inference.
   * This property exists only at the type level and is not used at runtime.
   */
  declare readonly __fields: Fields;

  /** Column metadata for typed runtime subqueries. */
  declare readonly __fieldDefinitions: Defs;

  /**
   * Type-level table reference for type inference.
   */
  declare readonly __table: T;

  /**
   * Type-level field types mapping for result inference.
   */
  declare readonly __types: Types;

  constructor(config: SchemaConfig<T, F>, cacheKey: string) {
    this.table = config.table;
    this.tableName = config.tableName;
    this.fields = new Map(Object.entries(config.fields));
    this.fieldNames = Object.keys(config.fields) as F[];
    this.defaultFields = config.defaultFields ?? [];
    this.defaultOrder = config.defaultOrder ?? [];
    this.cacheKey = cacheKey;
  }

  /**
   * Get field configuration by name
   */
  getField(name: string): FieldConfig | undefined {
    return this.fields.get(name);
  }

  /**
   * Check if field has a join
   */
  hasJoin(name: string): boolean {
    const field = this.fields.get(name);
    return field?.join !== undefined;
  }

  /**
   * Get join for a field
   */
  getJoin(name: string): Join | undefined {
    return this.fields.get(name)?.join;
  }

  /**
   * Get the target schema for a join
   */
  getJoinSchema(name: string): ObjectSchema<Selectable, string> | undefined {
    const join = this.getJoin(name);
    if (!join) {
      return undefined;
    }

    return join.schema();
  }

  /**
   * The path value is guaranteed to be non-NULL: a path without relations (a LEFT JOIN may yield
   * NULL), and the table column is declared `notNull`. For views and unknown columns the answer is
   * `false`.
   */
  isNotNullPath(path: string): boolean {
    const cached = this.notNullCache.get(path);
    if (cached !== undefined) {
      return cached;
    }
    let result = false;
    try {
      const configs = this.resolveFieldPath(path);
      if (configs.length === 1 && !configs[0].join) {
        result = isNotNullColumn(this.table, configs[0].column);
      }
    } catch {
      result = false;
    }
    this.notNullCache.set(path, result);
    return result;
  }

  resolveFieldPath(path: string): FieldConfig[] {
    const cached = this.pathCache.get(path);
    if (cached) {
      return cached;
    }

    const segments = path.split(".");
    const configs: FieldConfig[] = [];
    // oxlint-disable-next-line typescript/no-explicit-any
    let currentSchema = asObjectSchema(this);

    for (const segment of segments) {
      const field = currentSchema.getField(segment);
      if (!field) {
        throw new UnknownFieldError(segment);
      }

      configs.push(field);

      if (field.join) {
        currentSchema = field.join.schema();
      }
    }

    this.pathCache.set(path, configs);
    return configs;
  }
}

function isNotNullColumn(table: Selectable, columnName: string): boolean {
  let columns: Record<string, Column>;
  try {
    columns = getTableColumns(table as Table);
  } catch {
    return false;
  }
  const column = Object.values(columns).find((item) => item.name === columnName);
  return column?.notNull === true;
}

const schemaCache = new WeakMap<Selectable, Map<string, ObjectSchema>>();

// The relation scope condition is compared by identity: the value is frozen at declaration.
const scopeWhereIds = new WeakMap<object, number>();
let nextScopeWhereId = 0;

function joinScopeKey(join: Join): string {
  const on = join.on
    ? Object.entries(join.on)
        .map(([target, owner]) => `${target}=${owner}`)
        .sort()
        .join("|")
    : "";
  let where = "";
  if (typeof join.where === "object" && join.where !== null) {
    let id = scopeWhereIds.get(join.where);
    if (id === undefined) {
      id = ++nextScopeWhereId;
      scopeWhereIds.set(join.where, id);
    }
    where = `w${id}`;
  }
  return `${on}:${where}`;
}

function getSchemaCacheKey(
  fields: Record<string, FieldConfig>,
  tableName: string,
  table: Selectable,
): string {
  const metadata = table as unknown as Record<symbol, unknown>;
  const view = metadata[Symbol.for("drizzle:ViewBaseConfig")] as
    { schema?: string; name: string } | undefined;
  const sourceKey = JSON.stringify({
    kind: view ? "view" : "table",
    schema: view?.schema ?? metadata[Symbol.for("drizzle:Schema")] ?? null,
    name: view?.name ?? metadata[Symbol.for("drizzle:OriginalName")] ?? tableName,
  });
  const normalized = Object.entries(fields)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, field]) => {
      if (!field.join) {
        return `${name}:${field.column}:field`;
      }
      const targetSchema = field.join.schema();
      const compositeKey = field.join.composite
        ? field.join.composite
            .map((c) => `${c.field}:${c.column}`)
            .sort()
            .join("|")
        : "";
      const targetKey = targetSchema.cacheKey ?? targetSchema.tableName;
      return `${name}:${field.column}:join:${field.join.type ?? "left"}:${field.join.column}:${targetKey}:${compositeKey}:${joinScopeKey(field.join)}`;
    });
  return `${sourceKey}|${tableName}|${normalized.join(",")}`;
}

/**
 * Create an object schema with typed field names and nested path support.
 *
 * The schema automatically infers nested field structures from join configurations,
 * enabling full autocomplete for nested paths like "items.task.title".
 *
 * @example
 * ```ts
 * const translationSchema = createSchema({
 *   table: translation,
 *   tableName: "translation",
 *   fields: {
 *     entityId: { column: "entity_id" },
 *     value: { column: "value" },
 *     searchValue: { column: "search_value" },
 *   }
 * });
 *
 * const taskSchema = createSchema({
 *   table: task,
 *   tableName: "task",
 *   fields: {
 *     id: { column: "id" },
 *     handle: { column: "handle" },
 *     translation: {
 *       column: "id",
 *       join: {
 *         type: "left",
 *         schema: () => translationSchema,
 *         column: "entityId",
 *       }
 *     }
 *   }
 * });
 *
 * // Query with nested fields - join is added automatically:
 * // Full autocomplete for "translation.value", "translation.searchValue", etc.
 * // qb.buildSelectSql({
 * //   select: ["id", "handle", "translation.value"],
 * //   where: { translation: { value: { $iLike: "%test%" } } },
 * //   order: ["translation.value:asc"]
 * // })
 * ```
 */
export function createSchema<
  T extends Selectable,
  const Config extends Record<string, FieldConfig>,
>(
  config: Omit<SchemaConfig<T, string>, "fields"> & { fields: Config },
): ObjectSchema<T, keyof Config & string, InferFieldsDef<Config>, InferFieldTypes<T, Config>> {
  let cacheForTable = schemaCache.get(config.table);
  if (!cacheForTable) {
    cacheForTable = new Map();
    schemaCache.set(config.table, cacheForTable);
  }

  const cacheKey = getSchemaCacheKey(config.fields, config.tableName, config.table);
  const cached = cacheForTable.get(cacheKey);
  if (cached) {
    return cached as ObjectSchema<
      T,
      keyof Config & string,
      InferFieldsDef<Config>,
      InferFieldTypes<T, Config>
    >;
  }

  const schema = new ObjectSchema(config as SchemaConfig<T, keyof Config & string>, cacheKey);
  cacheForTable.set(cacheKey, schema);
  return schema as ObjectSchema<
    T,
    keyof Config & string,
    InferFieldsDef<Config>,
    InferFieldTypes<T, Config>
  >;
}

/**
 * Join information collected during query building
 */
export type JoinInfo = {
  type: JoinType;
  sourceTable: AliasedTable;
  targetTable: AliasedTable;
  conditions: Array<{
    sourceCol: string;
    targetCol: string;
  }>;
  /** Target scope condition, rendered into `ON` in the scope of the joined table. */
  scope?: JoinScopeInfo;
};

export type JoinScopeInfo = {
  schema: ObjectSchema;
  where: PreparedWhere;
  /** Depth and path of the joined table: they determine its alias. */
  depth: number;
  path: string;
};

/**
 * Generate table alias with depth prefix (matches goqutil.TPrefix)
 */
export function tablePrefix(tableName: string, depth: number): string {
  // Replace dots with underscores to avoid invalid SQL identifiers
  // (e.g., "workload.task" -> "workload_task")
  const safeName = tableName.replace(/\./g, "_");
  return `t${depth}_${safeName}`;
}
