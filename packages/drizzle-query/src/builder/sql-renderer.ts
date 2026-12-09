import { and, eq, sql, type SQL } from "drizzle-orm";
import type { Selectable } from "../types.js";
import { ObjectSchema, type JoinInfo, type AliasedTable, type JoinScopeInfo } from "../schema.js";
import type { FieldsDef } from "../types.js";
import { JoinCollector } from "./join-collector.js";

const JOIN_KEYWORDS = {
  left: "LEFT JOIN",
  right: "RIGHT JOIN",
  inner: "INNER JOIN",
  full: "FULL JOIN",
} as const;

// Drizzle ORM symbols for accessing table/view metadata
const TableSymbols = {
  Name: Symbol.for("drizzle:Name"),
  OriginalName: Symbol.for("drizzle:OriginalName"),
  Schema: Symbol.for("drizzle:Schema"),
  ViewBaseConfig: Symbol.for("drizzle:ViewBaseConfig"),
} as const;

/**
 * View base config structure from Drizzle ORM
 */
interface ViewBaseConfig {
  name: string;
  originalName: string;
  schema?: string;
  selectedFields: Record<string, unknown>;
  isAlias?: boolean;
}

const ALIASED_TABLE_SQL_CACHE = new WeakMap<AliasedTable, SQL>();

export function formatAliasedTableReference(targetAliased: AliasedTable): SQL {
  const cached = ALIASED_TABLE_SQL_CACHE.get(targetAliased);
  if (cached) {
    return cached;
  }

  const tableAny = targetAliased as unknown as Record<symbol, unknown>;
  const alias = (tableAny[TableSymbols.Name] as string | undefined) ?? "";

  // Check if we have OriginalName symbol (set for aliased tables)
  const originalNameSymbol = tableAny[TableSymbols.OriginalName] as string | undefined;

  let originalName: string;
  let schemaName: string | undefined;

  // If OriginalName symbol is set, use it (works for aliased tables)
  if (originalNameSymbol) {
    originalName = originalNameSymbol;
    schemaName = tableAny[TableSymbols.Schema] as string | undefined;
  } else {
    // No OriginalName symbol - check ViewBaseConfig for views
    // For aliased views, ViewBaseConfig has originalName set to the real view name
    const viewConfig = tableAny[TableSymbols.ViewBaseConfig] as ViewBaseConfig | undefined;
    if (viewConfig?.originalName) {
      // Aliased view - use originalName from ViewBaseConfig
      originalName = viewConfig.originalName;
      schemaName = viewConfig.schema;
    } else {
      // Fallback to alias (shouldn't normally happen)
      originalName = alias;
      schemaName = undefined;
    }
  }

  const tableIdentifier = schemaName
    ? sql`${sql.identifier(schemaName)}.${sql.identifier(originalName)}`
    : sql`${sql.identifier(originalName)}`;

  const formatted = sql`${tableIdentifier} AS ${sql.identifier(alias)}`;
  ALIASED_TABLE_SQL_CACHE.set(targetAliased, formatted);
  return formatted;
}

export function buildJoinSql(
  joinType: JoinInfo["type"],
  targetAliased: AliasedTable,
  onCondition: SQL,
): SQL {
  const keyword = JOIN_KEYWORDS[joinType];
  const tableSql = formatAliasedTableReference(targetAliased);
  return sql`${sql.raw(keyword)} ${tableSql} ON ${onCondition}`;
}

type RenderOptions = {
  select?: string[];
  orderSql?: SQL;
  whereSql?: SQL;
  limit: number;
  offset: number;
};

type CountRenderOptions = {
  whereSql?: SQL;
};

export class SqlRenderer<Fields extends FieldsDef> {
  constructor(
    // oxlint-disable-next-line typescript/no-explicit-any
    private readonly schema: ObjectSchema<Selectable, string, Fields, any>,
    private readonly joinCollector: JoinCollector,
    private readonly renderJoinScope: (scope: JoinScopeInfo) => SQL | undefined,
  ) {}

  render(options: RenderOptions): SQL {
    const mainAlias = this.joinCollector.aliasFor(this.schema.tableName, 0);
    const mainAliased = this.joinCollector.getOrCreateAliasedTable(this.schema.table, mainAlias);

    const selectSql = this.buildSelectFieldsSql(options.select, mainAlias, this.schema, 0);

    const fromSql = formatAliasedTableReference(mainAliased);
    const joinParts = this.buildJoinClauses(this.joinCollector.getJoins());
    const joinsSql = joinParts.length > 0 ? sql` ${sql.join(joinParts, sql` `)}` : sql``;
    const whereSql = options.whereSql ? sql` WHERE ${options.whereSql}` : sql``;
    const orderSql = options.orderSql ? sql` ORDER BY ${options.orderSql}` : sql``;

    return sql`SELECT ${selectSql} FROM ${fromSql}${joinsSql}${whereSql}${orderSql} LIMIT ${options.limit} OFFSET ${options.offset}`;
  }

