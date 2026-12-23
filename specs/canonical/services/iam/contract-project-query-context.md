---
id: "q7va"
type: feature
title: "Verified Admin context for project reads"
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
related:
  - "[[specs/canonical/services/iam/workflow-organization-create]]"
  - "[[specs/canonical/services/iam/query-authorization-check]]"
api:
  - Query.projects
  - Query.currentProject
implementation:
  - services/iam/src/api/graphql-admin/schema/base.graphql
  - services/iam/src/resolvers/admin/adminReadContext.ts
  - services/iam/src/resolvers/admin/ProjectQueryResolver.ts
  - services/iam/src/api/graphql-admin/resolvers/index.ts
includes:
  - spec: "6ce4"
    ref: "[[specs/canonical/shared/admin-query-resolver]]"
tags:
  - admin
  - graphql
  - query
  - context
---

## Requirements

### BR-j8s4 — Both project fields require a verified Admin context

`Query.projects` and `Query.currentProject` must each verify the session and signed Admin context. A
missing, corrupted or expired context must produce `UNAUTHENTICATED` before decoding IDs,
interpreting pagination arguments or reading tenant data. The error must use the requested field's
actual response key without disclosing whether a project exists.

The platform user and session must match the subject, user ID and session ID in the signed context
for both fields.

#### SC-q2u7 — Unauthenticated project request

A client without a verified session requests `projects` or `currentProject` under a root alias. The
response reports `UNAUTHENTICATED` at the alias even when the ID or cursor is invalid.

#### SC-k2f8 — Authenticated session without a signed Admin context

A valid platform session alone is insufficient. Neither project field reads the tenant.

#### SC-m6c3 — Invalid signed context

A corrupted or expired context prevents either field from decoding arguments or reading projects. A
context whose subject has the form that IAM signs is accepted.

### BR-a3x9 — The integrity of context identities is checked before reading

The identities of the subject, the organization and the selected project inside the signed claims
must be structurally consistent without accessing tenant storage: `sub` must be `user:` followed by
`user.id`, and when a project is selected, `project.organizationId` must match `organizationId`. A
violation of these internal links must end the request with `UNAUTHENTICATED` before the profile is
read or the project's existence is checked. Valid claims whose stable ID points to a missing,
soft-deleted or canonically inaccessible project are not a corrupted context: such a project is
handled as inaccessible according to the contract of the field that uses it. A mismatch between
mutable profile fields of the signed snapshot and a newer canonical state is not an integrity
violation either: current fields must be read by the verified stable identity.

#### SC-u9c5 — Valid context with a canonically inaccessible project

The signed claims are internally consistent, but the stable ID of the selected project points to a
canonical record that is missing, soft-deleted or belongs to another tenant. Authentication does not
end with `UNAUTHENTICATED`; the using field returns the inaccessible result it defines without
revealing the reason.

#### SC-r7m5 — Inconsistent context identities

The signed context contains incompatible identities of the subject, the organization and the
selected project. The request ends with `UNAUTHENTICATED` before any read is executed and returns no
data for any of the specified projects.

#### SC-w6n3 — Stale mutable field in a valid context

After a valid Admin context was issued, a mutable profile field of the selected project changed, but
the stable identities in the claims remained consistent. A new request accepts the context, reads
the current canonical state by ID and does not fail authentication because of the stale profile
snapshot.

Project and user queries execute independently. Selecting a project supplies no alternate identity
for a user authorization check.
