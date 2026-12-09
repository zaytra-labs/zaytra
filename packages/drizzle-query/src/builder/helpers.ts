import type { Column, GetColumnData, SQL } from "drizzle-orm";
import type {
  JoinType,
  FluentFieldsDef,
  FluentQueryBuilderLike,
  ToFieldsDef,
} from "./fluent-types.js";
import type { LocalScalarPaths, RuntimeWhereInput } from "../subquery-types.js";
import { copyRuntimeInput } from "../subquery.js";

/**
 * SQL.Aliased type from drizzle-orm
 */
interface SQLAliased {
  fieldAlias: string;
  sql?: SQL;
}

/**
 * Check if value is SQL.Aliased (has fieldAlias)
 */
function isSQLAliased(value: unknown): value is SQLAliased {
  return (
    typeof value === "object" &&
    value !== null &&
    "fieldAlias" in value &&
    typeof (value as SQLAliased).fieldAlias === "string"
  );
}

/**
 * Column or SQL.Aliased - represents a field from a view
 */
type ColumnOrAliased = Column | SQL.Aliased;

export type FieldColumnValue<C> = C extends Column
  ? GetColumnData<C>
  : C extends SQL.Aliased<infer Value>
    ? Value
    : never;

/**
 * Simple field definition (no join)
 */
export type SimpleFieldDefinition<Value = unknown> = {
  readonly __columnValue?: Value;
  column: string;
  join?: undefined;
};

/**
 * Field definition with join
 */
export type JoinFieldDefinition<
  TFields extends FluentFieldsDef,
  Value = unknown,
  Kind extends JoinType = JoinType,
> = {
  readonly __columnValue?: Value;
  column: string;
  join: JoinDefinition<TFields, Kind>;
};

/**
 * Field definition - either simple or with join
 */
export type FieldDefinition<TJoinFields extends FluentFieldsDef | undefined = undefined> =
  TJoinFields extends FluentFieldsDef ? JoinFieldDefinition<TJoinFields> : SimpleFieldDefinition;

/**
 * Join definition
 */
export type JoinDefinition<
  TFields extends FluentFieldsDef = FluentFieldsDef,
  Kind extends JoinType = JoinType,
> = {
  type: Kind;
  target: () => FluentQueryBuilderLike<TFields>;
  column: string;
  /** Additional correlation pairs: target field → owner field. Written into `ON`. */
  on?: Readonly<Record<string, string>>;
  /** Trusted condition of the target scope. Written into `ON`. */
  where?: unknown;
};

/**
 * Scope of a single relation. The service defines its contents, including project and soft-delete
 * restrictions. The conditions are written into `ON`, not into `WHERE`: a row of another project or
 * a deleted row yields `NULL` in the target fields, just like a missing reference.
 */
export type JoinOptions<TFields extends FluentFieldsDef> = {
  /** Target field → owner field. */
  on?: Partial<Record<LocalScalarPaths<TFields>, string>>;
  where?: RuntimeWhereInput<ToFieldsDef<TFields>, TFields>;
};

/**
 * A one-to-many relation available only in `where` via the `_some`, `_every`, `_none` quantifiers.
 * It does not take part in select, order and JOIN: the filter compiles into a correlated EXISTS.
 */
export type ManyRelationDefinition<TFields extends FluentFieldsDef = FluentFieldsDef> = {
  target: () => FluentQueryBuilderLike<TFields>;
  /** Correlation pairs: target field → owner field. */
  on: Readonly<Record<string, string>>;
  /** A trusted condition that is always added to the subquery. */
  where?: unknown;
};

export type ManyFieldDefinition<TFields extends FluentFieldsDef = FluentFieldsDef> = {
  many: ManyRelationDefinition<TFields>;
  column?: undefined;
  join?: undefined;
};

export type HasManyOptions<TFields extends FluentFieldsDef> = {
  /**
   * Target field → owner field. Include `projectId` so that the subquery stays within the tenant.
   */
  on: Partial<Record<LocalScalarPaths<TFields>, string>>;
  where?: RuntimeWhereInput<ToFieldsDef<TFields>, TFields>;
};

/**
 * Declares a one-to-many relation for filtering.
 *
 * @example
 * ```ts
 * const tasksQuery = createQuery(tasks).extend({
 *   subtasks: hasMany(() => subtasksQuery, {
 *     on: { taskId: "id", projectId: "projectId" },
 *     where: { deletedAt: { _is: null } },
 *   }),
 * });
 *
 * await tasksQuery.execute(db, {
 *   where: { subtasks: { _some: { title: { _containsi: "red" } } } },
 * });
 * ```
 */
export function hasMany<TFields extends FluentFieldsDef>(
  target: FluentQueryBuilderLike<TFields> | (() => FluentQueryBuilderLike<TFields>),
  options: HasManyOptions<TFields>,
): ManyFieldDefinition<TFields> {
  const pairs = Object.entries(options.on).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string",
  );
  if (pairs.length === 0) {
    throw new Error("hasMany requires at least one correlation pair in `on`");
  }
  return {
    many: {
      target: typeof target === "function" ? target : () => target,
      on: Object.freeze(Object.fromEntries(pairs)),
      ...(options.where !== undefined ? { where: options.where } : {}),
    },
  };
}

/**
 * Field builder with fluent join methods
 */
