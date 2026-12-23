import {
  batchSize,
  executeSqlBatch,
  resultRows,
  type BatchOptions,
} from "../builder/batch-executor.js";
import type { FluentFieldsDef } from "../builder/fluent-types.js";
import type { RuntimeWhereInput } from "../subquery-types.js";
import type { Table } from "drizzle-orm";
import type { ObjectSchema } from "../schema.js";
import type { FieldsDef, NestedPaths, OrderByItem, DrizzleExecutor } from "../types.js";
import { InvalidCursorError } from "./cursor.js";
import {
  createBaseCursorBuilder,
  type BaseCursorBuilderConfig,
  type BaseCursorInput,
  type BaseCursorResult,
  type CursorDirection,
} from "./base-builder.js";
import type { Connection } from "./connection.js";

// ============ Types ============

export type RelayBuilderConfig<Fields extends FieldsDef, Types> = BaseCursorBuilderConfig<
  Fields,
  Types
>;

export type RelayInput<F extends FieldsDef, Defs extends FluentFieldsDef = FluentFieldsDef> = {
  /** Number of items to fetch (forward pagination) */
  first?: number | null;
  /** Cursor to start after (forward pagination) */
  after?: string | null;
  /** Number of items to fetch (backward pagination) */
  last?: number | null;
  /** Cursor to start before (backward pagination) */
  before?: string | null;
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

export type RelayResult<T> = Connection<T> & {
  /** True if cursor was ignored due to filter change */
  filtersChanged: boolean;
};

// ============ Internal Helpers ============

function convertRelayToBase<F extends FieldsDef, Defs extends FluentFieldsDef>(
  input: RelayInput<F, Defs>,
  maxLimit?: number,
): { baseInput: BaseCursorInput<F, Defs>; isForward: boolean } {
  const hasFirst = typeof input.first === "number";
  const hasLast = typeof input.last === "number";

  if (hasFirst && hasLast) {
    throw new InvalidCursorError("Cannot specify both 'first' and 'last'");
  }
  if (!hasFirst && !hasLast) {
    throw new InvalidCursorError("Either 'first' or 'last' must be provided");
  }

  if (
    input.orderBy &&
    new Set(input.orderBy.map(({ field }) => field)).size !== input.orderBy.length
  ) {
    throw new InvalidCursorError("Duplicate orderBy field");
  }
  const isForward = hasFirst;
  const limit = isForward ? input.first! : input.last!;

  if (isForward && input.before != null) {
    throw new InvalidCursorError("before is not allowed with first");
  }
  if (!isForward && input.after != null) {
    throw new InvalidCursorError("after is not allowed with last");
  }
  if (!Number.isSafeInteger(limit)) {
    throw new InvalidCursorError("Page size must be a finite integer");
  }

  if (limit <= 0) {
    throw new InvalidCursorError(`${isForward ? "first" : "last"} must be greater than 0`);
  }
  if (maxLimit !== undefined && limit > maxLimit) {
    throw new InvalidCursorError(
      `Requested limit ${limit} exceeds maximum allowed limit ${maxLimit}`,
    );
  }

  return {
    baseInput: {
      limit,
      direction: isForward ? "forward" : ("backward" as CursorDirection),
      cursor: isForward ? input.after : input.before,
      where: input.where,
      scope: input.scope,
      orderBy: input.orderBy,
      select: input.select,
      filters: input.filters,
    },
    isForward,
  };
}

function buildRelayConnection<T>(
  baseResult: BaseCursorResult<T>,
  relayInput: Pick<RelayInput<FieldsDef>, "first">,
  hasOpposite: boolean,
): Connection<T> {
  const isForward = typeof relayInput.first === "number";

  if (baseResult.items.length === 0) {
    return {
      edges: [],
      pageInfo: {
        hasNextPage: isForward ? false : hasOpposite,
        hasPreviousPage: isForward ? hasOpposite : false,
        startCursor: null,
        endCursor: null,
      },
    };
  }

  // Build edges with cursors from base result
  const edges = baseResult.items.map((item, index) => ({
    cursor: baseResult.cursors[index],
    node: item,
  }));

  return {
    edges,
    pageInfo: {
      hasNextPage: isForward ? baseResult.hasMore : hasOpposite,
      hasPreviousPage: isForward ? hasOpposite : baseResult.hasMore,
      startCursor: baseResult.startCursor,
      endCursor: baseResult.endCursor,
    },
  };
}

// ============ Builder ============

export function createRelayBuilder<
  T extends Table,
  F extends string,
  Fields extends FieldsDef,
  Types = T["$inferSelect"],
  Result = Types,
  Defs extends FluentFieldsDef = FluentFieldsDef,
>(schema: ObjectSchema<T, F, Fields, Types, Defs>, config: RelayBuilderConfig<Fields, Types>) {
  const baseBuilder = createBaseCursorBuilder<T, F, Fields, Types, Result, Defs>(schema, {
    ...config,
    strictCursor: true,
  });

  function prepare(input: RelayInput<Fields, Defs>) {
    const { baseInput } = convertRelayToBase(input, config.queryConfig?.maxLimit);
    const plan = baseBuilder.prepare(baseInput);
    return {
      ...plan,
      finalize(rows: Types[], hasOpposite: boolean): RelayResult<Result> {
        const baseResult = plan.finalize(rows);
        return {
          ...buildRelayConnection(baseResult, input, hasOpposite),
          filtersChanged: baseResult.filtersChanged,
        };
      },
    };
  }

  return {
    /**
     * Get SQL without executing - useful for testing and debugging.
     */
    getSql(input: RelayInput<Fields, Defs>) {
      const { baseInput, isForward } = convertRelayToBase(input, config.queryConfig?.maxLimit);
      const { sql, meta } = baseBuilder.getSql(baseInput);

      return {
        sql,
        meta: {
          isForward,
          limit: meta.limit,
          filtersHash: meta.filtersHash,
          filtersChanged: meta.filtersChanged,
          hasCursor: meta.hasCursor,
          invertOrder: meta.invertOrder,
          sortParams: meta.sortParams,
        },
      };
    },

    /**
     * Execute cursor-paginated query and return Relay Connection.
     */
    async query(
      db: DrizzleExecutor,
      input: RelayInput<Fields, Defs>,
    ): Promise<RelayResult<Result>> {
      const plan = prepare(input);
      const rows = resultRows<Types>(await db.execute(plan.sql));
      const opposite = plan.oppositeSql
        ? resultRows<{ exists: boolean }>(await db.execute(plan.oppositeSql))[0]?.exists === true
        : false;
      return plan.finalize(rows, opposite);
    },

    async queryBatch(
      db: DrizzleExecutor,
      inputs: readonly RelayInput<Fields, Defs>[],
      options?: BatchOptions,
    ): Promise<Array<RelayResult<Result> | Error>> {
      batchSize(options);
      const prepared = inputs.map((input) => {
        try {
          return prepare(input);
        } catch (error) {
          return error instanceof Error ? error : new Error(String(error));
        }
      });
      const valid = prepared.flatMap((plan, index) =>
        plan instanceof Error ? [] : [{ plan, index }],
      );
      const rows = await executeSqlBatch<Types>(
        db,
        valid.map(({ plan, index }) => ({ ...plan, inputIndex: index })),
        options,
        options?.compilePages,
      );
      const probes = valid.flatMap(({ plan }, index) =>
        plan.oppositeSql ? [{ index, sql: plan.oppositeSql, columns: ["exists"] }] : [],
      );
      const flags = await executeSqlBatch<{ exists: boolean }>(db, probes, options);
      const opposite = new Map(
        probes.map((probe, i) => [probe.index, flags[i][0]?.exists === true]),
      );
      const results: Array<RelayResult<Result> | Error> = prepared.map((plan) =>
        plan instanceof Error ? plan : new Error("Unresolved batch plan"),
      );
      valid.forEach(({ plan, index }, i) => {
        results[index] = plan.finalize(rows[i], opposite.get(i) ?? false);
      });
      return results;
    },

    /**
     * Get the underlying QueryBuilder for advanced use cases (e.g., count).
     */
    getQueryBuilder() {
      return baseBuilder.getQueryBuilder();
    },

    /**
     * Get the underlying base cursor builder.
     */
    getBaseBuilder() {
      return baseBuilder;
    },
  };
}
