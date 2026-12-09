import { batchSize, executeSqlBatch, type BatchOptions } from "./batch-executor.js";
import type { RuntimeWhereInput } from "../subquery-types.js";
import type { QueryBuilderConfig } from "../types.js";
import type {
  DrizzleExecutor,
  FieldsDef,
  NestedPaths,
  NestedWhereInput,
  OrderByItem,
  Selectable,
} from "../types.js";
import type { SeekTransforms } from "../cursor/types.js";
import { createRelayBuilder } from "../cursor/relay-builder.js";
import {
  createBaseCursorBuilder,
  type BaseCursorResult,
  type CursorDirection,
} from "../cursor/base-builder.js";
import type { Connection } from "../cursor/connection.js";
import { FluentQueryBuilder } from "./fluent-query-builder.js";
import type { FluentFieldsDef, ToFieldsDef } from "./fluent-types.js";

// ============================================================================
// Relay Query
// ============================================================================

/**
 * Relay query builder configuration
 */
export type RelayQueryConfig = {
  /** Cursor type identifier (defaults to table name) */
  name?: string;
  /** Tie-breaker field for stable sorting (defaults to "id", throws if field doesn't exist) */
  tieBreaker?: string;
  /**
   * Transforms for seek values in cursors.
   * Use to convert between database values and cursor values (e.g., UUID ↔ Global ID).
   *
   * @example
   * ```ts
   * seekTransforms: {
   *   id: {
   *     encode: (uuid) => encodeGlobalId("zaytra", "File", uuid),
   *     decode: (globalId) => decodeGlobalId(globalId).id,
   *   }
   * }
   * ```
   */
  seekTransforms?: SeekTransforms;
};

/**
 * Relay query input with type-safe fields (first/after, last/before)
 */
export type RelayQueryInput<
  InferredFields extends FieldsDef,
  Defs extends FluentFieldsDef = FluentFieldsDef,
> = {
  /** Number of items to fetch (forward pagination) */
  first?: number | null;
  /** Cursor to start after (forward pagination) */
  after?: string | null;
  /** Number of items to fetch (backward pagination) */
  last?: number | null;
  /** Cursor to start before (backward pagination) */
  before?: string | null;
  /** Filter conditions */
  where?: RuntimeWhereInput<InferredFields, Defs> | null;
  /** A trusted service condition: added with AND, `where` limits do not apply to it. */
  scope?: RuntimeWhereInput<InferredFields, Defs> | null;
  /** Sort order */
  orderBy?: OrderByItem<NestedPaths<InferredFields>>[] | null;
  /** Fields to select */
  select?: NestedPaths<InferredFields>[] | null;
  /** Current filters for hash comparison */
  filters?: Record<string, unknown> | null;
};

/**
 * Count input - only where filter, no sorting or pagination
 */
export type CountInput<
  InferredFields extends FieldsDef,
  Defs extends FluentFieldsDef = FluentFieldsDef,
> = {
  /** Filter conditions */
  where?: RuntimeWhereInput<InferredFields, Defs> | null;
  /** A trusted service condition: added with AND, `where` limits do not apply to it. */
  scope?: RuntimeWhereInput<InferredFields, Defs> | null;
};

/**
 * Relay query result (Connection + filtersChanged)
 */
export type RelayQueryResult<T> = Connection<T> & {
  /** True if cursor was ignored due to filter change */
  filtersChanged: boolean;
};

/**
 * One connection of `executeConnections`: the page input and whether it needs `totalCount`.
 */
export type RelayConnectionKey<
  InferredFields extends FieldsDef,
  Defs extends FluentFieldsDef = FluentFieldsDef,
> = {
  input: RelayQueryInput<InferredFields, Defs>;
  withCount: boolean;
};

/**
 * Connection of `executeConnections`. `totalCount` is null unless the key asked for it.
 */
export type RelayConnectionResult<T> = Omit<RelayQueryResult<T>, "totalCount"> & {
  totalCount: number | null;
};

/**
 * Relay query snapshot for debugging/inspection
 */
export type RelayQuerySnapshot<InferredFields extends FieldsDef> = {
  name: string;
  tieBreaker: string;
  querySnapshot: {
    tableName: string;
    fields: (keyof InferredFields & string)[];
    config: Record<string, unknown>;
  };
};

