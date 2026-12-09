---
id: "ghqd"
type: feature
title: "Admin API query `Query.auditQuery`"
status: draft
service: audit
owners:
  - audit
parent: "[[specs/canonical/services/audit/index]]"
api:
  - Query.auditQuery
implementation:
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

### BR-a7k2 — The audit namespace requires a verified Admin context

`Query.auditQuery` and all its nested fields must run only for an authenticated subject with a
verified Admin context of the current request. The context must contain consistent identities of the
subject, the organization, and the selected project. A missing session or selected project, as well
as a missing, corrupted, expired, or internally inconsistent Admin context, must fail the request
with a GraphQL error with `extensions.code: UNAUTHENTICATED` before decoding arguments and reading
the audit history.

#### SC-f4m8 — Request without a verified Admin context

A client without a valid session or without a valid verified Admin context requests `auditQuery`
with a nested field. The response contains an `UNAUTHENTICATED` error, no audit data is returned,
and the history storage is not read.

#### SC-q9u3 — Inconsistent context identities

A signed Admin context contains a project whose organization does not match the context
organization, or a subject that does not match the session subject. The request fails with
`UNAUTHENTICATED` before checking whether audit entries exist and does not disclose data from any of
the specified scopes.

### BR-n6r4 — The audit scope is determined only by the selected project from the context

`AuditQuery` must use only the identifiers of the organization and the selected project from the
verified Admin context. Arguments of nested fields, Global IDs, filters, and cursors must not
select, replace, or extend the tenant. A selected project that is missing, deleted, or belongs to
another organization must not be replaced by a default project or by a global lookup.

#### SC-c8p1 — No project selected in the context

The authenticated Admin context contains no selected project. The request fails with
`UNAUTHENTICATED`, does not pick the organization's first project, and does not read the audit
history.

#### SC-y5h7 — A project of another organization is selected

The context references a project of another organization or a deleted project. `AuditQuery` does not
read its entries and does not return any indicator that would distinguish another tenant's history
from a missing one.

### BR-t3w9 — Reading audit requires a permission on the selected project

Each `AuditQuery` operation and the resolution of each returned `AuditEntry` must check the
effective `read` action on the `project.audit` resource in the `project:<projectId>` domain and the
organization from the verified context. A permission on one project must not open the history of
another project of the same organization. A denial must follow the GraphQL contract established by
the policy and must not disclose the existence, count, or contents of entries.

#### SC-b2d6 — No permission to read audit

An authenticated subject has selected an existing project but does not have `project.audit:read` in
its domain. Nested `AuditQuery` fields do not return audit data and do not read the history storage
after the policy denial.

#### SC-m7x4 — Permission limited to one project

The subject has `project.audit:read` only in the domain of one project. The history of this project
is available, but an ID, filter, or cursor does not allow reading an entry or the entry count of
another project.

### BR-k5c8 — The root namespace is a non-null read-only namespace

For a valid and authorized request, `Query.auditQuery` must return a non-null `AuditQuery` object.
Creating the namespace by itself must not read audit entries; reading is done only by the requested
nested fields. The root and nested fields must not change domain state, publish events, or create an
audit projection.

#### SC-r1n9 — Only the audit namespace is requested

A valid caller requests only the available meta fields of `auditQuery`. A non-null namespace is
returned without reading entries and without changing state.

#### SC-u6g2 — The same read request is repeated

A caller runs the same valid audit history request twice. Both responses reflect the current stored
state, and the request itself does not create a new entry or change existing records.
