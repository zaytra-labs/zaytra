import { describe, expect, it } from "vitest";
import { eq, sql, type SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import {
  PgDialect,
  bigint,
  customType,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import {
  createJsonSectionBatch,
  jsonRowsSql,
  jsonSectionsSql,
  jsonSelect,
  mapJsonRows,
  mapJsonSection,
  type JsonSection,
} from "../json-rows/index.js";

const item = pgTable("item", {
  id: uuid("id").primaryKey(),
  title: text("title"),
  amount: bigint("amount", { mode: "bigint" }),
  rate: numeric("rate"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }),
  seenAt: timestamp("seen_at", { withTimezone: true, mode: "date" }),
});

const dialect = new PgDialect();

describe("json rows", () => {
  it("puts driver-text columns into JSON as text", () => {
    const { sql } = dialect.sqlToQuery(jsonRowsSql(item, eq(item.title, "a")));
    expect(sql).toContain(`'id', "item"."id"`);
    expect(sql).toContain(`'amount', "item"."amount"::text`);
    expect(sql).toContain(`'rate', "item"."rate"::text`);
    expect(sql).toContain(`'created_at', "item"."created_at"::text`);
    expect(sql).toContain(`'[]'::jsonb`);
  });

  it("returns every section as a column of one row", () => {
    const { sql } = dialect.sqlToQuery(
      jsonSectionsSql({ items: jsonRowsSql(item, undefined), other: jsonRowsSql(item, undefined) }),
    );
    expect(sql).toMatch(/^SELECT COALESCE\(/);
    expect(sql).toContain(`AS "items"`);
    expect(sql).toContain(`AS "other"`);
  });

  it("decodes rows as a select of the table returns them", () => {
    const [row] = mapJsonRows<typeof item.$inferSelect>(item, [
      {
        id: "0190a000-0000-7000-8000-000000000001",
        title: null,
        amount: "9007199254740993",
        rate: "1.50",
        created_at: "2026-11-22 09:46:22.261+00",
        seen_at: "2026-11-22 09:46:22.261+00",
      },
    ]);
    expect(row).toEqual({
      id: "0190a000-0000-7000-8000-000000000001",
      title: null,
      amount: 9007199254740993n,
      rate: "1.50",
      createdAt: "2026-11-22 09:46:22.261+00",
      seenAt: new Date("2026-11-22T09:46:22.261Z"),
    });
  });
});

const note = pgTable("note", {
  id: uuid("id").primaryKey(),
  itemId: uuid("item_id"),
  body: text("body"),
});

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });
const blob = pgTable("blob", { id: uuid("id").primaryKey(), data: bytea("data") });

// A builder only: nothing here reaches a database.
const db = drizzle.mock();

describe("json select", () => {
  const query = db
    .select({ item, note, size: sql<number>`length(${note.body})`.as("size") })
    .from(item)
    .leftJoin(note, eq(note.itemId, item.id))
    .orderBy(item.id);

  it("renames the columns positionally and puts driver-text columns as text", () => {
    const { sql: text } = dialect.sqlToQuery(jsonSelect(query).sql);
    expect(text).toContain(`AS "t"("c0", "c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8", "c9")`);
    expect(text).toContain(`"t"."c2"::text AS "c2"`);
    expect(text).toContain(`"t"."c4"::text AS "c4"`);
    expect(text).toContain(`"t"."c6" AS "c6"`);
    expect(text).toContain(`'[]'::json`);
  });

  it("decodes rows as the select does, with null for a missing left-joined row", () => {
    const rows = jsonSelect(query).decode([
      {
        c0: "0190a000-0000-7000-8000-000000000001",
        c1: "a",
        c2: "9007199254740993",
        c3: "1.50",
        c4: "2026-11-22 09:46:22.261+00",
        c5: "2026-11-22 09:46:22.261+00",
        c6: null,
        c7: null,
        c8: null,
        c9: null,
      },
    ]);
    expect(rows).toEqual([
      {
        item: {
          id: "0190a000-0000-7000-8000-000000000001",
          title: "a",
          amount: 9007199254740993n,
          rate: "1.50",
          createdAt: "2026-11-22 09:46:22.261+00",
          seenAt: new Date("2026-11-22T09:46:22.261Z"),
        },
        note: null,
        size: null,
      },
    ]);
  });

  it("refuses a column that JSON cannot carry", () => {
    expect(() => jsonSelect(db.select().from(blob))).toThrow(/cannot be read as JSON/);
  });
});

describe("json section batch", () => {
  const section = (name: string, run?: () => Promise<string>): JsonSection<string> => ({
    sql: sql`${name}`,
    decode: (value) => `${name}:${String(value)}`,
    ...(run ? { run } : {}),
  });

  it("runs the sections of one tick as one statement", async () => {
    const statements: SQL[] = [];
    const batch = createJsonSectionBatch(async (query) => {
      statements.push(query);
      return { s0: 1, s1: 2 };
    });
    expect(
      await Promise.all([batch(section("a")), batch(mapJsonSection(section("b"), (v) => v + "!"))]),
    ).toEqual(["a:1", "b:2!"]);
    expect(statements).toHaveLength(1);
    expect(dialect.sqlToQuery(statements[0]!).sql).toMatch(/^SELECT \$1 AS "s0", \$2 AS "s1"$/);
  });

  it("runs a section alone in its tick as a plain statement", async () => {
    let statements = 0;
    const batch = createJsonSectionBatch(async () => {
      statements++;
      return {};
    });
    expect(await batch(section("a", async () => "plain"))).toBe("plain");
    expect(statements).toBe(0);
  });

  it("rejects only the section that fails to decode", async () => {
    const batch = createJsonSectionBatch(async () => ({ s0: 1, s1: 2 }));
    const broken: JsonSection<string> = {
      sql: sql`1`,
      decode: () => {
        throw new Error("bad section");
      },
    };
    const [failed, decoded] = await Promise.allSettled([batch(broken), batch(section("b"))]);
    expect(failed.status).toBe("rejected");
    expect(decoded).toEqual({ status: "fulfilled", value: "b:2" });
  });
});
