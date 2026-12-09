---
id: "bg26"
type: feature
title: "Admin API query `AuditQuery.auditEntries`"
status: draft
service: audit
owners:
  - audit
parent: "[[specs/canonical/services/audit/index]]"
api:
  - AuditQuery.auditEntries
implementation:
  - services/audit/src/api/graphql-admin/schema/audit.graphql
includes:
  - spec: "ghqd"
    ref: "[[specs/canonical/services/audit/query-query-audit-query]]"
tags:
  - admin
  - graphql
  - query
---

## Requirements

### BR-c5h2 — `auditEntries` builds the set only for the current project

`AuditQuery.auditEntries` must apply the organization and project from the verified context as
mandatory constraints before user filters, sorting, pagination, and counting. `where`, a global ID,
or a cursor must not weaken or replace this boundary. `edges` and `totalCount` must be computed over
the same project scope.

#### SC-n8w7 — Storage contains the history of several projects

Two projects have records with matching attributes. The query returns only the records of the
selected project, and `totalCount` does not count the records of another project or organization.

#### SC-u3f9 — Filter points to an entity of another project

An administrator specifies a syntactically valid global ID of an entity of another project. The
mandatory scope constraint is combined with the filter by logical AND; other projects' records and
their count are not returned.

### BR-r7k4 — List filters have combined and explicit semantics

`where` must support filters by the global IDs of the aggregate, the target, and the subject of the
change, by the values of `actions` and `commands`, and by the inclusive bounds `occurredFrom` and
`occurredTo`. Different specified fields are combined by logical AND; within `actions` and
`commands`, a match with one value is enough. Comparison of `commands` is exact and case-sensitive.
The order and repetition of elements in `actions` and `commands` do not change the meaning of the
filter. `targetId` must match the aggregate root or the target of at least one operation. A repeated
target within one event must not duplicate the record. A missing `where`, a missing field, and an
empty list must not restrict the set by the corresponding attribute.

#### SC-b6m1 — Combined filter applied

An administrator specifies an aggregate, a subject of the change, several actions, a command, and a
time interval. Only records of the current project that match all specified fields at once are
returned; `totalCount` uses the same resulting filter.

#### SC-y2p8 — Operation target filter applied

A target was changed in several aggregate events, and in one event it is mentioned by several
operations. `where.targetId` returns each relevant record exactly once and does not return events
without this target.

#### SC-d9c5 — Record is on the time boundary

Records have `occurredAt` equal to `occurredFrom` and `occurredTo`. Both boundary records are
included, and records outside the interval are included in neither the edges nor `totalCount`.

#### SC-c4m7 — Commands are compared exactly, and filter repetitions do not affect the set

An administrator passes the same command several times and a value that differs only in case, and
passes actions in a repeated order. Repetitions do not duplicate entries and do not change the
result; a command with different case matches only a literally equal stored value.

### BR-v8c3 — The time interval is validated before reading

`occurredFrom` and `occurredTo` must be valid `DateTime` values. If both bounds are specified,
`occurredFrom` must not be later than `occurredTo`. An invalid date or an inverted interval must
fail the field with a GraphQL contract error before the SQL read, rather than return an empty
connection or drop the erroneous filter.

#### SC-h2d7 — Inverted time interval passed

An administrator specifies `occurredFrom` later than `occurredTo`. The field fails with a contract
error before reading the history and does not return an empty connection as a successful result.

#### SC-p7n4 — Invalid date passed

An administrator passes a value that is not a valid `DateTime` in one of the time bounds. GraphQL
rejects the value before the SQL read and does not run the query without the time constraint.

#### SC-v6t1 — Bounds express the same instant with different offsets

An administrator specifies time bounds with hour offsets different from the stored representation of
`occurredAt` but denoting the same instant. The comparison is done by instant, and the record on the
boundary is included regardless of the textual timezone representation.

### BR-f4x8 — Identity filters accept only compatible global IDs