export interface FieldBuilder<Value = unknown> extends SimpleFieldDefinition<Value> {
  /**
   * Add a left join to this field
   *
   * @example
   * ```ts
   * address: field(users.addressId).leftJoin(addressSchema, addresses.userId)
   *
   * // Relation scope in ON: the same project and a non-deleted row.
   * section: field(tasks.sectionId).leftJoin(sectionQuery, sections.id, {
   *   on: { projectId: "projectId" },
   *   where: { deletedAt: { _is: null } },
   * })
   * ```
   */
  leftJoin<TFields extends FluentFieldsDef>(
    target: FluentQueryBuilderLike<TFields>,
    column: ColumnOrAliased,
    options?: JoinOptions<TFields>,
  ): JoinFieldDefinition<TFields, Value, "left">;

  /**
   * Add an inner join to this field
   *
   * @example
   * ```ts
   * sprints: field(users.id).innerJoin(sprintsSchema, sprints.userId)
   * ```
   */
  innerJoin<TFields extends FluentFieldsDef>(
    target: FluentQueryBuilderLike<TFields>,
    column: ColumnOrAliased,
    options?: JoinOptions<TFields>,
  ): JoinFieldDefinition<TFields, Value, "inner">;

  /**
   * Add a right join to this field
   *
   * @example
   * ```ts
   * user: field(sprints.userId).rightJoin(usersSchema, users.id)
   * ```
   */
  rightJoin<TFields extends FluentFieldsDef>(
    target: FluentQueryBuilderLike<TFields>,
    column: ColumnOrAliased,
    options?: JoinOptions<TFields>,
  ): JoinFieldDefinition<TFields, Value, "right">;

  /**
   * Add a full join to this field
   *
   * @example
   * ```ts
   * related: field(items.relatedId).fullJoin(relatedSchema, related.id)
   * ```
   */
  fullJoin<TFields extends FluentFieldsDef>(
    target: FluentQueryBuilderLike<TFields>,
    column: ColumnOrAliased,
    options?: JoinOptions<TFields>,
  ): JoinFieldDefinition<TFields, Value, "full">;
}

function joinDefinition<TFields extends FluentFieldsDef, Kind extends JoinType>(
  type: Kind,
  target: FluentQueryBuilderLike<TFields>,
  joinColumn: ColumnOrAliased,
  options: JoinOptions<TFields> | undefined,
): JoinDefinition<TFields, Kind> {
  const on = options?.on
    ? Object.entries(options.on).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      )
    : [];
  return {
    type,
    target: () => target,
    column: getColumnName(joinColumn),
    ...(on.length > 0 ? { on: Object.freeze(Object.fromEntries(on)) } : {}),
    ...(options?.where !== undefined && options.where !== null
      ? { where: copyRuntimeInput(options.where, "join.where") }
      : {}),
  };
}

/**
 * Get the column name from a Column or SQL.Aliased
 */
function getColumnName(columnOrAliased: ColumnOrAliased): string {
  if (isSQLAliased(columnOrAliased)) {
    return columnOrAliased.fieldAlias;
  }
  return columnOrAliased.name;
}

/**
 * Create a field definition from a Drizzle column or SQL.Aliased
 *
 * @example
 * ```ts
 * // Simple field from table column:
 * const usersQuery = createQuery(users, {
 *   id: field(users.id),
 *   name: field(users.name),
 * });
 *
 * // Field from view with SQL.Aliased:
 * const statsQuery = createQuery(statsView, {
 *   displayName: field(statsView.displayName), // SQL.Aliased field
 * });
 *
 * // With join:
 * const usersQuery = createQuery(users, {
 *   id: field(users.id),
 *   address: field(users.addressId).leftJoin(addressSchema, addresses.userId),
 * });
 * ```
 */
export function field<C extends ColumnOrAliased>(column: C): FieldBuilder<FieldColumnValue<C>> {
  const columnName = getColumnName(column);

  return {
    column: columnName,
    join: undefined,
    leftJoin<TFields extends FluentFieldsDef>(
      target: FluentQueryBuilderLike<TFields>,
      joinColumn: ColumnOrAliased,
      options?: JoinOptions<TFields>,
    ): JoinFieldDefinition<TFields, FieldColumnValue<C>, "left"> {
      return {
        column: columnName,
        join: joinDefinition("left", target, joinColumn, options),
      };
    },
    innerJoin<TFields extends FluentFieldsDef>(
      target: FluentQueryBuilderLike<TFields>,
      joinColumn: ColumnOrAliased,
      options?: JoinOptions<TFields>,
    ): JoinFieldDefinition<TFields, FieldColumnValue<C>, "inner"> {
      return {
        column: columnName,
        join: joinDefinition("inner", target, joinColumn, options),
      };
    },
    rightJoin<TFields extends FluentFieldsDef>(
      target: FluentQueryBuilderLike<TFields>,
      joinColumn: ColumnOrAliased,
      options?: JoinOptions<TFields>,
    ): JoinFieldDefinition<TFields, FieldColumnValue<C>, "right"> {
      return {
        column: columnName,
        join: joinDefinition("right", target, joinColumn, options),
      };
    },
    fullJoin<TFields extends FluentFieldsDef>(
      target: FluentQueryBuilderLike<TFields>,
      joinColumn: ColumnOrAliased,
      options?: JoinOptions<TFields>,
    ): JoinFieldDefinition<TFields, FieldColumnValue<C>, "full"> {
      return {
        column: columnName,
        join: joinDefinition("full", target, joinColumn, options),
      };
    },
  };
}
