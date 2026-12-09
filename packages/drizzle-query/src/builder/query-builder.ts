import type { FluentFieldsDef } from "./fluent-types.js";
import type { QuerySource } from "../subquery.js";
import type { RuntimeWhereInput } from "../subquery-types.js";
import { prepareWhere, type PreparedWhere } from "./prepare-where.js";
import type { SQL } from "drizzle-orm";
import type { Selectable } from "../types.js";
import { ObjectSchema, type JoinInfo } from "../schema.js";
import type {
  FieldsDef,
  NestedPaths,
  OrderByItem,
  DrizzleExecutor,
  QueryBuilderConfig,
  InferSelectResultFlat,
} from "../types.js";
import { JoinCollector } from "./join-collector.js";
import { OrderBuilder } from "./order-builder.js";
import { SqlRenderer } from "./sql-renderer.js";
import { WhereBuilder, type WhereResult } from "./where-builder.js";
import { MAX_SUBQUERY_DEPTH } from "../limits/index.js";
import { assertWhereLimits } from "../where-limits.js";

function combineScope(input: unknown, scope: unknown): unknown {
  if (scope === undefined || scope === null) {
    return input;
  }
  if (input === undefined || input === null) {
    return scope;
  }
  return { _and: [scope, input] };
}

type ResolvedConfig = {
  maxLimit: number;
  defaultLimit: number;
  maxJoinDepth: number;
  maxSubqueryDepth: number;
  debug: boolean;
  logger: ((message: string, data?: unknown) => void) | undefined;
};

const DEFAULT_CONFIG: ResolvedConfig = {
  maxLimit: 100,
  defaultLimit: 20,
  maxJoinDepth: 5,
  maxSubqueryDepth: MAX_SUBQUERY_DEPTH,
  debug: false,
  logger: undefined,
};

export type TypedInput<Fields extends FieldsDef, Defs extends FluentFieldsDef = FluentFieldsDef> = {
  offset?: number | null;
  limit?: number | null;
  order?: OrderByItem<NestedPaths<Fields>>[] | null;
  select?: NestedPaths<Fields>[] | null;
  where?: RuntimeWhereInput<Fields, Defs> | null;
  /** A trusted service condition: added with AND, `where` limits do not apply to it. */
  scope?: RuntimeWhereInput<Fields, Defs> | null;
  /** @internal */
  preparedWhere?: PreparedWhere;
};

export type CountInput<Fields extends FieldsDef, Defs extends FluentFieldsDef = FluentFieldsDef> = {
  where?: RuntimeWhereInput<Fields, Defs> | null;
  /** A trusted service condition: added with AND, `where` limits do not apply to it. */
  scope?: RuntimeWhereInput<Fields, Defs> | null;
  /** @internal */
  preparedWhere?: PreparedWhere;
};

type PaginationResult = {
  limit: number;
  offset: number;
};

type QueryComponents = {
  where: SQL | undefined;
  orderSql: SQL | undefined;
  joins: JoinInfo[];
  pagination: PaginationResult;
  joinCollector: JoinCollector;
};

export class QueryBuilder<
  T extends Selectable,
  F extends string = string,
  Fields extends FieldsDef = FieldsDef,
  Types = T["$inferSelect"],
  Defs extends FluentFieldsDef = FluentFieldsDef,
