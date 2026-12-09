---
id: "59p6"
type: feature
title: "Admin API query `AuditQuery.auditEntry`"
status: draft
service: audit
owners:
  - audit
parent: "[[specs/canonical/services/audit/index]]"
api:
  - AuditQuery.auditEntry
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

### BR-d8f3 — `auditEntry` accepts only a global ID of type `AuditEntry`

`AuditQuery.auditEntry(id)` must decode `id`, checking the namespace and the `AuditEntry` type,
before reading the storage. A corrupted ID, an ID of another type, or unsupported content must fail
the field with a GraphQL contract error. The input string must not be treated as the original event
ID, and a decoding error must not weaken the read to an unfiltered query.

#### SC-z2k6 — Valid audit entry ID

An administrator passes a global ID of type `AuditEntry`. The field decodes it into the event ID,
searches within the scope of the selected organization and project, and returns the accessible
record.

#### SC-h5p1 — ID of an incompatible type

An administrator passes a corrupted string or a global ID of another namespace or entity type. The
field fails with a contract error before reading the record and does not use the ID content as an
internal key.

### BR-v4m7 — `auditEntry` resolves a record only within the current project

The lookup must be constrained simultaneously by the event ID and by the organization and project
from the verified context. A missing record and a record of another organization or project must be
returned as `null`; these cases must not disclose fields, operation contents, or the fact that
another tenant's record exists.

#### SC-a9c2 — Record of the current project exists

The global ID points to a record of the selected project, and the administrator has the read
permission. The field returns an `AuditEntry`, and all nested fields are resolved from the same
record of the current scope.

#### SC-j6r8 — Record is missing or belongs to another project

An administrator passes, in turn, the ID of a missing record and the ID of a record of another
project. Both calls return `null`, without a partial object and without disclosing a distinguishable
reason for the absence.

### BR-p7y5 — An entry preserves the identity and context of the original event

The returned `AuditEntry` must contain a global ID of type `AuditEntry`, the original `eventId`, a
positive `sequence`, `eventType`, `occurredAt`, `recordedAt`, `action`, `command`, the full original
`payload`, the aggregate, the subject of the change, the operations, and the source. The aggregate
and operation targets must contain the original entity type and a global ID of that type. The
subject of the change must have type `USER`, `SERVICE`, or `SYSTEM`; its non-null ID must be a
global ID of the corresponding type, and a missing original ID must be represented as `null`. For
type `USER`, the `user` field must contain an IAM federated reference, and `null` for the other
types. The source must preserve the service, the nullable workflow ID, and the correlation ID.

#### SC-w3n4 — Reading a full record

An existing record contains a user as the subject, a workflow, and several operations. The response
returns the full original payload, all metadata of the original event, typed global IDs of the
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
