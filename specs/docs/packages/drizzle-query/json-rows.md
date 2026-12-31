---
tags:
  - package
  - drizzle
related:
  - specs/docs/packages/drizzle-query/index
---

# Multiple tables in one query (`@zaytra/drizzle-query/json-rows`)

A read that assembles an entity from several tables (a definition and its versions, a record and its
translations, settings and their items) sends a single statement to the database instead of one
query per table. Each table is a section: a JSON array of its rows in a separate column of the
single result row.

Built-in services import the functions from `@zaytra/drizzle-query/json-rows`; `defineService`
services and client projects import them from `zaytra/drizzle`.

| Function                                  | Purpose                                                                 |
| ----------------------------------------- | ----------------------------------------------------------------------- |
| `jsonRowsSql(table, where, orderBy?)`     | Table rows that pass `where`, as a JSON array; `[]` when there are none |
| `jsonSectionsSql({ name: section, ... })` | A single `SELECT` where each section is a column named after its key    |
| `mapJsonRows<T>(table, value)`            | Section rows in the form the table's `select()` would return them       |

A value goes into JSON in the same form the driver returns it: timestamps, dates, intervals, 64-bit
integers and `numeric` as text (`column::text`), other types as JSON values. `mapJsonRows` decodes
them with the column's `mapFromDriverValue` method, so the rows match the rows of a regular
`select()` down to the types (`bigint` and canonical temporal strings).

```typescript
const [row] = (
  await db.execute<Record<string, unknown>>(
    jsonSectionsSql({
      templates: jsonRowsSql(
        template,
        and(eq(template.projectId, projectId), inArray(template.id, ids)),
      ),
      translations: jsonRowsSql(
        templateTranslation,
        and(
          eq(templateTranslation.projectId, projectId),
          inArray(templateTranslation.templateId, ids),
        ),
      ),
    }),
  )
).rows;
const templates = mapJsonRows<Template>(template, row?.templates ?? []);
```

Sections are executed sequentially within one backend.

## Sections of different reads

Independent reads needed within the same tick (cache groups of one wave,
[[specs/docs/patterns/dataloader]]) are sent as one statement through a batch executor.

| Function                           | Purpose                                                                                                     |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `jsonSelect(query)`                | Rows of a drizzle select as a section; decoded the same way the select itself decodes them                  |
| `mapJsonSection(section, map)`     | A section whose result is passed through `map`                                                              |
| `runJsonSection(section)`          | The same section as a separate regular query                                                                |
| `createJsonSectionBatch(execute)`  | Sections requested before the next `setImmediate` become one statement; a single section is a regular query |
| `jsonRowsExecutor(batch, execute)` | A `DrizzleExecutor` whose statements become sections (relay batches)                                        |

`jsonSelect` renames the select columns positionally (`AS t(c0, c1, …)`), so identical column names
of joined tables do not collide. Columns that the driver returns as text go into JSON as text, and
the rows are decoded by drizzle's `mapResultRow` function: nested tables, `null` for a left-join row
and column modes match a regular select. A computed field (`sql`) must have a type that JSON carries
without loss: boolean, 32-bit integer, floating-point number, text, uuid, json or an array of such
values. Temporal arrays use the base column's decoder on PostgreSQL array text so that nested arrays
and null elements survive. A `bytea` or geometry column is rejected when the section is built.
`jsonRowsExecutor` is only suitable for statements with unique column names and without timestamps,
64-bit integers and `numeric` among the values read.

A statement error rejects all of its sections; a decoding error rejects only its own section. The
sections of one statement run sequentially under a single `statement_timeout`: on a warm database
this is no slower than parallel queries, because planning each separate query costs more than
executing it, and on a cold database it does not overlap waiting for pages of different sections.
