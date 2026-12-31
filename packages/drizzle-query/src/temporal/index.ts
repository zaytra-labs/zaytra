import { sql } from "drizzle-orm";
import { date, timestamp, type PgColumn, type PgTable } from "drizzle-orm/pg-core";
import { parse } from "postgres-array";
import { calendarDate, instant, localDateTime, pgInstant, pgLocalDateTime } from "./codec.js";
export * from "./codec.js";
export * from "./validation.js";

type Convert = (value: unknown) => string;
export type TemporalArray = readonly (string | null | TemporalArray)[];

function mapArray(value: unknown, convert: Convert): TemporalArray {
  if (!Array.isArray(value)) {
    throw new TypeError("Expected a PostgreSQL array");
  }
  return value.map((v) => {
    if (v === null) {
      return null;
    }
    return Array.isArray(v) ? mapArray(v, convert) : convert(v);
  });
}

function arrayDecoder(decode: Convert) {
  return (value: unknown) =>
    typeof value === "string" ? parse(value, decode) : mapArray(value, decode);
}

const scalarDecoders = new Map<number, Convert>([
  [1082, calendarDate],
  [1114, pgLocalDateTime],
  [1184, pgInstant],
]);
const arrayDecoders = new Map([
  [1182, arrayDecoder(calendarDate)],
  [1115, arrayDecoder(pgLocalDateTime)],
  [1185, arrayDecoder(pgInstant)],
]);
export function temporalDecoder(oid: number) {
  return scalarDecoders.get(oid) ?? arrayDecoders.get(oid);
}

/** For executors supplied by a host. Never inspect fields without a temporal OID. */
export function decodeTemporalResult<
  T extends { rows: object[]; fields?: readonly { name: string; dataTypeID: number }[] },
>(result: T): T {
  for (const field of result.fields ?? []) {
    const decode = temporalDecoder(field.dataTypeID);
    if (!decode) {
      continue;
    }
    for (const row of result.rows) {
      const record = row as Record<string, unknown>;
      const value = record[field.name];
      if (value !== null) {
        record[field.name] = decode(value);
      }
    }
  }
  return result;
}

// Drizzle's public customType loses the native timestamp identity, defaultNow
// and filter inference. Decorate only these builders, never global prototypes.
interface RuntimeBuilder {
  build(table: PgTable): PgColumn;
  array(size?: number): RuntimeBuilder;
}
function withCodec<T>(builder: T, decode: Convert, encode: Convert, array = false): T {
  const target = builder as unknown as RuntimeBuilder;
  const build = target.build.bind(target);
  const makeArray = target.array.bind(target);
  target.build = (table) => {
    const column = build(table);
    column.mapFromDriverValue = array ? arrayDecoder(decode) : decode;
    if (!array) {
      column.mapToDriverValue = encode;
    }
    return column;
  };
  target.array = (size) => withCodec(makeArray(size), decode, encode, true);
  return builder;
}

// PostgreSQL's unconstrained timestamp stores all six digits. Omitting the
// typmod also keeps the existing DDL and schema snapshots unchanged.
export function dateTimeColumn<T extends string>(name: T) {
  return withCodec(timestamp(name, { withTimezone: true, mode: "string" }), pgInstant, instant);
}
export function localDateTimeColumn<T extends string>(name: T) {
  return withCodec(
    timestamp(name, { withTimezone: false, mode: "string" }),
    pgLocalDateTime,
    localDateTime,
  );
}
export function calendarDateColumn<T extends string>(name: T) {
  return withCodec(date(name, { mode: "string" }), calendarDate, calendarDate);
}

export function instantParam(value: string | null) {
  return sql`${sql.param(value === null ? null : instant(value))}::timestamptz`;
}
export function localDateTimeParam(value: string | null) {
  return sql`${sql.param(value === null ? null : localDateTime(value))}::timestamp`;
}
export function calendarDateParam(value: string | null) {
  return sql`${sql.param(value === null ? null : calendarDate(value))}::date`;
}
export function instantArrayParam(value: TemporalArray | null) {
  return sql`${sql.param(value === null ? null : mapArray(value, instant))}::timestamptz[]`;
}
export function localDateTimeArrayParam(value: TemporalArray | null) {
  return sql`${sql.param(value === null ? null : mapArray(value, localDateTime))}::timestamp[]`;
}
export function calendarDateArrayParam(value: TemporalArray | null) {
  return sql`${sql.param(value === null ? null : mapArray(value, calendarDate))}::date[]`;
}
