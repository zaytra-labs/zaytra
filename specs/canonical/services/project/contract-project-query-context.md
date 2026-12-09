---
id: "q7va"
type: feature
title: "Verified Admin context contract for `ProjectQuery`"
status: draft
service: project
owners:
  - project
parent: "[[specs/canonical/services/project/index]]"
api:
  - Query.projectQuery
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

### BR-j8s4 — The query namespace requires a verified Admin context

`ProjectQuery` and all of its fields must execute only after the session and the signed Admin
context have been verified. Missing authentication, or a corrupted or expired context, must end with
`UNAUTHENTICATED` before arguments are decoded, tenant data is read and nested fields are executed.
The rejection must not reveal the existence, accessibility or properties of projects.

#### SC-q2u7 — Unauthenticated opening of the namespace

A client without a verified session requests `projectQuery` with nested fields. The GraphQL request
ends with `UNAUTHENTICATED`, returns no namespace object and does not execute the nested fields.

#### SC-k2f8 — Authenticated session without a signed Admin context

The client has a valid user session but does not pass a signed Admin context. The request ends with
`UNAUTHENTICATED` before `ProjectQuery` is created, arguments are decoded and tenant data is read; a
user session alone is not considered sufficient context for the Admin API.

#### SC-m6c3 — Invalid signed context

The client passes a corrupted or expired Admin context. The request ends with `UNAUTHENTICATED`
before `ProjectQuery` is created, arguments are decoded and tenant data is read.

### BR-a3x9 — The integrity of context identities is checked before reading

The identities of the subject, the organization and the selected project inside the signed claims
must be structurally consistent without accessing tenant storage: `sub` must denote the same user as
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
