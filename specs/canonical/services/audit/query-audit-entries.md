---
id: "bg26"
type: feature
title: "Admin API query `Query.auditEntries`"
status: verified
service: audit
owners:
  - audit
parent: "[[specs/canonical/services/audit/index]]"
api:
  - Query.auditEntries
implementation:
  - services/audit/src/resolvers/admin/AuditEntryMapper.ts
  - services/audit/src/resolvers/admin/AuditEntryConnectionResolver.ts
  - services/audit/src/repositories/AuditEntryRepository.ts
  - services/audit/src/resolvers/admin/QueryResolver.ts
  - services/audit/src/api/graphql-admin/schema/audit.graphql
includes:
  - spec: "ghqd"
    ref: "[[specs/canonical/services/audit/contract-audit-read-context]]"
tags:
  - admin
  - graphql
  - query
related:
  - "[[specs/canonical/services/audit/contract-security-history]]"
---

## Requirements

### BR-ah71 — Organization history and lightweight selections

Organization history must use `organizationAuditEntries` and `org.audit:read`, with a null project.
The same filter and pagination rules apply separately to this scope. Supported investigation
filters include `aggregateType`, `eventType`, `sourceService` and `correlationId`. Date bounds
filter publication time. A metadata selection can omit counts and operations to skip those reads.

#### SC-ah72 — Reading organization history

A reader with organization audit access requests metadata for the organization. Only organization
entries are included, even with a selected project. A linked platform summary for a project stays
out of this organization result. The query skips operations and counts unless requested.
When the private history expires, the linked organization entry still exposes only its redacted
fields. Another delivery of the original event leaves the result unchanged.

### BR-c5h2 — `auditEntries` builds the set only for the current project

`Query.auditEntries` must apply the organization and project from the verified context as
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

The inclusive historyFrom and exclusive historyBefore must filter the application time used for
sorting. An unstamped entry uses its publication time. Both bounds must be valid DateTime values
and the lower bound must precede the upper one. The independent occurredFrom and occurredTo
filters continue to apply to publication time.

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

All bounds must preserve microseconds. Equivalent UTC offsets must produce the same filter identity.
A history range includes its start and excludes its end. An occurrence range includes both
endpoints.

#### SC-tm19 — Adjacent instants stay distinct through the gateway

Three events at `.123456Z`, `.123457Z` and `.123458Z` of one second match the inclusive outer
bounds. All three results display `.123Z` and carry distinct cursors. A client follows the cursor in
either direction with an equivalent numeric offset and sees the middle record. Inverting two
adjacent bounds or passing an impossible date, a number, a missing zone or an excessive fraction
fails while the history tables are locked.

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
Exactly one explicit size is required. `after` requires `first`. `before` requires `last`; `first` cannot be combined with
`before`, `last` with `after`, or `after` and `before` with each other. The maximum page size is
`100`. An invalid combination of arguments, a non-positive size, exceeding the maximum, a corrupted
cursor, or a cursor from another project scope or from semantically different filters must fail the
field with a GraphQL contract error, rather than start reading from the first page. The order and
repetition of equivalent `actions` and `commands` values do not create a different cursor scope. The
canonical order must go by application time (publication time for an unstamped extension) from newest to oldest records and use the event ID as a
stable unique secondary key.

#### SC-t5r6 — First and next pages are read

The result set has more than 50 records. A query with `first: 50` returns at most 50 edges, and a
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

Records with the same history timestamp are ordered by the secondary key, the event ID. Rereading an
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

### BR-h6t3 — the target history accepts a typed audit identity

`Query.auditEntries(where: { targetId: ... })` must decode `targetId`, checking for a supported global ID namespace
and a known entity type, before reading the storage. A corrupted ID, a different namespace, or an
unknown entity type must fail the field with a GraphQL contract error. The input must not be treated
as the original internal ID, and a decoding error must not weaken the query to the full timeline.

#### SC-p4k7 — Global ID of a supported entity passed

An administrator passes a global ID of a known entity type. The field uses the pair of type and
internal ID as an inseparable identity and reads the timeline only within the current project scope.

#### SC-c9m2 — Corrupted or unknown ID passed

An administrator passes a corrupted string, an ID of another namespace, or an ID with an unknown
entity type. The field fails with a contract error before the SQL read and does not return an
unfiltered history.

### BR-y7n5 — The timeline combines events of the aggregate root and of the operation target

`auditEntries(where: { targetId: ... })` must return records in which the specified identity is the aggregate root or
the target of at least one operation. The match must take into account both the entity type and the
ID. A record must appear in the result set at most once, regardless of the number of matching
operations or of the target also being the aggregate root.

#### SC-r3d8 — Aggregate root timeline is read

An aggregate has several history events, and other aggregates contain events with similar
attributes. The timeline returns all records of the selected aggregate and does not return unrelated
events.

#### SC-w8f1 — Owned target changed by several operations

One target is mentioned by several operations of one event and in events of different aggregates.
The timeline returns each relevant record exactly once, including the events of all aggregates that
changed this target.

### BR-b4q9 — The timeline and its count are isolated by project

The organization and project from the verified context must be applied before the target filter,
sorting, pagination, and counting. A matching identity of another project must not get into the
edges or `totalCount`. A missing identity and an identity whose history exists only in another scope
must produce the same empty connection, without disclosing that another tenant's data exists.

