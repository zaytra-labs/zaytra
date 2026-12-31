---
id: "ghqd"
type: feature
title: "Verified tenant context for audit reads"
status: verified
service: audit
owners:
  - audit
parent: "[[specs/canonical/services/audit/index]]"
api:
  - Query.organizationAuditEntries
  - Query.auditEntries
  - Query.auditActivityLog
implementation:
  - services/audit/src/api/graphql-admin/resolvers/index.ts
  - services/audit/src/resolvers/admin/QueryResolver.ts
  - services/audit/src/api/graphql-admin/schema/audit.graphql
includes:
  - spec: "6ce4"
    ref: "[[specs/canonical/shared/admin-query-resolver]]"
  - spec: "t9b6"
    ref: "[[specs/canonical/shared/tenant-isolation]]"
tags:
  - admin
  - graphql
  - query
---

## Requirements

### BR-a7k2 — Audit reads require a verified Admin context

Audit reads must run only for an authenticated subject with a
verified Admin context of the current request. The context must contain consistent identities of the
subject, the organization, and any selected project. A missing session, as well
as a missing, corrupted, expired, or internally inconsistent Admin context, must fail the request
with a GraphQL error with `extensions.code: UNAUTHENTICATED` before decoding arguments and reading
the audit history.

#### SC-f4m8 — Request without a verified Admin context

A client without a valid session or without a valid verified Admin context requests `auditEntries(first: 10)`. The response contains an `UNAUTHENTICATED` error, no audit data is returned,
and the history storage is not read.

#### SC-q9u3 — Inconsistent context identities

A signed Admin context contains a project whose organization does not match the context
organization, or a subject that does not match the session subject. The request fails with
`UNAUTHENTICATED` before checking whether audit entries exist and does not disclose data from any of
the specified scopes.

### BR-n6r4 — Verified context determines the scope of each query

Each project audit field must use only the identifiers of the organization and the selected project from the
verified Admin context. Arguments of nested fields, Global IDs, filters, and cursors must not
select, replace, or extend the tenant. A selected project that is missing, deleted, or belongs to
another organization must not be replaced by a default project or by a global lookup.

The opaque entry ID must identify the scope for federation. An organization entry always
requires org.audit:read and a null project, even with a project selected. A project entry
requires a selected project and its own read permission.

#### SC-c8p1 — No project selected in the context

An organization-only context can read `organizationAuditEntries` with `org.audit:read`.
Only rows with a null project qualify. A project query in this context must fail before reading
history. Neither matching targets nor a cursor can widen the scope.

#### SC-y5h7 — A project of another organization is selected

The context references a project of another organization or a deleted project. The field does not
read its entries and does not return any indicator that would distinguish another tenant's history
from a missing one.

### BR-t3w9 — Reading audit requires a permission on the selected project

Each project audit read and the resolution of each returned `AuditEntry` must check the
effective `read` action on the `project.audit` resource in the `project:<projectId>` domain and the
organization from the verified context. A permission on one project must not open the history of
another project of the same organization. A denial must follow the GraphQL contract established by
the policy and must not disclose the existence, count, or contents of entries.

#### SC-b2d6 — No permission to read audit

An authenticated subject has selected an existing project but does not have `project.audit:read` in
its domain. Audit fields do not return audit data and do not read the history storage
after the policy denial.

#### SC-m7x4 — Permission limited to one project

The subject has `project.audit:read` only in the domain of one project. The history of this project
is available, but an ID, filter, or cursor does not allow reading an entry or the entry count of
another project.

### BR-k5c8 — Audit queries are read-only

The server must read only the requested fields. Queries must not change domain state, publish
events or create audit projections.

#### SC-r1n9 — No selected audit fields

A valid caller skips the audit fields through directives. The request reads no history and
changes no state.

#### SC-u6g2 — The same read request is repeated

A caller runs the same valid audit history request twice. Both responses reflect the current stored
state, and the request itself does not create a new entry or change existing records.