/**
 * Relay Query Builder
 *
 * Wraps FluentQueryBuilder with Relay-style cursor pagination.
 * Uses first/after for forward pagination and last/before for backward pagination.
 *
 * @example
 * ```ts
 * const tasksPagination = createRelayQuery(tasksQuery, {
 *   tieBreaker: "id",
 * });
 *
 * const result = await tasksPagination.execute(db, {
 *   first: 10,
 *   where: { status: "active" },
 * });
 *
 * console.log(result.edges);
 * console.log(result.pageInfo);
 * ```
 */
export class RelayQueryBuilder<
  T extends Selectable,
  Fields extends FluentFieldsDef,
  InferredFields extends FieldsDef = ToFieldsDef<Fields>,
  Types = T["$inferSelect"],
> {
  private readonly queryBuilder: FluentQueryBuilder<T, Fields, InferredFields, Types>;
  private readonly cursorType: string;
  private readonly tieBreaker: string;
  private readonly seekTransforms?: SeekTransforms;

  constructor(
    queryBuilder: FluentQueryBuilder<T, Fields, InferredFields, Types>,
    config?: RelayQueryConfig,
  ) {
    const snapshot = queryBuilder.getSnapshot();
    const tieBreaker = config?.tieBreaker ?? "id";

    if (!snapshot.fields.includes(tieBreaker)) {
      throw new Error(
        `Tie-breaker field '${tieBreaker}' not found in schema. ` +
          `Available fields: ${snapshot.fields.join(", ")}`,
      );
    }

    this.queryBuilder = queryBuilder;
    this.cursorType = config?.name ?? queryBuilder.getTableName();
    this.tieBreaker = tieBreaker;
    this.seekTransforms = config?.seekTransforms;
  }

  /**
   * Execute Relay-paginated query
   *
   * @example
   * ```ts
   * const result = await pagination.execute(db, {
   *   first: 10,
   *   after: cursor,
   *   where: { status: "active" },
   * });
   * ```
   */
  async execute(
    db: DrizzleExecutor,
    input: RelayQueryInput<InferredFields, Fields>,
  ): Promise<RelayQueryResult<Types>> {
    const { builder, input: normalized } = this.prepare(input);
    return builder.query(db, normalized) as Promise<RelayQueryResult<Types>>;
  }

  async executeBatch(
    db: DrizzleExecutor,
    inputs: readonly RelayQueryInput<InferredFields, Fields>[],
    options?: BatchOptions,
  ): Promise<Array<RelayQueryResult<Types> | Error>> {
    batchSize(options);
    if (inputs.length === 0) {
      return [];
    }
    const builder = this.createBuilder();
    return builder.queryBatch(
      db,
      inputs.map((input) => this.normalize(input)),
      options,
    ) as Promise<Array<RelayQueryResult<Types> | Error>>;
  }

  /**
   * Executes pages and counts of a batch of connections. Positions match the keys. Invalid keys and
   * keys without `withCount` do not read the count; an error of one key stays at its position.
   */
  async executeConnections(
    db: DrizzleExecutor,
    keys: readonly RelayConnectionKey<InferredFields, Fields>[],
    options?: BatchOptions,
  ): Promise<Array<RelayConnectionResult<Types> | Error>> {
    const pages = await this.executeBatch(
      db,
      keys.map((key) => key.input),
      options,
    );
    const counted = keys.flatMap((key, index) =>
      key.withCount && !(pages[index] instanceof Error) ? [index] : [],
    );
    const counts = await this.countBatch(
      db,
      counted.map((index) => {
        const { where, scope } = keys[index]!.input;
        return { where, scope };
      }),
      options,
    );
    const countByIndex = new Map(counted.map((index, position) => [index, counts[position]!]));
    return pages.map((page, index) => {
      if (page instanceof Error) {
        return page;
      }
      const totalCount = countByIndex.get(index) ?? null;
      return totalCount instanceof Error ? totalCount : { ...page, totalCount };
    });
  }

  private createBuilder() {
    const schema = this.queryBuilder.getSchema();
    const snapshot = this.queryBuilder.getSnapshot();

    const queryConfig: QueryBuilderConfig = { maxSubqueryDepth: snapshot.config.maxSubqueryDepth };
    if (snapshot.config.maxLimit !== undefined) {
      queryConfig.maxLimit = snapshot.config.maxLimit;
    }
    if (snapshot.config.defaultLimit !== undefined) {
      queryConfig.defaultLimit = snapshot.config.defaultLimit;
    }

    return createRelayBuilder(
      // oxlint-disable-next-line typescript/no-explicit-any
      schema as any,
      {
        cursorType: this.cursorType,
        tieBreaker: this.tieBreaker as never,
        queryConfig: Object.keys(queryConfig).length > 0 ? queryConfig : undefined,
        seekTransforms: this.seekTransforms,
        source: this.queryBuilder.getQuerySource(),
      },
    );
  }

  private normalize(input: RelayQueryInput<InferredFields, Fields>) {
    const snapshot = this.queryBuilder.getSnapshot();

    // Merge order with default order from fluent builder
    let order = input.orderBy;
    if (!order && snapshot.config.defaultOrder) {
      order = [snapshot.config.defaultOrder];
    }

    // Resolve select with include/exclude from fluent builder
    let select: string[] | undefined = input.select
      ? (input.select as string[])
      : snapshot.config.defaultSelect
        ? (snapshot.config.defaultSelect as string[])
        : undefined;

    if (select) {
      if (snapshot.config.include) {
        const selectSet = new Set(select);
        for (const field of snapshot.config.include as string[]) {
          selectSet.add(field);
        }
        select = Array.from(selectSet);
      }
      if (snapshot.config.exclude) {
        const excludeSet = new Set(snapshot.config.exclude as string[]);
        select = select.filter((f) => !excludeSet.has(f));
      }
    }

    return {
      ...input,
      where: input.where as NestedWhereInput<FieldsDef>,
      scope: input.scope as NestedWhereInput<FieldsDef>,
      orderBy: order as never,
      select: select as never,
    };
  }

  private prepare(input: RelayQueryInput<InferredFields, Fields>) {
    return { builder: this.createBuilder(), input: this.normalize(input) };
  }

  getSql(input: RelayQueryInput<InferredFields, Fields>) {
    const { builder, input: normalized } = this.prepare(input);
    return builder.getSql(normalized);
  }

  /**
   * Get the underlying FluentQueryBuilder
   */
  getQueryBuilder(): FluentQueryBuilder<T, Fields, InferredFields, Types> {
    return this.queryBuilder;
  }

  /**
   * Get snapshot of current configuration state
   */
  getSnapshot(): RelayQuerySnapshot<InferredFields> {
    return {
      name: this.cursorType,
      tieBreaker: this.tieBreaker,
      querySnapshot: this.queryBuilder.getSnapshot(),
    };
  }

  /**
   * Get configuration
   */
  getConfig(): RelayQueryConfig {
    return {
      name: this.cursorType,
      tieBreaker: this.tieBreaker,
    };
  }

  /**
   * Execute count query with the same filters.
   * Useful for totalCount resolver in Relay connections.
   *
   * @example
   * ```ts
   * const total = await pagination.count(db, {
   *   where: { status: "active" },
   * });
   * ```
   */
  async count(db: DrizzleExecutor, input?: CountInput<InferredFields, Fields>): Promise<number> {
    return this.queryBuilder.count(db, {
      where: input?.where ?? undefined,
      scope: input?.scope ?? undefined,
    });
  }

  async countBatch(
    db: DrizzleExecutor,
    inputs: readonly CountInput<InferredFields, Fields>[],
    options?: BatchOptions,
  ): Promise<Array<number | Error>> {
    batchSize(options);
    const plans = inputs.map((input) => {
      try {
        return { sql: this.getCountSql(input), columns: ["count"] };
      } catch (error) {
        return error instanceof Error ? error : new Error(String(error));
      }
    });
    const valid = plans.flatMap((plan, index) => (plan instanceof Error ? [] : [{ plan, index }]));
    const rows = await executeSqlBatch<{ count: unknown }>(
      db,
      valid.map(({ plan }) => plan),
      options,
    );
    const output: Array<number | Error> = plans.map((plan) => (plan instanceof Error ? plan : 0));
    valid.forEach(({ index }, i) => {
      output[index] = Number(rows[i][0]?.count ?? 0);
    });
    return output;
  }

  /**
   * Get count SQL without executing
   */
  getCountSql(input?: CountInput<InferredFields, Fields>) {
    return this.queryBuilder.getCountSql({
      where: input?.where ?? undefined,
      scope: input?.scope ?? undefined,
    });
  }
}

