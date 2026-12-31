import * as orm from "drizzle-orm";
import { Column, getTableColumns, is, sql, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";

/**
 * Rows of several tables in one statement: each table is a JSON array in its own column, so the
 * tables share one round trip. A value is put into JSON in the form the driver returns it (text for
 * timestamps, 64-bit integers and numerics) and decoded by the column, so the rows equal the rows
 * of a plain select of the table.
 */

const DRIVER_TEXT_COLUMN_TYPES = new Set([
  "PgTimestamp",
  "PgTimestampString",
  "PgDate",
  "PgDateString",
  "PgTime",
  "PgInterval",
  "PgBigInt53",
  "PgBigInt64",
  "PgBigSerial53",
  "PgBigSerial64",
  "PgNumeric",
  "PgNumericNumber",
  "PgNumericBigInt",
  "PgInet",
  "PgCidr",
  "PgMacaddr",
  "PgMacaddr8",
]);

/** The rows of `table` passing `where`, as a JSON array; `[]` without rows. */
export function jsonRowsSql(table: PgTable, where: SQL | undefined, orderBy: SQL[] = []): SQL {
  const pairs = tableColumns(table).map(([, column]) => {
    const value = driverText(column) ? sql`${column}::text` : sql`${column}`;
    return sql`${sql.raw(`'${column.name.replaceAll("'", "''")}'`)}, ${value}`;
  });
  const order = orderBy.length > 0 ? sql` ORDER BY ${sql.join(orderBy, sql`, `)}` : sql``;
  return sql`COALESCE((
    SELECT jsonb_agg(jsonb_build_object(${sql.join(pairs, sql`, `)})${order})
    FROM ${table}
    ${where ? sql`WHERE ${where}` : sql``}
  ), '[]'::jsonb)`;
}

/** One statement returning every section as a column of its single row. */
export function jsonSectionsSql(sections: Readonly<Record<string, SQL>>): SQL {
  return sql`SELECT ${sql.join(
    Object.entries(sections).map(([name, section]) => sql`${section} AS ${sql.identifier(name)}`),
    sql`, `,
  )}`;
}

/** Decodes the rows of `jsonRowsSql` as a select of the table would return them. */
export function mapJsonRows<T>(table: PgTable, rows: unknown): T[] {
  if (!Array.isArray(rows)) {
    throw new Error("JSON rows section must be an array");
  }
  const columns = tableColumns(table);
  return rows.map((row: Record<string, unknown>) => {
    const decoded: Record<string, unknown> = {};
    for (const [key, column] of columns) {
      const value = row[column.name];
      decoded[key] =
        value === null || value === undefined ? null : column.mapFromDriverValue(value);
    }
    return decoded as T;
  });
}

function tableColumns(table: PgTable): [string, PgColumn][] {
  return Object.entries(getTableColumns(table)) as [string, PgColumn][];
}

// ─────────────────────────────────────────────────────────────────────────
// Sections of one statement
// ─────────────────────────────────────────────────────────────────────────

/** A part of a one-statement read: `sql` yields one JSON value, `decode` turns it into the result. */
export interface JsonSection<T> {
  readonly sql: SQL;
  decode(value: unknown): T;
  /** The same read as a plain statement; used when the section is alone in its statement. */
  run?(): Promise<T>;
}

/** Runs a section together with the other sections requested in the same tick. */
export type JsonSectionBatch = <T>(section: JsonSection<T>) => Promise<T>;

/** Columns a JSON value cannot carry as the driver returns them. */
const JSON_UNSUPPORTED_COLUMN_TYPES = new Set([
  "PgBytea",
  "PgCustomColumn",
  "PgPointTuple",
  "PgPointObject",
  "PgLine",
  "PgLineABC",
  "PgGeometry",
  "PgGeometryObject",
  "PgVector",
  "PgHalfVector",
  "PgSparseVector",
  "PgBinaryVector",
]);

interface SelectedField {
  path: string[];
  field: unknown;
}

/** Row mapping of drizzle itself: the section rows decode exactly as the select decodes its rows. */
const rowMapping = orm as unknown as {
  orderSelectedFields(fields: Record<string, unknown>): SelectedField[];
  mapResultRow<T>(
    fields: SelectedField[],
    row: unknown[],
    joinsNotNullableMap: Record<string, boolean> | undefined,
  ): T;
};
if (
  typeof rowMapping.orderSelectedFields !== "function" ||
  typeof rowMapping.mapResultRow !== "function"
) {
  throw new Error("drizzle-orm does not expose orderSelectedFields and mapResultRow");
}

/** Internals of a drizzle select builder that its own execution uses. */
interface SelectInternals {
  config: { fields: Record<string, unknown> };
  joinsNotNullableMap?: Record<string, boolean>;
}

/**
 * The rows of a drizzle select as a section, decoded as the select decodes them (nested tables,
 * `null` of a left-joined table, column modes). Every output column is renamed positionally, so
 * equal column names of joined tables do not collide; driver-text columns go into JSON as text.
 * A computed (`sql`) field must have a JSON-faithful type: boolean, 32-bit integer, float, text,
 * uuid, json or an array of those. The section keeps the order of the select.
 */
export function jsonSelect<TRow>(
  query: PromiseLike<TRow[]> & { getSQL(): SQL },
): JsonSection<TRow[]> {
  const internals = query as unknown as SelectInternals;
  const fields = rowMapping.orderSelectedFields(internals.config.fields);
  const names = fields.map((_, index) => `c${index}`);
  const values = fields.map(({ field }, index) => {
    const ref = sql`${sql.identifier("t")}.${sql.identifier(names[index]!)}`;
    return sql`${jsonValueSql(field, ref)} AS ${sql.identifier(names[index]!)}`;
  });
  const aliases = sql.join(
    names.map((name) => sql.identifier(name)),
    sql`, `,
  );
  return {
    sql: sql`COALESCE((
      SELECT json_agg(${sql.identifier("r")})
      FROM (
        SELECT ${sql.join(values, sql`, `)}
        FROM (${query.getSQL()}) AS ${sql.identifier("t")}(${aliases})
      ) AS ${sql.identifier("r")}
    ), '[]'::json)`,
    decode: (value) =>
      jsonArray(value).map((row: Record<string, unknown>) =>
        rowMapping.mapResultRow<TRow>(
          fields,
          names.map((name) => row[name] ?? null),
          internals.joinsNotNullableMap,
        ),
      ),
    run: async () => query,
  };
}

/** The section with its result passed through `map`. */
export function mapJsonSection<T, R>(
  section: JsonSection<T>,
  map: (value: T) => R,
): JsonSection<R> {
  const run = section.run;
  return {
    sql: section.sql,
    decode: (value) => map(section.decode(value)),
    ...(run ? { run: async () => map(await run.call(section)) } : {}),
  };
}

/** Runs the section alone as a plain statement. */
export function runJsonSection<T>(section: JsonSection<T>): Promise<T> {
  if (!section.run) {
    throw new Error("JSON section has no plain statement");
  }
  return section.run();
}

/**
 * Executor for code that runs raw statements (`DrizzleExecutor`): each statement becomes a section
 * of `batch` with its rows as JSON objects. Only for statements with unique column names and
 * JSON-faithful row values (no timestamps, 64-bit integers or numeric among the values read).
 */
export function jsonRowsExecutor(
  batch: JsonSectionBatch,
  execute: (query: SQL) => Promise<Record<string, unknown>[]>,
): { execute(query: SQL): Promise<{ rows: Record<string, unknown>[] }> } {
  return {
    execute: async (query) => ({
      rows: await batch<Record<string, unknown>[]>({
        sql: sql`COALESCE((SELECT json_agg(${sql.identifier("r")}) FROM (${query}) AS ${sql.identifier("r")}), '[]'::json)`,
        decode: (value) => jsonArray(value),
        run: () => execute(query),
      }),
    }),
  };
}

/**
 * Sections requested in one tick (up to the next `setImmediate`) go to the database as one
 * statement (`jsonSectionsSql`), each section a column of its single row. A section alone in its
 * tick runs as a plain statement when it has `run`. A failed statement rejects all its sections;
 * a section that fails to decode rejects only itself. Sections of one statement run one after
 * another in one backend.
 */
export function createJsonSectionBatch(
  execute: (query: SQL) => Promise<Record<string, unknown> | undefined>,
): JsonSectionBatch {
  type Pending = {
    section: JsonSection<unknown>;
    resolve: (value: unknown) => void;
    reject: (error: unknown) => void;
  };
  let queue: Pending[] = [];
  const flush = async () => {
    const batch = queue;
    queue = [];
    const alone = batch.length === 1 ? batch[0]!.section.run : undefined;
    if (alone) {
      await alone.call(batch[0]!.section).then(batch[0]!.resolve, batch[0]!.reject);
      return;
    }
    let row: Record<string, unknown> | undefined;
    try {
      row = await execute(
        jsonSectionsSql(
          Object.fromEntries(batch.map((item, index) => [`s${index}`, item.section.sql])),
        ),
      );
    } catch (error) {
      batch.forEach((item) => item.reject(error));
      return;
    }
    batch.forEach((item, index) => {
      try {
        item.resolve(item.section.decode(row?.[`s${index}`]));
      } catch (error) {
        item.reject(error);
      }
    });
  };
  return <T>(section: JsonSection<T>) =>
    new Promise<T>((resolve, reject) => {
      queue.push({ section, resolve: resolve as (value: unknown) => void, reject });
      if (queue.length === 1) {
        setImmediate(() => void flush());
      }
    });
}

/** JSON value of a selected field in the form the driver returns it. */
function driverText(column: PgColumn) {
  if (DRIVER_TEXT_COLUMN_TYPES.has(column.columnType)) {
    return true;
  }
  if (column.columnType !== "PgArray") {
    return false;
  }
  let base = column;
  while (base.columnType === "PgArray") {
    base = (base as PgColumn & { baseColumn: PgColumn }).baseColumn;
  }
  return base.columnType === "PgTimestampString" || base.columnType === "PgDateString";
}

function jsonValueSql(field: unknown, ref: SQL): SQL {
  if (!is(field, Column)) {
    return ref;
  }
  const column = field as PgColumn;
  if (driverText(column)) {
    return sql`${ref}::text`;
  }
  const base =
    column.columnType === "PgArray"
      ? (column as unknown as { baseColumn: PgColumn }).baseColumn
      : null;
  if (
    JSON_UNSUPPORTED_COLUMN_TYPES.has(column.columnType) ||
    (base &&
      (DRIVER_TEXT_COLUMN_TYPES.has(base.columnType) ||
        JSON_UNSUPPORTED_COLUMN_TYPES.has(base.columnType) ||
        base.columnType === "PgArray"))
  ) {
    throw new Error(`Column ${column.name} (${column.columnType}) cannot be read as JSON`);
  }
  return ref;
}

function jsonArray(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) {
    throw new Error("JSON section must be an array");
  }
  return value as Record<string, unknown>[];
}
