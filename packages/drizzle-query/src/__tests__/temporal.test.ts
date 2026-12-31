import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { pgTable, PgDialect } from "drizzle-orm/pg-core";
import {
  calendarDate,
  localDateTime,
  instant,
  pgInstant,
  fromEpochMilliseconds,
  epochMicroseconds,
  fromEpochMicroseconds,
  addMilliseconds,
  dateTimeColumn,
  instantParam,
  instantArrayParam,
  decodeTemporalResult,
} from "../temporal/index.js";

describe("SC-tm11 exact dates and times", () => {
  it.each([
    ["2026-01-01T00:15:00.123456+02:00", "2025-12-31T22:15:00.123456Z"],
    ["2024-03-01T00:15:00.1+01:00", "2024-02-29T23:15:00.100000Z"],
    ["1900-02-28T23:59:59-00:01", "1900-03-01T00:00:59.000000Z"],
    ["0001-01-01T00:00:00Z", "0001-01-01T00:00:00.000000Z"],
    ["9999-12-31T23:59:59.999999Z", "9999-12-31T23:59:59.999999Z"],
  ])("normalizes %s", (source, value) => expect(instant(source)).toBe(value));

  it.each([
    "infinity",
    "2026-02-29T00:00:00Z",
    "2026-01-01",
    "2026-01-01 00:00:00+00",
    "2026-01-01T00:00:00",
    "2026-01-01T00:00:00.1234567Z",
    "2026-01-01T00:00:60Z",
    "2026-01-01T00:00:00+24:00",
    "2026-01-01T24:00:00Z",
    "0000-01-01T00:00:00Z",
    "0001-01-01T00:00:00+01:00",
    "9999-12-31T23:59:59-01:00",
    0,
    new Date(),
  ])("rejects %s", (source) => expect(() => instant(source)).toThrow());
  it("keeps all six digits across epoch zero", () => {
    expect(epochMicroseconds("1969-12-31T23:59:59.999999Z")).toBe(-1n);
    expect(epochMicroseconds("0001-01-01T00:00:00Z")).toBe(-62135596800000000n);
    expect(epochMicroseconds("9999-12-31T23:59:59.999999Z")).toBe(253402300799999999n);
    expect(fromEpochMilliseconds(-1)).toBe("1969-12-31T23:59:59.999000Z");
    expect(() => fromEpochMilliseconds(0.1)).toThrow();
  });
  it.each([
    "0001-01-01T00:00:00.000000Z",
    "1582-10-10T01:02:03.123456Z",
    "1969-12-31T23:59:59.999999Z",
    "1970-01-01T00:00:00.000000Z",
    "2000-02-29T23:59:59.999999Z",
    "9999-12-31T23:59:59.999999Z",
  ])("inverts epoch arithmetic exactly for %s", (source) => {
    expect(fromEpochMicroseconds(epochMicroseconds(source))).toBe(source);
  });
  it("adds milliseconds without discarding microseconds", () => {
    expect(addMilliseconds("1969-12-31T23:59:59.999999Z", 1)).toBe("1970-01-01T00:00:00.000999Z");
    expect(addMilliseconds("2000-03-01T00:00:00.000001Z", -1)).toBe("2000-02-29T23:59:59.999001Z");
    expect(() => fromEpochMicroseconds(-62135596800000001n)).toThrow();
    expect(() => fromEpochMicroseconds(253402300800000000n)).toThrow();
    expect(() => addMilliseconds("2000-01-01T00:00:00Z", 0.1)).toThrow();
  });
  it("keeps calendar and civil inputs distinct", () => {
    expect(calendarDate("2000-02-29")).toBe("2000-02-29");
    expect(localDateTime("2024-01-01T10:00:00.12")).toBe("2024-01-01T10:00:00.120000");
    expect(() => localDateTime("2024-01-01T10:00:00Z")).toThrow();
    expect(() => calendarDate("2024-01-01Z")).toThrow();
    expect(pgInstant("2026-01-01 00:00:00+00")).toBe("2026-01-01T00:00:00.000000Z");
    expect(pgInstant("1900-01-01 00:00:00.000001+00:09:21")).toBe("1899-12-31T23:50:39.000001Z");
  });
  it("validates scalar and nested bindings before SQL", () => {
    const bad = "2026-01-01T00:00:00.1234567Z";
    const good = "2026-01-01T00:00:00.123456Z";
    const dialect = new PgDialect();
    const model = pgTable("time", {
      at: dateTimeColumn("at").notNull().defaultNow(),
      list: dateTimeColumn("list").array().array(),
    });
    expect(() => model.at.mapToDriverValue(bad)).toThrow();
    expect(() => model.list.mapToDriverValue([[bad]])).toThrow();
    expect(() => instantArrayParam([[good, bad]])).toThrow();
    expect(() => instantParam(bad)).toThrow();
    expect(dialect.sqlToQuery(sql`SELECT ${instantParam(good)}`)).toMatchObject({
      sql: "SELECT $1::timestamptz",
      params: [good],
    });
    expect(model.list.mapFromDriverValue('{{"2026-01-01 00:00:00.123456+00",NULL}}')).toEqual([
      [good, null],
    ]);
    const result = {
      fields: [
        { name: "at", dataTypeID: 1185 },
        { name: "text", dataTypeID: 25 },
      ],
      rows: [{ at: '{"2026-01-01 00:00:00.123456+00",NULL}', text: bad }],
    };
    expect(decodeTemporalResult(result).rows).toEqual([{ at: [good, null], text: bad }]);
    expect(() =>
      decodeTemporalResult({
        fields: [{ name: "at", dataTypeID: 1184 }],
        rows: [{ at: new Date() }],
      }),
    ).toThrow();
  });
});
