import { describe, expect, it } from "@jest/globals";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import { pgTable, text, integer } from "drizzle-orm/pg-core";
import {
  calendarDateColumn,
  dateTimeColumn,
  instantParam,
  localDateTimeColumn,
} from "@zaytra/drizzle-query";
import { jsonSelect, jsonRowsSql, mapJsonRows } from "@zaytra/drizzle-query/json-rows";
import { businessPoolOptions } from "./businessPoolOptions.js";
import { TransactionPool } from "./transactionPool.js";

const connectionString = process.env.ZAYTRA_TEST_DATABASE_URL;
const integration = connectionString ? describe : describe.skip;
integration("Temporal SQL I/O", () => {
  const pools = [
    ["business", Pool],
    ["workflow", TransactionPool],
  ] as const;
  it.each(pools)("SC-tm12 preserves microseconds in %s", async (_, PoolClass) => {
    const pool = new PoolClass({ connectionString, ...businessPoolOptions, max: 1 });
    const control = new Pool({ connectionString, max: 1 });
    try {
      const t = pgTable("time_test", {
        id: integer("id").primaryKey(),
        at: dateTimeColumn("at").notNull(),
        note: text("note"),
        dates: calendarDateColumn("dates").array(),
        civil: localDateTimeColumn("civil").array(),
        instants: dateTimeColumn("instants").array().array(),
      });
      const db = drizzle(pool);
      await pool.query(
        "CREATE TEMP TABLE time_test(id int primary key, at timestamptz not null, note text, dates date[], civil timestamp[], instants timestamptz[][])",
      );
      const exact = "2026-12-15T12:30:45.123456Z",
        next = "2026-12-15T12:30:45.123457Z";
      const note = "2026-12-15 12:30:45.123456+00";
      const expected = {
        id: 1,
        at: exact,
        note,
        dates: ["2026-12-15", null],
        civil: ["2026-12-15T12:30:45.123456", null],
        instants: [
          [exact, null],
          [null, next],
        ],
      };
      const read = sql`SELECT *, at + interval '1 microsecond' AS adjacent, at = ${instantParam(exact)} AS matches, at = ${instantParam(next)} AS different FROM time_test`;
      expect((await control.query("SELECT now() AS at")).rows[0].at).toBeInstanceOf(Date);
      for (const zone of ["UTC", "Europe/Kyiv"]) {
        await pool.query("SELECT set_config('TimeZone',$1,false)", [zone]);
        await pool.query("TRUNCATE time_test");
        await pool.query(
          "INSERT INTO time_test VALUES ($1,$2,$3,$4,$5,$6)",
          Object.values(expected),
        );
        expect((await pool.query("SELECT * FROM time_test")).rows).toEqual([expected]);
        expect(await db.select().from(t)).toEqual([expected]);
        expect((await db.execute(read)).rows).toEqual([
          { ...expected, adjacent: next, matches: true, different: false },
        ]);
        await db.transaction(async (tx) => {
          expect((await tx.execute(read)).rows[0]).toMatchObject({ at: exact, adjacent: next });
          expect(await tx.update(t).set({ at: exact }).returning()).toEqual([expected]);
          const section = jsonSelect(tx.select().from(t));
          const [row] = (
            await tx.execute(
              sql`SELECT ${jsonRowsSql(t, undefined)} AS rows, ${section.sql} AS selected`,
            )
          ).rows;
          expect(mapJsonRows(t, row.rows)).toEqual([expected]);
          expect(section.decode(row.selected)).toEqual([expected]);
        });
        const invalid = "2026-12-15T12:30:45.1234567Z";
        await expect(async () => db.update(t).set({ at: invalid }).returning()).rejects.toThrow();
        expect((await db.select().from(t))[0].at).toBe(exact);
        expect(
          (await pool.query("SELECT $1::timestamptz AS at, $1::text AS note", [invalid])).rows[0]
            .at,
        ).toBe(next);
      }
    } finally {
      await pool.end();
      await control.end();
    }
  });
});
