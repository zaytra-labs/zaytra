---
id: "tm10"
type: shared
title: Temporal values in service and App contracts
owners:
  - service-runtime
related:
  - "[[specs/docs/packages/drizzle-query/dates-and-times]]"
implementation:
  - packages/drizzle-query/src/temporal
  - packages/drizzle-query/src/json-rows/index.ts
  - packages/drizzle-query/src/graphql.ts
  - packages/drizzle-query/src/graphql-codegen.ts
  - packages/service-runtime/src/database/businessPoolOptions.ts
  - packages/service-runtime/src/database/DatabaseModule.ts
  - packages/service-runtime/src/database/transactionPool.ts
  - packages/service-framework/src/database.ts
  - packages/graphql-admin-foundation/src/temporal.ts
  - packages/graphql-admin-foundation/graphql/foundation.graphql
  - packages/app-graphql-runtime/src/AppGraphQLServerFactory.ts
  - packages/app-sdk/src/persistence.ts
tags:
  - database
  - graphql
  - contracts
---

## Requirements

### BR-tm11 — An instant has one UTC representation

An internal business instant must be a UTC string with a four-digit year, seconds, six fractional
digits and a final `Z`. Input must specify `Z` or a numeric offset. The instant must represent a
real calendar date in years 0001 through 9999 before and after conversion. A fraction may be absent
or have up to six digits. Validation must reject excess precision before a typed write. A calendar
date must have only the date. A local date and time must have six fractional digits in storage
results and must reject a zone. Explicit epoch counters, durations and sequence numbers must retain
their units.

#### SC-tm11 — Offset conversion crosses a calendar boundary

A caller sends `2026-01-01T00:15:00.123456+02:00`. The value becomes `2025-12-31T22:15:00.123456Z`.
A seventh fractional digit, an impossible leap day and a zone-free instant are rejected. Adding one
millisecond to an instant one microsecond before the epoch yields `1970-01-01T00:00:00.000999Z`.

### BR-tm12 — Business storage preserves precision and value shape

A service or App must see the same temporal strings through the main pool, a dedicated pool, a named
pool, a regular transaction, a workflow checkpoint transaction, a typed query, a raw query and a
mapped JSON projection. This must also hold when the application and the workflow adapter load
separate copies of the PostgreSQL driver. Arrays must retain dimensions, order, empty values and
null elements. SQL null must remain null. Text and arbitrary JSON must keep their original values. A
typed temporal parameter must be validated before sending a query, including every element of an
array. A database instant must remain exact across broker delivery and workflow replay.

#### SC-tm12 — A returned value can be used as an exact predicate

The business and workflow pools read the same row in UTC and Europe/Kyiv. In both sessions an alias,
a returned update and a nested selection carry `2026-12-15T12:30:45.123456Z`. Rebinding it matches
the row and excludes the row one microsecond later. A text column containing the database's
formatted value is unchanged.

#### SC-tm17 — An App uses one representation in three execution contexts

An App reads nested temporal arrays directly, inside a regular transaction and inside a workflow
checkpoint transaction. It gets identical arrays and null values. A typed array containing one
seven-digit fraction fails before an update reaches any executor. The stored row remains unchanged.

### BR-tm13 — API responses use milliseconds

GraphQL must map time-zone-aware timestamps to `DateTime`. Calendar dates and unzoned timestamps use
`String` and string filters. Variables and inline literals must use the same validated instant
input. Normalization must precede resolver execution and cursor binding. An invalid input must not
run a resolver. Schema construction must reject conflicting temporal scalar implementations.
Resolvers must return UTC strings with three or six fractional digits. API responses must truncate
instants to three digits without rounding. This applies to timestamp fields declared as strings and
to SMTP acceptance receipts. Internal comparisons and cursor keys must retain microseconds.

#### SC-tm13 — Responses truncate instants after resolution

A service and an App receive the same instant through a variable and a literal with an equivalent
offset. Their resolvers receive `2025-12-31T22:15:00.123456Z` and the client receives
`2025-12-31T22:15:00.123Z`. A number, a missing offset or seven fractional digits fail before
resolution. Returning a JavaScript date object fails serialization. An SMTP receipt for a whole
second ends in `.000Z`.
