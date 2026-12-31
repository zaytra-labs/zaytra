import assert from "node:assert/strict";
import test from "node:test";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import { AppDatabase, type AppSqlPool } from "@zaytra/app-sdk";
import { businessPoolOptions } from "@zaytra/service-runtime";
import {
  calendarDateParam,
  calendarDateArrayParam,
  instantParam,
  instantArrayParam,
  localDateTimeParam,
  localDateTimeArrayParam,
} from "@zaytra/drizzle-query";

import type { Scalars } from "./api/graphql-admin/generated/types.js";
import type { smtpConnections } from "./connections/models/connections.js";

// Compile against both the actual App columns and its generated resolver types.
type RequireString<T extends string> = T;
type TemporalTypes =
  | typeof smtpConnections.$inferSelect.createdAt
  | NonNullable<typeof smtpConnections.$inferInsert.disconnectedAt>
  | Scalars["DateTime" | "CalendarDate" | "LocalDateTime"]["input" | "output"];
export type TemporalContract = RequireString<Date extends TemporalTypes ? Date : TemporalTypes>;

class Connections extends AppDatabase {
  transaction<T>(work: () => Promise<T>) {
    return this.run(work);
  }
}

const at = "2026-01-01T00:15:00.123456+02:00";
const utc = "2025-12-31T22:15:00.123456Z";
const next = "2025-12-31T22:15:00.123457Z";
const invalid = "2025-12-31T22:15:00.1234567Z";
const local = "2026-01-01T00:15:00.123456";
const date = "2026-01-01";

test("SC-tm17 validates an App statement before any executor sees its parameters", async () => {
  const calls: string[] = [];
  const connection = {
    query: async (text: string) => {
      calls.push(text);
      return { rows: [] };
    },
    release() {},
  };
  const db = new Connections({ ...connection, connect: async () => connection });
  const existing = {
    execute: async () => {
      calls.push("execute");
      return { rows: [] };
    },
  };
  const write = async () => {
    await assert.rejects(
      async () => db.pool.query(sql`UPDATE connections SET expires_at = ${instantParam(invalid)}`),
      RangeError,
    );
    await assert.rejects(
      async () =>
        db.pool.query(
          sql`SELECT ${instantArrayParam([
            [at, null],
            [invalid, next],
          ])}`,
        ),
      RangeError,
    );
  };
  await write();
  await db.transaction(write);
  await db.runWithExistingTransaction(existing, write);
  assert.deepEqual(calls, ["BEGIN", "COMMIT"]);
});

const connectionString = process.env.ZAYTRA_TEST_DATABASE_URL;
test(
  "SC-tm17 App queries preserve scalar and array OIDs in all three transaction paths",
  { skip: !connectionString },
  async () => {
    const pool = new Pool({ ...businessPoolOptions, connectionString, max: 1 });
    const db = new Connections(pool as AppSqlPool);
    const orm = drizzle(pool);
    try {
      await pool.query("CREATE TEMP TABLE app_time (at timestamptz, list timestamptz[][])");
      await pool.query("SET TIME ZONE 'Europe/Kyiv'");
      const exercise = async () => {
        const expected = {
          at: utc,
          list: [
            [utc, null],
            [null, next],
          ],
        };
        await db.pool.query(sql`TRUNCATE app_time`);
        const result = await db.pool.query(sql`
        INSERT INTO app_time VALUES (${instantParam(at)}, ${instantArrayParam([
          [at, null],
          [null, next],
        ])})
        RETURNING at, list, at + interval '1 microsecond' AS adjacent,
          ${calendarDateParam(date)} AS day, ${localDateTimeParam(local)} AS civil,
          ${calendarDateArrayParam([[date, null]])} AS days,
          ${localDateTimeArrayParam([[null, local]])} AS times,
          ${instantArrayParam(null)} AS missing, ${instantArrayParam([])} AS empty,
          ${invalid}::text AS note, ${sql.param([at, invalid])}::text[] AS labels,
          ${JSON.stringify({ at: invalid })}::jsonb AS payload`);
        assert.deepEqual(result.rows, [
          {
            ...expected,
            adjacent: next,
            day: date,
            civil: local,
            days: [[date, null]],
            times: [[null, local]],
            missing: null,
            empty: [],
            note: invalid,
            labels: [at, invalid],
            payload: { at: invalid },
          },
        ]);
        await assert.rejects(
          async () => db.pool.query(sql`UPDATE app_time SET at=${instantParam(invalid)}`),
          RangeError,
        );
        await assert.rejects(
          async () =>
            db.pool.query(sql`UPDATE app_time SET list=${instantArrayParam([[invalid]])}`),
          RangeError,
        );
        assert.deepEqual(
          (
            await db.pool.query(
              sql`SELECT * FROM app_time WHERE at = ${instantParam(utc)} AND at <> ${instantParam(next)}`,
            )
          ).rows,
          [expected],
        );
      };
      await exercise();
      await db.transaction(exercise);
      await orm.transaction((tx) => db.runWithExistingTransaction(tx, exercise));
    } finally {
      await pool.end();
    }
  },
);
