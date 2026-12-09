import { sourceProjection, whereProjection } from "../builder/where-projection.js";
import type { FluentFieldsDef } from "../builder/fluent-types.js";
import type { QuerySource } from "../subquery.js";
import type { RuntimeWhereInput } from "../subquery-types.js";
import { prepareWhere, type PreparedWhere } from "../builder/prepare-where.js";
import { sql, type Table } from "drizzle-orm";
import { createQueryBuilder } from "../builder/index.js";
import type { ObjectSchema } from "../schema.js";
import type {
  DrizzleExecutor,
  FieldsDef,
  NestedPaths,
  OrderByItem,
  QueryBuilderConfig,
} from "../types.js";
import { decode, encode, InvalidCursorError } from "./cursor.js";
import { getNestedValue, hashFilters, invertOrder, tieBreakerOrder } from "./helpers.js";
import { parseSort, validateCursorOrder } from "./sort.js";
import type {
  CursorDirection,
  CursorParams,
  SeekValue,
  SeekTransforms,
  SortParam,
} from "./types.js";
import { buildCursorWhereInput } from "./where.js";

// Re-export types
export type { CursorDirection } from "./types.js";

export type BaseCursorBuilderConfig<Fields extends FieldsDef, Types> = {
  /** Cursor type identifier (e.g., "task", "section") */
  cursorType: string;
  /** Reject cursors from another filtered connection (Relay). */
  strictCursor?: boolean;
  /** @internal */
  source?: QuerySource;
  /** Tie-breaker field for stable sorting (usually "id") */
  tieBreaker: NestedPaths<Fields>;
  /** Optional: transform row before returning */
  mapResult?: (row: Types) => unknown;
  /** QueryBuilder config (maxLimit, defaultLimit, etc.) */
  queryConfig?: QueryBuilderConfig;
  /**
   * Optional: transforms for seek values in cursors.
   * Use to convert between database values and cursor values (e.g., UUID ↔ Global ID).
   */
  seekTransforms?: SeekTransforms;
};

export type BaseCursorInput<F extends FieldsDef, Defs extends FluentFieldsDef = FluentFieldsDef> = {
  /** Cursor to continue from (opaque string) */
  cursor?: string | null;
  /** Number of items to fetch */
  limit: number;
  /** Pagination direction */
  direction: CursorDirection;
  /** Filter conditions */
  where?: RuntimeWhereInput<F, Defs> | null;
  /** A trusted service condition: added with AND, `where` limits do not apply to it. */
  scope?: RuntimeWhereInput<F, Defs> | null;
  /** Sort order */
  orderBy?: OrderByItem<NestedPaths<F>>[] | null;
  /** Fields to select */
  select?: NestedPaths<F>[] | null;
  /** Current filters for hash comparison (optional) */
  filters?: Record<string, unknown> | null;
};

export type BaseCursorResult<T> = {
  /** Fetched items (already in correct order) */
  items: T[];
  /** Cursor for each item (same order as items) */
  cursors: string[];
  /** True if there are more items in this direction */
  hasMore: boolean;
  /** Whether the supplied cursor was actually applied. */
  hasCursor: boolean;
  /** Cursor for first item (null if empty) */
  startCursor: string | null;
  /** Cursor for last item (null if empty) */
  endCursor: string | null;
  /** True if cursor was ignored due to filter change */
  filtersChanged: boolean;
  /** Sort params used for this query */
  sortParams: SortParam[];
  /** Filters hash */
  filtersHash: string;
};

/** SQL metadata returned by `getSql()` for debugging and testing. */
export type BaseCursorSqlMeta = {
  direction: CursorDirection;
  limit: number;
  filtersHash: string;
  filtersChanged: boolean;
  hasCursor: boolean;
  invertOrder: boolean;
  sortParams: SortParam[];
};

// ============ Internal Helpers ============

function buildSeekValuesFromRow(
  row: unknown,
  sortParams: SortParam[],
  tieBreaker: string,
  cursorType: string,
  filtersHash: string,
  seekTransforms?: SeekTransforms,
): { cursor: string; seekValues: SeekValue[] } {
  const tieBreakerDir = tieBreakerOrder(sortParams);

  const seekValues: SeekValue[] = sortParams.map((param) => {
    const rawValue = getNestedValue(row, param.field);
    const transform = seekTransforms?.[param.field];
    return {
      field: param.field,
      value: transform ? transform.encode(rawValue) : rawValue,
      direction: param.direction,
    };
  });

  const tieBreakerRawValue = getNestedValue(row, tieBreaker);
  const tieBreakerTransform = seekTransforms?.[tieBreaker];
  seekValues.push({
    field: tieBreaker,
    value: tieBreakerTransform
      ? tieBreakerTransform.encode(tieBreakerRawValue)
      : tieBreakerRawValue,
    direction: tieBreakerDir,
  });

  const cursor = encode({
    type: cursorType,
    filtersHash,
    seek: seekValues,
  });

  return { cursor, seekValues };
}

