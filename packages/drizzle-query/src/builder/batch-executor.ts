import { decodeTemporalResult } from "../temporal/index.js";
import { sql, type SQL } from "drizzle-orm";
import type { DrizzleExecutor, OrderByItem } from "../types.js";

export type PageBatch = {
  requests: readonly { index: number; inputIndex: number; plan: SqlBatchPlan }[];
  requestColumn: string;
  positionColumn: string;
};

export type BatchOptions = {
  maxBatchSize?: number;
  /** Optional set-based page SQL. Relay still validates inputs and finalizes cursors/pageInfo. */
  compilePages?: (batch: PageBatch) => SQL | undefined;
};

export function batchSize(options?: BatchOptions): number {
  const size = options?.maxBatchSize ?? 50;
  if (!Number.isSafeInteger(size) || size < 1 || size > 500) {
    throw new Error("maxBatchSize must be an integer between 1 and 500");
  }
  return size;
}

export function resultRows<Row>(result: unknown): Row[] {
  if (Array.isArray(result)) {
    return result as Row[];
  }
  if (result && typeof result === "object" && "rows" in result) {
    // Raw Drizzle executors may return PostgreSQL text even with a pool policy.
    return decodeTemporalResult(result as Parameters<typeof decodeTemporalResult>[0]).rows as Row[];
  }
  return [];
}

export type SqlBatchPlan = {
  sql: SQL;
  columns: string[];
  order?: OrderByItem<string>[];
  inputIndex?: number;
};

/** UNION compatible projections without JSON conversion, preserving driver scalar types. */
export async function executeSqlBatch<Row>(
  db: DrizzleExecutor,
  plans: readonly SqlBatchPlan[],
  options?: BatchOptions,
  compile?: BatchOptions["compilePages"],
): Promise<Row[][]> {
  const size = batchSize(options);
  const output: Row[][] = plans.map(() => []);
  const groups = new Map<string, number[]>();
  plans.forEach((plan, index) => {
    const key = JSON.stringify(plan.columns);
    const group = groups.get(key) ?? [];
    group.push(index);
    groups.set(key, group);
  });
  for (const indexes of groups.values()) {
    for (let offset = 0; offset < indexes.length; offset += size) {
      const chunk = indexes.slice(offset, offset + size);
      const columns = plans[chunk[0]].columns;
      let key = "__relay_request";
      while (columns.includes(key)) {
        key += "_";
      }
      let position = "__relay_position";
      while (columns.includes(position)) {
        position += "_";
      }
      const branches = chunk.map((index) => {
        const plan = plans[index];
        const ordering = plan.order?.length
          ? sql`ORDER BY ${sql.join(
              plan.order.map(
                (item) =>
                  sql`${sql.identifier(item.field)} ${item.direction === "asc" ? sql`ASC` : sql`DESC`}`,
              ),
              sql`, `,
            )}`
          : sql``;
        return sql`(SELECT ${index}::integer AS ${sql.identifier(key)}, row_number() OVER (${ordering}) AS ${sql.identifier(position)}, batch_row.* FROM (${plan.sql}) AS batch_row)`;
      });
      const query =
        compile?.({
          requests: chunk.map((index) => ({
            index,
            inputIndex: plans[index].inputIndex ?? index,
            plan: plans[index],
          })),
          requestColumn: key,
          positionColumn: position,
        }) ??
        sql`${sql.join(branches, sql` UNION ALL `)} ORDER BY ${sql.identifier(key)}, ${sql.identifier(position)}`;
      const rows = resultRows<Record<string, unknown>>(await db.execute(query));
      for (const row of rows) {
        const index = Number(row[key]);
        const { [key]: _key, [position]: _position, ...data } = row;
        output[index].push(data as Row);
      }
    }
  }
  return output;
}