/**
 * Create a Relay-style cursor pagination query from a FluentQueryBuilder
 *
 * Uses first/after for forward pagination and last/before for backward pagination.
 * Returns edges with cursors and pageInfo (Relay Connection spec).
 *
 * @example
 * ```ts
 * const tasksQuery = createQuery(tasks)
 *   .defaultOrder("createdAt:desc")
 *   .maxLimit(100);
 *
 * const tasksPagination = createRelayQuery(tasksQuery, {
 *   tieBreaker: "id",
 * });
 *
 * // Forward pagination
 * const page1 = await tasksPagination.execute(db, { first: 10 });
 * const page2 = await tasksPagination.execute(db, {
 *   first: 10,
 *   after: page1.pageInfo.endCursor,
 * });
 * ```
 */
export function createRelayQuery<
  T extends Selectable,
  Fields extends FluentFieldsDef,
  InferredFields extends FieldsDef = ToFieldsDef<Fields>,
  Types = T["$inferSelect"],
>(
  queryBuilder: FluentQueryBuilder<T, Fields, InferredFields, Types>,
  config?: RelayQueryConfig,
): RelayQueryBuilder<T, Fields, InferredFields, Types> {
  return new RelayQueryBuilder(queryBuilder, config);
}

// ============================================================================
// Cursor Query (base cursor pagination)
// ============================================================================

