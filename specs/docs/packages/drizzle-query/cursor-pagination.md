---
tags:
  - drizzle-query
  - pagination
  - cursor
  - relay
  - keyset
related:
  - specs/docs/packages/drizzle-query/index
  - specs/docs/packages/drizzle-query/query-builder
  - specs/docs/packages/graphql-resolver/index
  - specs/docs/patterns/dataloader
---

# Relay pagination and batched connection loading

A repository declares a connection via `createRelayQuery(createQuery(...))`. SQL seek, cursor
encoding and `pageInfo` computation belong to `@zaytra/drizzle-query`. Service application code does
not use low-level cursor builders and does not implement pagination by hand.

```typescript
const versionRelayQuery = createRelayQuery(createQuery(version).maxLimit(100), {
  name: "version",
  tieBreaker: "id",
});

type VersionConnectionInput = InferRelayInput<typeof versionRelayQuery>;
```

`name` is stable, and `tieBreaker` is unique and selectable. Argument types are inferred from the
query. The repository combines the user's `where` with the mandatory tenant/domain constraints via
`_and`. The same resulting filter is applied to the page and to `totalCount`.

## Arguments and cursor

Exactly one of `first` or `last` is passed: a positive integer no greater than `maxLimit`. `first`
allows `after`, `last` allows `before`. The opposite argument is not allowed.

A cursor is bound to the query source, the connection type, the filters and the sorting. Project and
parent identifiers are part of the mandatory `where`, so a cursor of another project or parent is
rejected. Changing the filter, including the contents of a subquery, requires a new request without
a cursor. Relay returns an error instead of silently falling back to the first page.

Keep all six fractional digits in a timestamp sort key. GraphQL normalizes offsets before hashing
the filter. Direct callers use `instant(value)` from `zaytra/drizzle` on instant bounds before
building the filter. Equivalent offsets then yield the same cursor. A one-microsecond change is a
different bound. Never convert a seek value through a JavaScript `Date`.

The sort is extended with a unique tie-breaker. Backward fetching inverts the SQL order but returns
edges in the original order. Nullable sort fields use PostgreSQL ordering: `ASC NULLS LAST`,
`DESC NULLS FIRST`. Sort fields are selected automatically to build the cursor, even if they are not
requested in `select`; the extra fields do not end up in the returned projection.

## Page and count

```typescript
const page = await versionRelayQuery.execute(db, input);
const totalCount = await versionRelayQuery.count(db, { where: input.where });
```

`page` contains `edges`, `pageInfo` and `filtersChanged` (`false` for a successful Relay request).
`totalCount` counts the whole filtered set without the cursor and the page limit.

For the current direction `limit + 1` records are fetched, including when `limit = maxLimit`. The
internal SQL limit allows this extra row, while the public page size stays limited by `maxLimit`.
The extra row is not included in the page result. When a cursor is present, the opposite side is
checked with a separate `EXISTS`, including its boundary. The presence of a cursor by itself does
not prove that a previous or next page exists: its anchor record may have been deleted. An empty
page has both edge cursors equal to `null`, but `totalCount` may be non-zero.

## Batch execution

```typescript
const pages = await versionRelayQuery.executeBatch(db, inputs);
const counts = await versionRelayQuery.countBatch(
  db,
  inputs.map(({ where }) => ({ where })),
);
```

Each position is an independent connection with its own filters, sort, cursor and limit. The order
of results matches the order of inputs; duplicate keys and empty results keep their positions. A
preparation error for a particular input is returned as an `Error` at its position. An SQL execution
error rejects the whole call. The repository does not run `countBatch` for inputs with a page error.

The batch uses a parameterized `UNION ALL` with a separate `LIMIT` on each branch. A shared `LIMIT`
across several parents is not allowed. Branches with the same SQL projection are combined; different
projections run as separate groups. Internal position columns ensure the result order. Values are
returned via the driver's regular types, without converting the row to JSON.

Opposite-side checks are also batched. For one group of at most 50 inputs, the first page takes one
SQL statement, and count takes one more. When a cursor is present, one SQL statement with `EXISTS`
checks is added. This is the number of round trips, not a promise of constant SQL cost: each branch
runs its own fetch, and count may read the whole matching set.

`maxBatchSize` defaults to 50; integer values from 1 to 500 are allowed. Larger groups are split
into sequential chunks. An empty input runs no SQL. Both operations take the `{ maxBatchSize }`
parameter as the third argument.

For a homogeneous page, the repository may pass `compilePages` in the same options. The callback
receives a chunk of `requests` with the result index `index`, the original input index `inputIndex`
and the prepared `plan`, as well as the names of the internal columns `requestColumn` and
`positionColumn`. It returns SQL with the same projection and internal columns, or `undefined` to
use the regular `UNION ALL`. Input validation, cursor binding and `pageInfo` construction stay in
Relay. The callback is not called for `count` and the opposite-side `EXISTS`; unknown or unsupported
conditions must not be lost when replacing the SQL. Indexes are not renumbered when splitting into
chunks or skipping failed inputs.

A typical case: first pages of child records for many owners. Instead of repeating the same join for
each owner, the repository builds one `jsonb_to_recordset` and `LATERAL`, and `LIMIT first + 1` is
applied inside `LATERAL` separately for each owner. Pages with a cursor and the backward direction
keep running the shared Relay SQL.

`executeConnections` combines both operations for a connection batch:

```typescript
const results = await versionRelayQuery.executeConnections(
  db,
  keys.map(({ input, withCount }) => ({ input, withCount })),
);
```

Result positions match the keys. `count` runs only for keys with `withCount` and without a page
error. For the rest, `totalCount` is `null`. A key error stays an `Error` at its position.

## Request-scoped loader

`createConnectionLoader` from `@zaytra/graphql-resolver` combines full connection keys. A key
includes the parent scope and all arguments that affect the result. `cacheKey` must serialize this
data stably, preserving the order of `orderBy`. The tenant/authorization context is bound to the
loader instance; instances are not shared between requests.

```typescript
const loader = createConnectionLoader({
  batch: (keys) => repository.version.getConnectionsByDocumentIds(keys),
  cacheKey: (key) => hashFilters(key),
  maxBatchSize: 50,
});
```

Here `hashFilters` from `@zaytra/drizzle-query/cursor` applies to serializable GraphQL arguments.
SQL/subquery descriptors require their own semantic cache key and are not passed to this function.

`BaseConnectionResolver.$preload()` calls the loader, and its batch callback calls the repository.
The repository returns a full `ConnectionData`: `edges` with stable `nodeId`, `pageInfo`,
`totalCount`. Entities continue to be loaded by the existing entity loaders.

To wire up another connection, the loader and the Relay batch API are reused. Only the query
definition, the scope and the repository's domain constraints change.