// ============ Builder ============

export function createBaseCursorBuilder<
  T extends Table,
  F extends string,
  Fields extends FieldsDef,
  Types = T["$inferSelect"],
  Result = Types,
  Defs extends FluentFieldsDef = FluentFieldsDef,
>(schema: ObjectSchema<T, F, Fields, Types, Defs>, config: BaseCursorBuilderConfig<Fields, Types>) {
  type Row = Types;

  const maxLimit = config.queryConfig?.maxLimit ?? 100;
  // The cursor needs one more row for hasMore, even at the maximum page size.
  const qb = createQueryBuilder(
    schema,
    { ...config.queryConfig, maxLimit: maxLimit + 1 },
    config.source,
  );
  const mapResult = config.mapResult ?? ((row: Row) => row as unknown as Result);

  const isNotNull = (field: string) => schema.isNotNullPath(field);

  function parseSortOrder(order: OrderByItem<string>[] | undefined): SortParam[] {
    return parseSort(order, config.tieBreaker as string);
  }

  function buildOrderPath(sortParams: SortParam[], invert: boolean): OrderByItem<string>[] {
    const tieBreakerDir = tieBreakerOrder(sortParams);
    const entries = [
      ...sortParams,
      { field: config.tieBreaker as string, direction: tieBreakerDir },
    ].filter(
      (entry, index, all) => all.findIndex((other) => other.field === entry.field) === index,
    );
    return entries.map((entry) => ({
      field: entry.field,
      direction: invert ? invertOrder(entry.direction) : entry.direction,
    }));
  }

  /**
   * Prepares query components from base cursor input.
   */
  function prepareQuery(input: BaseCursorInput<Fields, Defs>) {
    if (input.limit <= 0) {
      throw new InvalidCursorError("limit must be greater than 0");
    }
    if (input.limit > maxLimit) {
      throw new InvalidCursorError(
        `Requested limit ${input.limit} exceeds maximum allowed limit ${maxLimit}`,
      );
    }

    const isForward = input.direction === "forward";

    // Parse sort
    const sortParams = parseSortOrder(input.orderBy as OrderByItem<string>[] | undefined);
    const preparedWhere = qb.prepareWhere(input.where, input.scope);
    const filtersHash = hashFilters({
      where: { source: sourceProjection(schema), predicates: whereProjection(preparedWhere) },
      filters: input.filters ?? null,
    });

    // Decode cursor if present
    let cursor: CursorParams | null = null;
    let filtersChanged = false;

    if (input.cursor != null) {
      cursor = decode(input.cursor);
      if (cursor.type !== config.cursorType) {
        throw new InvalidCursorError(
          `Expected cursor type '${config.cursorType}', got '${cursor.type}'`,
        );
      }

      // Check filters hash
      if (cursor.filtersHash !== filtersHash) {
        if (config.strictCursor) {
          throw new InvalidCursorError("Cursor does not belong to this connection");
        }
        cursor = null;
        filtersChanged = true;
      }
    }

    // Validate cursor order matches current sort
    if (cursor) {
      validateCursorOrder(cursor, sortParams, config.tieBreaker as string);
    }

    // Build cursor WHERE
    const cursorWhere = cursor
      ? buildCursorWhereInput<Fields>(
          cursor,
          isForward,
          config.seekTransforms,
          false,
          config.strictCursor,
          isNotNull,
        )
      : null;

    // Merge WHERE conditions
    const where: PreparedWhere = cursorWhere
      ? {
          predicates: [
            {
              kind: "_and",
              items: [
                preparedWhere,
                prepareWhere(cursorWhere, { schema, identity: schema }, config.queryConfig),
              ],
            },
          ],
        }
      : preparedWhere;

    // Determine if order needs inversion:
    // - backward without cursor: invert to get last N items
    // - backward with cursor: invert to get items BEFORE the cursor
    const invertOrderFlag = !isForward;

    // Build ORDER
    const order = buildOrderPath(sortParams, invertOrderFlag) as OrderByItem<NestedPaths<Fields>>[];

    return {
      isForward,
      limit: input.limit,
      sortParams,
      filtersHash,
      cursor,
      filtersChanged,
      where,
      order,
      invertOrderFlag,
      preparedWhere,
      cursorWhere,
    };
  }

  function finalize(
    prepared: ReturnType<typeof prepareQuery>,
    rows: Row[],
    select?: readonly string[],
  ): BaseCursorResult<Result> {
    // Check if we have more items
    const hasMore = rows.length > prepared.limit;

    // Trim to requested limit
    let items = hasMore ? rows.slice(0, prepared.limit) : rows;

    // Reverse if order was inverted (all backward pagination)
    // This restores the original sort order for the response
    if (prepared.invertOrderFlag) {
      items = [...items].reverse();
    }

    // Map results and build cursors for each item
    const mappedItems: Result[] = [];
    const cursors: string[] = [];

    for (const row of items) {
      mappedItems.push(
        mapResult(
          select?.length
            ? (Object.fromEntries(
                select.map((field) => [field, getNestedValue(row, field)]),
              ) as Row)
            : row,
        ) as Result,
      );
      cursors.push(
        buildSeekValuesFromRow(
          row,
          prepared.sortParams,
          config.tieBreaker as string,
          config.cursorType,
          prepared.filtersHash,
          config.seekTransforms,
        ).cursor,
      );
    }

    const startCursor = cursors.length > 0 ? cursors[0] : null;
    const endCursor = cursors.length > 0 ? cursors[cursors.length - 1] : null;

    return {
      items: mappedItems,
      cursors,
      hasMore,
      hasCursor: prepared.cursor !== null,
      startCursor,
      endCursor,
      filtersChanged: prepared.filtersChanged,
      sortParams: prepared.sortParams,
      filtersHash: prepared.filtersHash,
    };
  }

  function prepare(input: BaseCursorInput<Fields, Defs>) {
    const prepared = prepareQuery(input);
    const requestedSelect = input.select?.length
      ? input.select
      : schema.fieldNames.filter((field) => !schema.hasJoin(field));
    const select = [
      ...new Set([
        ...requestedSelect,
        ...prepared.sortParams.map((p) => p.field),
        config.tieBreaker,
      ]),
    ].sort() as NestedPaths<Fields>[];
    const querySql = qb.buildSelectSql({
      preparedWhere: prepared.where,
      order: prepared.order,
      limit: prepared.limit + 1,
      select,
    });
    // Probe the opposite side including the boundary, even when the anchor was deleted.
    const oppositeWhere: PreparedWhere | undefined = prepared.cursorWhere
      ? {
          predicates: [
            {
              kind: "_and",
              items: [
                prepared.preparedWhere,
                prepareWhere(
                  buildCursorWhereInput<Fields>(
                    prepared.cursor!,
                    !prepared.isForward,
                    config.seekTransforms,
                    true,
                    true,
                    isNotNull,
                  ),
                  { schema, identity: schema },
                  config.queryConfig,
                ),
              ],
            },
          ],
        }
      : undefined;
    const oppositeSql = oppositeWhere
      ? sql`SELECT EXISTS (${qb.buildSelectSql({ preparedWhere: oppositeWhere, limit: 1, select: [config.tieBreaker] })}) AS "exists"`
      : undefined;
    return {
      sql: querySql,
      meta: {
        direction: input.direction,
        limit: prepared.limit,
        filtersHash: prepared.filtersHash,
        filtersChanged: prepared.filtersChanged,
        hasCursor: prepared.cursor !== null,
        invertOrder: prepared.invertOrderFlag,
        sortParams: prepared.sortParams,
      },
      columns: select as string[],
      order: prepared.order as OrderByItem<string>[],
      oppositeSql,
      finalize(rows: Row[]) {
        return finalize(prepared, rows, input.select?.length ? requestedSelect : undefined);
      },
    };
  }

  return {
    prepare,
    /**
     * Get SQL without executing - useful for testing and debugging.
     */
    getSql(input: BaseCursorInput<Fields, Defs>): {
      sql: unknown;
      meta: BaseCursorSqlMeta;
    } {
      if (config.strictCursor) {
        const plan = prepare(input);
        return { sql: plan.sql, meta: plan.meta };
      }
      const prepared = prepareQuery(input);

      const sql = qb.buildSelectSql({
        preparedWhere: prepared.where,
        order: prepared.order,
        limit: prepared.limit + 1,
        select: input.select,
      });

      return {
        sql,
        meta: {
          direction: input.direction,
          limit: prepared.limit,
          filtersHash: prepared.filtersHash,
          filtersChanged: prepared.filtersChanged,
          hasCursor: prepared.cursor !== null,
          invertOrder: prepared.invertOrderFlag,
          sortParams: prepared.sortParams,
        },
      };
    },

    /**
     * Execute cursor-paginated query and return simple result.
     */
    async query(
      db: DrizzleExecutor,
      input: BaseCursorInput<Fields, Defs>,
    ): Promise<BaseCursorResult<Result>> {
      const prepared = prepareQuery(input);

      // Execute query with limit + 1 for hasMore detection
      const rows = await qb.query(db, {
        preparedWhere: prepared.where,
        order: prepared.order,
        limit: prepared.limit + 1,
        select: input.select,
      });

      return finalize(prepared, rows);
    },

    /**
     * Get the underlying QueryBuilder for advanced use cases (e.g., count).
     */
    getQueryBuilder() {
      return qb;
    },
  };
}