/**
 * Cursor query builder configuration
 */
export type CursorQueryConfig = {
  /** Cursor type identifier (defaults to table name) */
  name?: string;
  /** Tie-breaker field for stable sorting (defaults to "id", throws if field doesn't exist) */
  tieBreaker?: string;
  /**
   * Transforms for seek values in cursors.
   * Use to convert between database values and cursor values (e.g., UUID ↔ Global ID).
   */
  seekTransforms?: SeekTransforms;
};

/**
 * Cursor query input with type-safe fields
 */
export type CursorQueryInput<
  InferredFields extends FieldsDef,
  Defs extends FluentFieldsDef = FluentFieldsDef,
> = {
  /** Number of items to fetch */
  limit: number;
  /** Pagination direction */
  direction: CursorDirection;
  /** Cursor to continue from (opaque string) */
  cursor?: string;
  /** Filter conditions */
  where?: RuntimeWhereInput<InferredFields, Defs>;
  /** A trusted service condition: added with AND, `where` limits do not apply to it. */
  scope?: RuntimeWhereInput<InferredFields, Defs>;
  /** Sort order */
  orderBy?: OrderByItem<NestedPaths<InferredFields>>[];
  /** Fields to select */
  select?: NestedPaths<InferredFields>[];
  /** Current filters for hash comparison */
  filters?: Record<string, unknown>;
};

/**
 * Cursor query result
 */
export type CursorQueryResult<T> = BaseCursorResult<T>;

/**
 * Cursor query snapshot for debugging/inspection
 */
export type CursorQuerySnapshot<InferredFields extends FieldsDef> = {
  name: string;
  tieBreaker: string;
  querySnapshot: {
    tableName: string;
    fields: (keyof InferredFields & string)[];
    config: Record<string, unknown>;
  };
};

/**
 * Cursor Query Builder
 *
 * Wraps FluentQueryBuilder with base cursor pagination support.
 * Uses limit/direction/cursor instead of Relay's first/after, last/before.
 *
 * @example
 * ```ts
 * const tasksCursor = createCursorQuery(tasksQuery, {
 *   tieBreaker: "id",
 * });
 *
 * const result = await tasksCursor.execute(db, {
 *   limit: 10,
 *   direction: "forward",
 * });
 *
 * console.log(result.items);
 * console.log(result.hasMore);
 * ```
 */
export class CursorQueryBuilder<
  T extends Selectable,
  Fields extends FluentFieldsDef,
  InferredFields extends FieldsDef = ToFieldsDef<Fields>,
  Types = T["$inferSelect"],