> {
  private readonly config: ResolvedConfig;

  constructor(
    private readonly schema: ObjectSchema<T, F, Fields, Types, Defs>,
    config?: QueryBuilderConfig,
    private readonly source?: QuerySource,
  ) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Preparing where: limits are checked only for the user `input`, before the SQL is built.
   * The trusted service `scope` is added with AND and is not counted in the limits.
   */
  prepareWhere(input: unknown, scope?: unknown): PreparedWhere {
    assertWhereLimits(input);
    return prepareWhere(
      combineScope(input, scope),
      this.source ?? { schema: this.schema, identity: this.schema },
      this.config,
    );
  }

  where(input: RuntimeWhereInput<Fields, Defs> | undefined | null): WhereResult {
    const joinCollector = this.createJoinCollector();
    const builder = new WhereBuilder(this.schema, joinCollector, this.config.maxJoinDepth);
    return builder.buildPrepared(this.prepareWhere(input));
  }

  fromInput(input: TypedInput<Fields, Defs> | undefined | null): {
    where: SQL | undefined;
    joins: JoinInfo[];
    limit: number;
    offset: number;
    orderSql: SQL | undefined;
  } {
    const components = this.buildQueryComponents(input);
    return {
      where: components.where,
      joins: components.joins,
      limit: components.pagination.limit,
      offset: components.pagination.offset,
      orderSql: components.orderSql,
    };
  }

  buildSelectSql(input: TypedInput<Fields, Defs> | undefined | null): SQL {
    const { sql } = this.buildRawQuery(input);
    return sql;
  }

  buildCountSql(input: CountInput<Fields, Defs> | undefined | null): SQL {
    const joinCollector = this.createJoinCollector();
    const whereBuilder = new WhereBuilder(this.schema, joinCollector, this.config.maxJoinDepth);
    const whereResult = whereBuilder.buildPrepared(
      input?.preparedWhere ?? this.prepareWhere(input?.where, input?.scope),
    );

    const renderer = new SqlRenderer(this.schema, joinCollector, (scope) =>
      whereBuilder.renderJoinScope(scope),
    );
    return renderer.renderCount({ whereSql: whereResult.sql });
  }

  /**
   * Execute count query and return total number of matching rows.
   *
   * @example
   * ```ts
   * const total = await qb.count(db, {
   *   where: { status: "active" }
   * });
   * ```
   */
  async count(db: DrizzleExecutor, input?: CountInput<Fields, Defs> | null): Promise<number> {
    const sql = this.buildCountSql(input);
    this.log("executingCount", { input });
    const result = await db.execute(sql);
    if (Array.isArray(result) && result.length > 0) {
      return Number((result[0] as { count: unknown }).count);
    }
    if (result && typeof result === "object" && "rows" in result) {
      const rows = (result as { rows: Array<{ count: unknown }> }).rows;
      if (rows.length > 0) {
        return Number(rows[0].count);
      }
    }
    return 0;
  }

  /**
   * Execute query and return results with full table type.
   * Use querySelect() for typed results based on select fields.
   */
  async query(db: DrizzleExecutor, input?: TypedInput<Fields, Defs> | null): Promise<Types[]> {
    const { sql } = this.buildRawQuery(input);
    this.log("executingQuery", { input });
    const result = await db.execute(sql);
    if (Array.isArray(result)) {
      return result as Types[];
    }
    if (result && typeof result === "object" && "rows" in result) {
      return (result as { rows: Types[] }).rows;
    }
    return [];
  }

  /**
   * Execute query with typed result based on select fields.
   * Returns only the selected fields with proper types.
   *
   * @example
   * ```ts
   * const result = await qb.querySelect(db, {
   *   select: ["id", "items.task.title"] as const,
   *   where: { status: "active" }
   * });
   * // result type: { id: string; title: string }[]
   * ```
   */
  async querySelect<const Select extends readonly NestedPaths<Fields>[]>(
    db: DrizzleExecutor,
    input: Omit<TypedInput<Fields, Defs>, "select"> & { select: Select },
  ): Promise<InferSelectResultFlat<Types, Select>[]> {
    const { sql } = this.buildRawQuery(input as unknown as TypedInput<Fields, Defs>);
    this.log("executingQuery", { input });
    const result = await db.execute(sql);
    if (Array.isArray(result)) {
      return result as InferSelectResultFlat<Types, Select>[];
    }
    if (result && typeof result === "object" && "rows" in result) {
      return (result as { rows: InferSelectResultFlat<Types, Select>[] }).rows;
    }
    return [];
  }

  private buildRawQuery(input: TypedInput<Fields, Defs> | undefined | null): {
    sql: SQL;
    where: SQL | undefined;
    joins: JoinInfo[];
    limit: number;
    offset: number;
  } {
    const components = this.buildQueryComponents(input);
    const whereBuilder = new WhereBuilder(
      this.schema,
      components.joinCollector,
      this.config.maxJoinDepth,
    );
    const renderer = new SqlRenderer(this.schema, components.joinCollector, (scope) =>
      whereBuilder.renderJoinScope(scope),
    );

    const sqlQuery = renderer.render({
      select: input?.select as string[] | undefined,
      orderSql: components.orderSql,
      whereSql: components.where,
      limit: components.pagination.limit,
      offset: components.pagination.offset,
    });
    this.log("rawSqlBuilt", sqlQuery);

    return {
      sql: sqlQuery,
      where: components.where,
      joins: components.joins,
      limit: components.pagination.limit,
      offset: components.pagination.offset,
    };
  }

  private buildQueryComponents(
    input: TypedInput<Fields, Defs> | undefined | null,
  ): QueryComponents {
    const joinCollector = this.createJoinCollector();
    const whereBuilder = new WhereBuilder(this.schema, joinCollector, this.config.maxJoinDepth);
    const whereResult = whereBuilder.buildPrepared(
      input?.preparedWhere ?? this.prepareWhere(input?.where, input?.scope),
    );

    const orderBuilder = new OrderBuilder(this.schema, joinCollector, this.config.maxJoinDepth);
    const orderSql = orderBuilder.build(input?.order);

    if (input?.select) {
      for (const field of input.select as string[]) {
        joinCollector.collectJoinsForFieldPath(
          field,
          // oxlint-disable-next-line typescript/no-explicit-any
          this.schema as any,
          0,
          this.config.maxJoinDepth,
        );
      }
    }

    const pagination = this.resolvePagination({
      limit: input?.limit,
      offset: input?.offset,
    });

    this.log("componentsBuilt", {
      hasWhere: Boolean(whereResult.sql),
      joins: joinCollector.getJoins().length,
      limit: pagination.limit,
      offset: pagination.offset,
    });

    return {
      where: whereResult.sql,
      orderSql,
      joins: joinCollector.getJoins(),
      pagination,
      joinCollector,
    };
  }

  pagination(input: { limit?: number; offset?: number } | undefined | null): PaginationResult {
    return this.resolvePagination(input ?? {});
  }

  private resolvePagination(input: {
    limit?: number | null;
    offset?: number | null;
  }): PaginationResult {
    const limit = Math.min(input.limit ?? this.config.defaultLimit, this.config.maxLimit);
    return {
      limit,
      offset: Math.max(0, input.offset ?? 0),
    };
  }

  private createJoinCollector(): JoinCollector {
    return new JoinCollector(this.schema.table);
  }

  private log(event: string, data?: unknown): void {
    if (!this.config.debug) {
      return;
    }
    const logger = this.config.logger ?? console.log;
    logger(`[QueryBuilder] ${event}`, data);
  }
}
