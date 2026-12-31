---
distribution: public
tags:
  - drizzle-query
  - graphql
  - persistence
---

# Dates and times in services and Apps

Choose a column by what the value means. A deadline has an offset, a birthday is a calendar date,
and a local opening time on a particular date has no implied time zone. Services, Apps and GraphQL
return strings for all three.

| PostgreSQL                    | Drizzle builder       | GraphQL    | Database result               |
| ----------------------------- | --------------------- | ---------- | ----------------------------- |
| `timestamptz`                 | `dateTimeColumn`      | `DateTime` | `2026-02-01T10:30:45.123456Z` |
| `date`                        | `calendarDateColumn`  | `String`   | `2026-02-01`                  |
| `timestamp without time zone` | `localDateTimeColumn` | `String`   | `2026-02-01T10:30:45.123456`  |

SQL nulls stay null. PostgreSQL arrays of these types become nested arrays of the corresponding
strings. The driver preserves element order, empty arrays and null elements. Text and JSON keep
their original contents even if a string looks like a date.

## Read and write a precise instant

Use the builders from `zaytra/drizzle` for tables and views. They preserve Drizzle's defaults,
nullability and filter inference. Let PostgreSQL set database-owned times and read them back with
`returning()`. Use `now()` to share the transaction timestamp or `clock_timestamp()` to record the
wall clock at a particular operation.

```ts
import { eq, sql } from "drizzle-orm";
import { pgTable, uuid } from "drizzle-orm/pg-core";
import { dateTimeColumn, instant, instantParam } from "zaytra/drizzle";

const tasks = pgTable("tasks", {
  id: uuid("id").defaultRandom().primaryKey(),
  dueAt: dateTimeColumn("due_at").notNull(),
  createdAt: dateTimeColumn("created_at").notNull().defaultNow(),
});

const due = instant("2026-02-01T12:30:45.123456+02:00");
const [task] = await db.insert(tasks).values({ dueAt: due }).returning();
const same = await db.select().from(tasks).where(eq(tasks.dueAt, due));
const later = await db.execute(sql`SELECT id FROM tasks WHERE due_at > ${instantParam(due)}`);
```

`instant` validates the date, offset and precision and returns a `DateTimeString` in UTC. The year
must be 0001 through 9999 both before and after conversion. Include seconds and either `Z` or a
numeric offset such as `+02:00`. Fractions may contain one to six digits. Omitted or shorter
fractions are padded on the right. Dates without a time use `calendarDate`. Civil times use
`localDateTime` and reject offsets.

A JavaScript `Date` discards the last three fractional digits. Keep the original value for SQL
predicates, leases, cursors, events and retries. Use `epochMicroseconds` for exact integer
arithmetic, `addMilliseconds` to move a deadline without dropping its fractional remainder, and
`fromEpochMilliseconds` only for a clock that already reports integer milliseconds. Sequence
numbers, epoch counters and durations keep their declared units.

## Raw SQL and App transactions

Use `instantParam`, `calendarDateParam` or `localDateTimeParam` for a raw SQL value. Array
equivalents are `instantArrayParam`, `calendarDateArrayParam` and `localDateTimeArrayParam`. They
validate all elements and bind a typed parameter. For direct node-postgres queries validate each
value first, then pass it as a positional parameter. Use the host pool or `businessPoolOptions` from
`zaytra/runtime` for an application pool.

A bare parameter or a literal in arbitrary SQL is subject to PostgreSQL coercion. PostgreSQL can
round a seventh fractional digit before returning the row. The result decoder only sees the stored
value and its type. Casting a timestamp to `text` removes that type information. Keep the column
typed, or decode a known PostgreSQL text projection with `pgInstant` or `pgLocalDateTime`.

`AppDatabase` applies the same result contract to a direct query, an ordinary transaction and an
`AppTransactionalStep`. Give each result column a distinct alias. Keep the original `scheduledFor`
when retrying a scheduled App workflow.

## Upgrade a project

Update `zaytra` and `@zaytra/cli` together. Replace date-valued model builders, local temporal
scalar resolvers and assumptions about database precision. The generated inputs and outputs are
strings. The runtime validates variables and literals before calling a resolver and checks canonical
output. GraphQL truncates UTC results to milliseconds, so `.123456Z` becomes `.123Z`. Use the
returned cursor to paginate. The displayed time cannot recover the exact database key. Filter
inference uses `DateTimeFilter` for an instant and `StringFilter` for dates and civil times. Supply
a field mapping for an ambiguous computed expression.

Run `npx zaytra codegen`, `npx zaytra build` and `npx zaytra schema build`. Regenerate clients,
review inferred filters and restart pagination with fresh cursors. Apply `npx zaytra db migrate`
before starting workers. Deploy the services, Apps, gateway and workers together. The Media
migration adds recovery metadata. Existing business timestamps need no rewrite. Values previously
truncated to milliseconds cannot regain the missing digits.
