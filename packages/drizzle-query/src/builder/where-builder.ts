import { and, eq, or, exists, notExists, inArray, notInArray, sql, type SQL } from "drizzle-orm";
import { buildOperatorCondition } from "../operators.js";
import { ObjectSchema, type JoinInfo, type JoinScopeInfo } from "../schema.js";
import type { FieldsDef, Selectable } from "../types.js";
import { JoinCollector } from "./join-collector.js";
import { InvalidFilterError } from "../errors.js";
import { prepareWhere, type PreparedWhere, type PreparedSubquery } from "./prepare-where.js";
import { SqlRenderer } from "./sql-renderer.js";

export type WhereResult = { sql: SQL | undefined; joins: JoinInfo[] };

/** Rendering of an already normalized tree. Mappers are not called here. */
export class WhereBuilder<Fields extends FieldsDef> {
  constructor(
    private readonly schema: ObjectSchema<Selectable, string, Fields, unknown>,
    private readonly joinCollector: JoinCollector,
    private readonly maxDepth: number,
  ) {}

  private get allocation() {
    return this.joinCollector.allocation;
  }

  /** Single relation scope condition for `ON`, in the scope of the joined table. */
  renderJoinScope(scope: JoinScopeInfo): SQL | undefined {
    return this.renderWhere(scope.where, scope.schema, scope.depth, scope.path);
  }

  build(input: unknown): WhereResult {
    return this.buildPrepared(
      prepareWhere(
        input,
        { schema: this.schema, identity: this.schema },
        { maxJoinDepth: this.maxDepth },
      ),
    );
  }

  buildPrepared(input: PreparedWhere): WhereResult {
    const sql = this.renderWhere(input, this.schema, 0, "");
    return { sql, joins: this.joinCollector.getJoins() };
  }

  private renderWhere(
    input: PreparedWhere,
    schema: ObjectSchema,
    depth: number,
    path: string,
  ): SQL | undefined {
    const conditions = this.renderConditions(input, schema, depth, path);
    return conditions.length === 1 ? conditions[0] : and(...conditions);
  }

  private renderConditions(
    input: PreparedWhere,
    schema: ObjectSchema,
    depth: number,
    path: string,
  ): SQL[] {
    const alias = this.joinCollector.aliasFor(schema.tableName, depth, path);
    const table = this.joinCollector.getOrCreateAliasedTable(schema.table, alias);
    const conditions: SQL[] = [];
    for (const predicate of input.predicates) {
      switch (predicate.kind) {
        case "_and": {
          for (const item of predicate.items) {
            conditions.push(...this.renderConditions(item, schema, depth, path));
          }
          break;
        }
        case "_or":
        case "_not": {
          const items = predicate.items
            .map((item) => this.renderWhere(item, schema, depth, path))
            .filter((item): item is SQL => !!item);
          const all = items.length === 1 ? items[0] : and(...items);
          const combined = predicate.kind === "_or" ? or(...items) : all;
          // `_not` under three-valued logic: a row passes if the condition is false or NULL
          // (a missing single relation, NULL in the field).
          if (combined) {
            conditions.push(predicate.kind === "_not" ? sql`(${combined}) IS NOT TRUE` : combined);
          }
          break;
        }
        case "join": {
          const child = schema.getField(predicate.field)!.join!.schema();
          const childPath = path ? `${path}.${predicate.field}` : predicate.field;
          const childAlias = this.joinCollector.aliasFor(child.tableName, depth + 1, childPath);
          this.joinCollector.registerFieldJoin(
            alias,
            schema,
            predicate.field,
            childAlias,
            depth + 1,
            childPath,
          );
          conditions.push(...this.renderConditions(predicate.where, child, depth + 1, childPath));
          break;
        }
        case "relation": {
          const condition = this.renderRelation(predicate, schema, table);
          if (condition) {
            conditions.push(condition);
          }
          break;
        }
        case "exists": {
          const query = this.renderSubquery(predicate.query, false);
          conditions.push(predicate.operator === "_exists" ? exists(query) : notExists(query));
          break;
        }
        case "membership": {
          const column = this.joinCollector.getAliasedColumn(
            table,
            schema.getField(predicate.field)!.column,
          );
          const query = this.renderSubquery(predicate.query, true);
          conditions.push(
            predicate.operator === "_in" ? inArray(column, query) : notInArray(column, query),
          );
          break;
        }
        case "field": {
          const column = this.joinCollector.getAliasedColumn(
            table,
            schema.getField(predicate.field)!.column,
          );
          const condition = buildOperatorCondition(column, predicate.operator, predicate.value);
          if (!condition) {
            throw new InvalidFilterError(
              predicate.field,
              `Invalid value for operator "${predicate.operator}"`,
            );
          }
          conditions.push(condition);
          break;
        }
      }
    }
    return conditions;
  }