> {
  private readonly queryBuilder: FluentQueryBuilder<T, Fields, InferredFields, Types>;
  private readonly cursorType: string;
  private readonly tieBreaker: string;
  private readonly seekTransforms?: SeekTransforms;

  constructor(
    queryBuilder: FluentQueryBuilder<T, Fields, InferredFields, Types>,
    config?: CursorQueryConfig,
  ) {
    const snapshot = queryBuilder.getSnapshot();
    const tieBreaker = config?.tieBreaker ?? "id";

    if (!snapshot.fields.includes(tieBreaker)) {
      throw new Error(
        `Tie-breaker field '${tieBreaker}' not found in schema. ` +
          `Available fields: ${snapshot.fields.join(", ")}`,
      );
    }

    this.queryBuilder = queryBuilder;
    this.cursorType = config?.name ?? queryBuilder.getTableName();
    this.tieBreaker = tieBreaker;
    this.seekTransforms = config?.seekTransforms;
  }

  /**
   * Execute cursor-paginated query
   *
   * @example
   * ```ts
   * const result = await cursor.execute(db, {
   *   limit: 10,
   *   direction: "forward",
   *   cursor: previousCursor,
   *   where: { status: "active" },
   * });
   * ```
   */
  async execute(
    db: DrizzleExecutor,
    input: CursorQueryInput<InferredFields, Fields>,
  ): Promise<CursorQueryResult<Types>> {
    const schema = this.queryBuilder.getSchema();
    const snapshot = this.queryBuilder.getSnapshot();

    const queryConfig: QueryBuilderConfig = { maxSubqueryDepth: snapshot.config.maxSubqueryDepth };
    if (snapshot.config.maxLimit !== undefined) {
      queryConfig.maxLimit = snapshot.config.maxLimit;
    }
    if (snapshot.config.defaultLimit !== undefined) {
      queryConfig.defaultLimit = snapshot.config.defaultLimit;
    }

    const cursorQb = createBaseCursorBuilder(
      // oxlint-disable-next-line typescript/no-explicit-any
      schema as any,
      {
        cursorType: this.cursorType,
        tieBreaker: this.tieBreaker as never,
        queryConfig: Object.keys(queryConfig).length > 0 ? queryConfig : undefined,
        seekTransforms: this.seekTransforms,
        source: this.queryBuilder.getQuerySource(),
      },
    );

    let order = input.orderBy;
    if (!order && snapshot.config.defaultOrder) {
      order = [snapshot.config.defaultOrder];
    }

    let select: string[] | undefined = input.select
      ? (input.select as string[])
      : snapshot.config.defaultSelect
        ? (snapshot.config.defaultSelect as string[])
        : undefined;

    if (select) {
      if (snapshot.config.include) {
        const selectSet = new Set(select);
        for (const field of snapshot.config.include as string[]) {
          selectSet.add(field);
        }
        select = Array.from(selectSet);
      }
      if (snapshot.config.exclude) {
        const excludeSet = new Set(snapshot.config.exclude as string[]);
        select = select.filter((f) => !excludeSet.has(f));
      }
    }

    const result = await cursorQb.query(db, {
      limit: input.limit,
      direction: input.direction,
      cursor: input.cursor,
      where: input.where as NestedWhereInput<FieldsDef>,
      scope: input.scope as NestedWhereInput<FieldsDef>,
      orderBy: order as never,
      select: select as never,
      filters: input.filters,
    });

    return result as unknown as CursorQueryResult<Types>;
  }

  /**
   * Get SQL without executing
   */
  getSql(input: CursorQueryInput<InferredFields, Fields>) {
    const schema = this.queryBuilder.getSchema();
    const snapshot = this.queryBuilder.getSnapshot();

    const queryConfig: QueryBuilderConfig = { maxSubqueryDepth: snapshot.config.maxSubqueryDepth };
    if (snapshot.config.maxLimit !== undefined) {
      queryConfig.maxLimit = snapshot.config.maxLimit;
    }
    if (snapshot.config.defaultLimit !== undefined) {
      queryConfig.defaultLimit = snapshot.config.defaultLimit;
    }

    const cursorQb = createBaseCursorBuilder(
      // oxlint-disable-next-line typescript/no-explicit-any
      schema as any,
      {
        cursorType: this.cursorType,
        tieBreaker: this.tieBreaker as never,
        queryConfig: Object.keys(queryConfig).length > 0 ? queryConfig : undefined,
        seekTransforms: this.seekTransforms,
        source: this.queryBuilder.getQuerySource(),
      },
    );

    let order = input.orderBy;
    if (!order && snapshot.config.defaultOrder) {
      order = [snapshot.config.defaultOrder];
    }

    let select: string[] | undefined = input.select
      ? (input.select as string[])
      : snapshot.config.defaultSelect
        ? (snapshot.config.defaultSelect as string[])
        : undefined;

    if (select) {
      if (snapshot.config.include) {
        const selectSet = new Set(select);
        for (const field of snapshot.config.include as string[]) {
          selectSet.add(field);
        }
        select = Array.from(selectSet);
      }
      if (snapshot.config.exclude) {
        const excludeSet = new Set(snapshot.config.exclude as string[]);
        select = select.filter((f) => !excludeSet.has(f));
      }
    }

    return cursorQb.getSql({
      limit: input.limit,
      direction: input.direction,
      cursor: input.cursor,
      where: input.where as NestedWhereInput<FieldsDef>,
      scope: input.scope as NestedWhereInput<FieldsDef>,
      orderBy: order as never,
      select: select as never,
      filters: input.filters,
    });
  }

  /**
   * Get the underlying FluentQueryBuilder
   */
  getQueryBuilder(): FluentQueryBuilder<T, Fields, InferredFields, Types> {
    return this.queryBuilder;
  }

  /**
   * Get snapshot of current configuration state
   */
  getSnapshot(): CursorQuerySnapshot<InferredFields> {
    return {
      name: this.cursorType,
      tieBreaker: this.tieBreaker,
      querySnapshot: this.queryBuilder.getSnapshot(),
    };
  }

  /**
   * Get configuration
   */
  getConfig(): CursorQueryConfig {
    return {
      name: this.cursorType,
      tieBreaker: this.tieBreaker,
    };
  }

  /**
   * Execute count query with the same filters.
   * Useful for totalCount in paginated responses.
   *
   * @example
   * ```ts
   * const total = await cursor.count(db, {
   *   where: { status: "active" },
   * });
   * ```
   */
  async count(db: DrizzleExecutor, input?: CountInput<InferredFields, Fields>): Promise<number> {
    return this.queryBuilder.count(db, {
      where: input?.where ?? undefined,
      scope: input?.scope ?? undefined,
    });
  }

  /**
   * Get count SQL without executing
   */
  getCountSql(input?: CountInput<InferredFields, Fields>) {
    return this.queryBuilder.getCountSql({
      where: input?.where ?? undefined,
      scope: input?.scope ?? undefined,
    });
  }
}