`aggregateId` and `targetId` must accept global IDs of a supported namespace and a known entity
type. `actorId` must accept only a global ID of the types `User`, `AuditServiceActor`, or
`AuditSystemActor`. A corrupted ID, a different namespace, an unknown entity type, or an
incompatible subject type must fail the field with a GraphQL contract error before the SQL read. An
error in an individual filter must not remove it and turn the query into an unfiltered one.

#### SC-k1v7 — Aggregate filter contains an unsupported ID

An administrator passes a corrupted global ID or an ID with an unknown entity type. The field fails
with a contract error, without returning a connection and without interpreting the ID content as an
internal identity.

#### SC-q6h3 — Subject filter contains a domain entity ID

An administrator passes a valid global ID of a product in `actorId`. The field rejects the
incompatible subject type and does not return all records as the result of a weakened filter.

### BR-m9d2 — The list uses bounded stable Relay pagination

The field must support the forward pair `first`/`after` and the backward pair `last`/`before`.
Without `first` and `last`, a forward page of `50` items must be used; `after` may continue such a
page without an explicit `first`. `before` requires `last`; `first` cannot be combined with
`before`, `last` with `after`, or `after` and `before` with each other. The maximum page size is
`100`. An invalid combination of arguments, a non-positive size, exceeding the maximum, a corrupted
cursor, or a cursor from another project scope or from semantically different filters must fail the
field with a GraphQL contract error, rather than start reading from the first page. The order and
repetition of equivalent `actions` and `commands` values do not create a different cursor scope. The
canonical order must go by `occurredAt` from newest to oldest records and use the event ID as a
stable unique secondary key.

#### SC-t5r6 — First and next pages are read

The result set has more than 50 records. A query without a size returns at most 50 edges, and a
query with `first` and the issued `after` continues the canonical order without repetitions or gaps
in an unchanged set.

#### SC-a4n8 — Backward page is read

A query with `last` and a valid `before` returns the preceding records in the same canonical order.
`pageInfo` describes the page actually returned.

#### SC-v7j1 — Invalid pagination arguments passed

An administrator passes `first` and `last` together, passes the size `101`, or passes a cursor from
another filter scope. The field fails with a contract error and does not return a partial
connection.

#### SC-y1h6 — Pagination direction does not match the cursor

An administrator passes `before` without `last`, combines `first` with `before` or `last` with
`after`, or specifies `after` and `before` together. The field fails with a contract error before
the page is read.

#### SC-r8q2 — Cursor continues a semantically identical filter

The next page is requested with the same actions and commands, but in a different order and with
repetitions. The cursor is accepted and continues the previous result set; changing the contents of
at least one filter rejects this cursor as belonging to another scope.

### BR-g3p6 — The connection keeps edges, page info, and count consistent

`AuditEntryConnection` must return non-null `edges`, `pageInfo`, and `totalCount`. Each edge must
contain an opaque cursor and an `AuditEntry` from the current scope under the shared read contract.
`totalCount` must count the entire result set before the page limit. For an empty set, `edges: []`,
`totalCount: 0`, false continuation flags, and `null` cursor bounds must be returned.

#### SC-x8b4 — Result set is empty

No record of the current project matches the filters. The field returns an empty non-null connection
with a zero count, false `hasNextPage` and `hasPreviousPage`, and `null` in `startCursor` and
`endCursor`.

#### SC-e2y9 — Several entries have the same event time

Records with the same `occurredAt` are ordered by the secondary key, the event ID. Rereading an
unchanged set gives the same edge order and consistent cursors.

### BR-q4s7 — The page and totalCount are read from one consistent snapshot

Within a single resolution of `auditEntries`, the edges, `pageInfo`, and `totalCount` must be
computed from one database snapshot of the result set. A concurrent addition of an audit entry must
not lead to a response in which `totalCount`, the continuation flags, and the page actually returned
describe different states. A new separate query may observe the already added entry.

#### SC-w9k2 — Entry added while the connection is being read

Between the internal steps of building the page, a concurrent delivery adds a matching entry. A
single GraphQL response fully reflects the state either before or after the addition; the next query
sees the current state, and the original response does not mix two snapshots.