#### SC-z6v2 — The same identity occurs in two projects

Two projects have stored records with the same target type and ID. The timeline of the selected
project returns only its records, and `totalCount` does not count the history of the other project.

#### SC-j5h7 — Target is missing in the current project

The target history is missing or exists only in another scope. The field returns an empty non-null
connection with `edges: []` and `totalCount: 0`, without disclosing the difference between the
cases.

### BR-s2x6 — The timeline uses bounded stable Relay pagination

The field must support the forward pair `first`/`after` and the backward pair `last`/`before`.
Exactly one explicit size is required. `after` requires `first`. `before` requires `last`; `first` cannot be combined with
`before`, `last` with `after`, or `after` and `before` with each other. The maximum page size is
`100`. The canonical order must go by application time (publication time for an unstamped extension) from newest to oldest records and use the event
ID as a stable unique secondary key. The cursor must be bound to the current project and the target
identity. Invalid arguments, a corrupted cursor, or a cursor from another scope must fail the field
with a GraphQL contract error without a partial result.

#### SC-m3c8 — Timeline is paged forward

The target has more than 50 records. A query with `first: 50` returns the first page, and a query with
`first` and the issued `after` continues the canonical order without repetitions or gaps in an
unchanged set.

#### SC-f9r4 — Timeline is read backward

A query with `last` and a valid `before` returns the preceding records in the same canonical order;
`pageInfo` and the cursor bounds describe the actual page.

#### SC-n4a7 — Cursor applied to another target identity

An administrator uses the timeline cursor of one target for another target or passes a size greater
than 100. The field fails with a contract error and does not return a page from the new scope.

#### SC-g6w9 — Timeline pagination direction does not match the cursor

An administrator passes `before` without `last`, combines `first` with `before` or `last` with
`after`, or specifies `after` and `before` together. The field fails with a contract error before
the timeline is read.

### BR-e6p4 — The timeline page and totalCount use one consistent snapshot

Within a single resolution of the target history, the edges, `pageInfo`, and `totalCount` must be computed
from one database snapshot for the current tenant and target identity. A concurrent addition of an
entry related to the target must not mix the state before and after the addition in one GraphQL
response. A new separate query may observe the already added entry.

#### SC-a3r8 — Timeline changes during the read

Between the internal steps of building the timeline, a concurrent delivery adds an entry for the
selected target. A single response consistently reflects the state either before or after the
addition, and the next query returns the current timeline without breaking its order.

### BR-p7y5 — An entry preserves the identity and context of the original event

The returned `AuditEntry` must contain a global ID of type `AuditEntry`, the original `eventId`, a
positive `sequence`, `eventType`, `occurredAt`, `recordedAt`, `action`, `command`, the full original
`commandId`, `groupId`, `scope`, the aggregate, the subject of the change, the operations, and the source. The aggregate
and operation targets must contain the original entity type and a global ID of that type. The
subject of the change must have type `USER`, `SERVICE`, or `SYSTEM`; its non-null ID must be a
global ID of the corresponding type, and a missing original ID must be represented as `null`. For
type `USER`, the `user` field must contain an IAM federated reference, and `null` for the other
types. The source must preserve the service, the nullable workflow ID, and the correlation ID.

#### SC-w3n4 — Reading a full record

An existing record contains a user as the subject, a workflow, and several operations. The response
returns the applied group identity, all metadata of the original event, typed global IDs of the
aggregate, the subject, and the operation targets, a federated reference to the user, and a source
with the workflow and the correlation ID.

#### SC-e8t1 — System actor without an ID and an event outside a workflow

The record was created for a system subject without an original ID and for an event without a parent
workflow. The response returns `actor.type: SYSTEM`, `actor.id: null`, `actor.user: null`, and
`source.workflowId: null`, keeping the other non-null fields of the contract.

### BR-x2q9 — Operations are returned in full and in canonical order

`AuditEntry.operations` must be a non-null list ordered by ascending `position`. Each operation must
preserve the type, the action, the nullable target, and the order of changes; each change must
preserve the path, the kind, and the nullable before and after values. An audit value in state
`VISIBLE` must return the stored `value`, and the states `MASKED` and `OMITTED` must not disclose
`value`.

#### SC-g4v6 — Operations were stored not in the order received

The record contains operations with several unique positions. The field returns each operation
exactly once in ascending `position` order, without changing the order of changes within an
operation.

#### SC-l9b3 — Change contains hidden values

A change contains a visible value and values in the `MASKED` and `OMITTED` states. The response
returns data only for `VISIBLE`; hidden values appear neither in the corresponding `AuditValue` nor
in other fields of the record.

### BR-u6g2 — Repeated entry reads are scoped to the current GraphQL request

Looking up a record and loading its operations must use per-request batch loading with keys bound to
the project scope. Repeated accesses within one GraphQL request may be merged, but a positive or
negative result must not carry over between requests, organizations, or projects.

#### SC-k8a5 — One entry requested by several fields

One GraphQL request resolves the same record through repeated fields or edges. The accesses are
merged without changing the result, and the operations are returned in the same canonical order.

#### SC-d3y7 — The next request runs in another project

After a record is read in one project, another GraphQL request uses the same event ID in another
project. It does not get the record or a cached negative result from the previous scope.