/**
 * Create a base cursor pagination query from a FluentQueryBuilder
 *
 * Uses limit/direction/cursor for pagination.
 * Returns items array with hasMore flag (simpler than Relay Connection).
 *
 * @example
 * ```ts
 * const tasksQuery = createQuery(tasks)
 *   .defaultOrder("createdAt:desc")
 *   .maxLimit(100);
 *
 * const tasksCursor = createCursorQuery(tasksQuery, {
 *   tieBreaker: "id",
 * });
 *
 * // Forward pagination
 * const page1 = await tasksCursor.execute(db, {
 *   limit: 10,
 *   direction: "forward",
 * });
 *
 * const page2 = await tasksCursor.execute(db, {
 *   limit: 10,
 *   direction: "forward",
 *   cursor: page1.endCursor,
 * });
 * ```
 */
export function createCursorQuery<
  T extends Selectable,
  Fields extends FluentFieldsDef,
  InferredFields extends FieldsDef = ToFieldsDef<Fields>,
  Types = T["$inferSelect"],
>(
  queryBuilder: FluentQueryBuilder<T, Fields, InferredFields, Types>,
  config?: CursorQueryConfig,
): CursorQueryBuilder<T, Fields, InferredFields, Types> {
  return new CursorQueryBuilder(queryBuilder, config);
}
