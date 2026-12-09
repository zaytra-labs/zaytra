---
id: "ps2o"
type: feature
title: "Admin API query `AuditQuery.timeline`"
status: draft
service: audit
owners:
  - audit
parent: "[[specs/canonical/services/audit/index]]"
api:
  - AuditQuery.timeline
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

### BR-h6t3 — `timeline` accepts a typed audit identity

`AuditQuery.timeline(targetId)` must decode `targetId`, checking for a supported global ID namespace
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

`timeline(targetId)` must return records in which the specified identity is the aggregate root or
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
Without `first` and `last`, a forward page of `50` items must be used; `after` may continue such a
page without an explicit `first`. `before` requires `last`; `first` cannot be combined with
`before`, `last` with `after`, or `after` and `before` with each other. The maximum page size is
`100`. The canonical order must go by `occurredAt` from newest to oldest records and use the event
ID as a stable unique secondary key. The cursor must be bound to the current project and the target
identity. Invalid arguments, a corrupted cursor, or a cursor from another scope must fail the field
with a GraphQL contract error without a partial result.

#### SC-m3c8 — Timeline is paged forward

The target has more than 50 records. A query without a size returns the first page, and a query with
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

Within a single resolution of `timeline`, the edges, `pageInfo`, and `totalCount` must be computed
from one database snapshot for the current tenant and target identity. A concurrent addition of an
entry related to the target must not mix the state before and after the addition in one GraphQL
response. A new separate query may observe the already added entry.

#### SC-a3r8 — Timeline changes during the read

Between the internal steps of building the timeline, a concurrent delivery adds an entry for the
selected target. A single response consistently reflects the state either before or after the
addition, and the next query returns the current timeline without breaking its order.