  /**
   * `_some` → EXISTS (… AND cond), `_none` → NOT EXISTS (… AND cond),
   * `_every` → NOT EXISTS (… AND (cond) IS NOT TRUE): a row with NULL in the condition violates
   * `_every`. The correlation is bound to the current scope, so the relation also works inside a
   * JOIN path.
   */
  private renderRelation(
    predicate: Extract<PreparedWhere["predicates"][number], { kind: "relation" }>,
    parentSchema: ObjectSchema,
    parentTable: ReturnType<JoinCollector["getOrCreateAliasedTable"]>,
  ): SQL | undefined {
    const schema = predicate.query.source.schema;
    const collector = new JoinCollector(
      schema.table,
      undefined,
      `sq${++this.allocation.nextScope}_`,
      this.allocation,
    );
    const childTable = collector.ensureMainAlias(schema.tableName);
    const correlations = predicate.query.correlate.map(({ local, outer }) =>
      eq(
        collector.getAliasedColumn(childTable, schema.getField(local)!.column),
        this.joinCollector.getAliasedColumn(parentTable, parentSchema.getField(outer)!.column),
      ),
    );
    const child = new WhereBuilder(schema, collector, this.maxDepth);
    const scope = child.buildPrepared(predicate.query.where).sql;
    const condition = child.buildPrepared(predicate.condition).sql;
    if (predicate.operator === "_every" && !condition) {
      return undefined;
    }
    const filter =
      predicate.operator === "_every" && condition ? sql`(${condition}) IS NOT TRUE` : condition;
    const select = new SqlRenderer(schema, collector, (scope) =>
      child.renderJoinScope(scope),
    ).renderSubquery(undefined, and(...correlations, scope, filter), this.maxDepth);
    return predicate.operator === "_some" ? exists(sql`(${select})`) : notExists(sql`(${select})`);
  }

  private renderSubquery(query: PreparedSubquery, membership: boolean): SQL {
    const schema = query.source.schema;
    const collector = new JoinCollector(
      schema.table,
      undefined,
      `sq${++this.allocation.nextScope}_`,
      this.allocation,
    );
    const childTable = collector.ensureMainAlias(schema.tableName);
    // The JOIN context does not change the root scope of the immediate parent.
    const parentTable = this.joinCollector.ensureMainAlias(this.schema.tableName);
    const correlations = query.correlate.map(({ local, outer }) =>
      eq(
        collector.getAliasedColumn(childTable, schema.getField(local)!.column),
        this.joinCollector.getAliasedColumn(parentTable, this.schema.getField(outer)!.column),
      ),
    );
    const child = new WhereBuilder(schema, collector, this.maxDepth);
    const where = child.buildPrepared(query.where).sql;
    const select = new SqlRenderer(schema, collector, (scope) =>
      child.renderJoinScope(scope),
    ).renderSubquery(
      membership ? query.select : undefined,
      and(...correlations, where),
      this.maxDepth,
    );
    return sql`(${select})`;
  }
}