  renderCount(options: CountRenderOptions): SQL {
    const mainAlias = this.joinCollector.aliasFor(this.schema.tableName, 0);
    const mainAliased = this.joinCollector.getOrCreateAliasedTable(this.schema.table, mainAlias);

    const fromSql = formatAliasedTableReference(mainAliased);
    const joinParts = this.buildJoinClauses(this.joinCollector.getJoins());
    const joinsSql = joinParts.length > 0 ? sql` ${sql.join(joinParts, sql` `)}` : sql``;
    const whereSql = options.whereSql ? sql` WHERE ${options.whereSql}` : sql``;

    return sql`SELECT COUNT(*) AS count FROM ${fromSql}${joinsSql}${whereSql}`;
  }

  renderSubquery(select: string | undefined, whereSql: SQL | undefined, maxJoinDepth: number): SQL {
    const mainAlias = this.joinCollector.aliasFor(this.schema.tableName, 0);
    const mainAliased = this.joinCollector.ensureMainAlias(this.schema.tableName);
    if (select) {
      this.joinCollector.collectJoinsForFieldPath(select, this.schema, 0, maxJoinDepth);
    }
    const projection = select
      ? this.buildSelectFieldsSql([select], mainAlias, this.schema, 0)
      : sql`1`;
    const joins = this.buildJoinClauses(this.joinCollector.getJoins());
    return sql`SELECT ${projection} FROM ${formatAliasedTableReference(mainAliased)}${joins.length ? sql` ${sql.join(joins, sql` `)}` : sql``}${whereSql ? sql` WHERE ${whereSql}` : sql``}`;
  }

  private buildSelectFieldsSql(
    fields: string[] | undefined,
    defaultAlias: string,
    schema: ObjectSchema,
    depth: number,
  ): SQL {
    // When no fields specified, select all schema fields with proper aliases
    const fieldsToSelect =
      fields && fields.length > 0 ? fields : schema.fieldNames.filter((f) => !schema.hasJoin(f));

    // Check for duplicate field aliases
    const usedAliases = new Set<string>();
    for (const field of fieldsToSelect) {
      if (usedAliases.has(field)) {
        throw new Error(`Duplicate field "${field}" in select`);
      }
      usedAliases.add(field);
    }

    const selectParts: SQL[] = [];
    for (const field of fieldsToSelect) {
      const parts = field.split(".");
      const resolved = this.resolveSelectField(parts, field, schema, depth);
      if (resolved) {
        selectParts.push(resolved);
      }
    }

    return sql.join(selectParts, sql`, `);
  }

  private resolveSelectField(
    parts: string[],
    fieldAlias: string,
    schema: ObjectSchema,
    depth: number,
  ): SQL | undefined {
    if (parts.length === 0) {
      return undefined;
    }

    const [fieldName, ...rest] = parts;
    const fieldConfig = schema.getField(fieldName);
    const tableAlias = this.joinCollector.aliasFor(
      schema.tableName,
      depth,
      fieldAlias.split(".").slice(0, depth).join("."),
    );
    this.joinCollector.getOrCreateAliasedTable(schema.table, tableAlias);

    if (!fieldConfig) {
      const columnSql = sql`${sql.identifier(tableAlias)}.${sql.identifier(fieldName)}`;
      return sql`${columnSql} AS ${sql.identifier(fieldAlias)}`;
    }

    if (fieldConfig.join && rest.length > 0) {
      const childSchema = fieldConfig.join.schema();
      return this.resolveSelectField(rest, fieldAlias, childSchema, depth + 1);
    }

    const columnSql = sql`${sql.identifier(tableAlias)}.${sql.identifier(fieldConfig.column)}`;
    return sql`${columnSql} AS ${sql.identifier(fieldAlias)}`;
  }

  private buildJoinClauses(joins: JoinInfo[]): SQL[] {
    const clauses: SQL[] = [];
    for (const join of joins) {
      const conditionParts = join.conditions.map((condition) => {
        const sourceCol = this.joinCollector.getAliasedColumn(
          join.sourceTable,
          condition.sourceCol,
        );
        const targetCol = this.joinCollector.getAliasedColumn(
          join.targetTable,
          condition.targetCol,
        );
        return eq(sourceCol, targetCol);
      });

      // The relation scope condition stays in ON: a row of another project or a deleted row
      // yields NULL in the target fields, and the LEFT JOIN does not turn into an inner join.
      if (join.scope) {
        const scopeSql = this.renderJoinScope(join.scope);
        if (scopeSql) {
          conditionParts.push(scopeSql);
        }
      }

      const onCondition =
        conditionParts.length === 1
          ? conditionParts[0]
          : // and() returns undefined only for empty arrays, but we know length > 1 here
            and(...conditionParts)!;

      clauses.push(buildJoinSql(join.type, join.targetTable, onCondition));
    }
    return clauses;
  }
}
