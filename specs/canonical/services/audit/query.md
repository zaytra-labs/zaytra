---
id: "v2r8"
type: library
title: "Admin API query library for the audit service"
service: audit
owners:
  - audit
includes:
  - spec: "bg26"
    ref: "[[specs/canonical/services/audit/query-audit-entries]]"
  - spec: "ghqd"
    ref: "[[specs/canonical/services/audit/contract-audit-read-context]]"
tags:
  - admin
  - graphql
  - query
  - library
---

## Requirements

### BR-ah73 — Organization history uses its own scope

Organization history must require `org.audit:read` and restrict entries to the current organization
with a null project. This includes redacted organization copies of eligible instance facts.

#### SC-ah74 — Reading with a selected project

Selecting a project leaves the organization connection scoped to organization entries. A project
permission alone grants no access to this connection. Admin must hide the organization history
section until the organization read check succeeds.

### BR-e2h7 — Reading requires a project-scoped permission

Each project history read and the resolution of a project `AuditEntry` require the `read` action on
the `project.audit` resource in the current project's domain. An unauthorized caller does not
receive audit data.

#### SC-r5a9 — Caller without permission

A request for an entry, a list, or a timeline from an administrator without `project.audit:read` for
the current project is rejected. Audit data is not disclosed.

### BR-y8n4 — An entry is isolated by organization and project

The server must return audit nodes only inside the current organization and project. A match in
another tenant must never affect edges, counts or activity. Only the redacted projection may
participate in a tenant query. Platform links confer no permissions.

#### SC-y3f6 — Reading an entry of another project

Two projects refer to the same target. Requesting the target history in one project returns only the
entries of that project. The other project contributes no fields, counts or cursors.

### BR-g5t9 — An entry preserves the identity and context of the change

An audit entry returns the event ID and sequence, the event type, the event and recording time, the
action, the command, the applied group identity, the aggregate, the subject of the change, the
ordered operations, and the source context. The identities of the entry, the aggregate, the subject,
and the operation target are represented in GraphQL by typed global IDs. For a subject of type
`USER`, the entry must return a federated reference to the user, through which Admin gets the user's
current first name, last name, and avatar; for other types this reference is `null`.

#### SC-k7n2 — Reading a full record

When an existing audit entry is read through an edge, the identity, the applied group identity, and
the metadata of the original event are returned. Operations are ordered by ascending `position`, and
the aggregate, the subject, and the targets are represented by global IDs of the corresponding
types. For a user actor, a reference to the corresponding IAM user is available.

#### SC-f1a6 — User actor profile is resolved through federation

The record contains a subject of type `USER`. An Admin request gets the user's current first name,
last name, and avatar through the IAM federated reference; a missing avatar does not hide the name
and does not remove the record from the history.

### BR-c3w6 — The list has stable cursor pagination

`auditEntries` returns a Relay connection sorted by application time (publication time for unstamped
extensions) from newest to oldest records with a stable secondary key, the event ID. A positive page
size up to `100` is required. The connection returns `pageInfo` and `totalCount` for the same tenant
and filters.

#### SC-d4t8 — Paging through the history

When several pages are read sequentially by cursor, each matching audit entry is returned exactly
once. Records are ordered from newest to oldest, with a stable order for the same history timestamp,
and `totalCount` takes into account the same filters as the edges.

### BR-u7a2 — The list is filtered by audit identity and time

`auditEntries(where)` supports combinable filters by the global IDs of the aggregate, the target,
and the subject, by actions, by commands, and by the inclusive bounds `occurredFrom` and
`occurredTo`. The result is limited to the current organization and project.

The Admin calendar must use historyFrom (inclusive) and historyBefore (exclusive) on the same
timestamp as the displayed history, ending at the next local midnight. Only submitted search terms
may affect another filter.

#### SC-h9p5 — Combined filter

If the caller specifies several filters in `auditEntries(where)`, only records of the current
project that match all filters are returned. Records on the `occurredFrom` and `occurredTo` bounds
are included, and records of another tenant are not returned.

### BR-r4f8 — The timeline includes changes of the aggregate and of owned targets

`auditEntries(where: { targetId: ... })` returns tenant-scoped records in which the target is the
aggregate root or the target of at least one operation. A repeated target within one event does not
duplicate the record in the timeline.

#### SC-v6x3 — Timeline of an owned entity

If a target owned by an aggregate was changed by operations of several events of the current
project, `auditEntries(where: { targetId: ... })` returns all records that index this target. Each
record appears at most once, and events unrelated to the target are not returned.

### BR-m9k5 — A Global ID has the expected type

The aggregate, target and subject filters accept global IDs of a supported namespace and the
expected type. An ID of another namespace, of an unknown entity type, or of an unsuitable subject
type is rejected without weakening the filter.

#### SC-g2b7 — Global ID type substitution

If the caller passes an ID of another namespace or of an incompatible entity type, decoding the ID
for the filter fails with a validation error. An unfiltered audit result is not returned.

### BR-pa65 — A platform link grants no access

Tenant queries and target history must apply their normal membership and project checks to the
redacted copy alone. They must never follow the link to platform storage.

#### SC-pa65 — Linked fact lookup

A member reads the visible summary once. Looking up the platform action or changing to a different
project returns no additional information.
