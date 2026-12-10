---
id: "qge5"
type: feature
title: "Admin API query `Query.mediaQuery`"
status: draft
service: media
owners:
  - media
parent: "[[specs/canonical/services/media/index]]"
api:
  - Query.mediaQuery
implementation:
  - services/media/src/api/graphql-admin/schema/base.graphql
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

### BR-h4n8 — The media namespace requires a verified Admin context

`Query.mediaQuery` and all its nested fields must be executed only for an authenticated subject with
a verified Admin context of the current request. The context must contain consistent identities of
the subject, the organization, and the selected project. A missing session or selected project, as
well as a missing, corrupted, expired, or internally inconsistent Admin context, must fail the field
with a GraphQL error with `extensions.code: UNAUTHENTICATED` before creating the `MediaQuery`
namespace, decoding arguments, and reading media data.

#### SC-v6q2 — Request without a verified Admin context

A client without a valid session or without a valid verified Admin context requests `mediaQuery`
with nested fields. The response contains an `UNAUTHENTICATED` error, no `MediaQuery` object is
returned, and neither the media storage is read nor CDN delivery computed.

#### SC-r8m5 — Inconsistent context identities

A signed Admin context contains a project whose organization does not match the context
organization, or a subject that does not match the session subject. The request fails with
`UNAUTHENTICATED` before checking that the project exists and does not expose media data of any of
the specified scopes.

### BR-k7p3 — The read scope is determined by the selected project from the context

`MediaQuery` must use only the stable identities of the organization and the selected project from
the verified Admin context. Arguments of nested fields, client headers, global IDs, filters,
cursors, and cached results must not select or widen the tenant. A selected project that is missing,
deleted, or belongs to another organization must not be replaced with a default project or a global
lookup; the request must not reveal the existence of media resources of another scope.

#### SC-x2c9 — No project selected in the context

The authenticated Admin context contains no selected project. `mediaQuery` returns an
`UNAUTHENTICATED` error, does not pick the organization's first project, does not accept a tenant
from a nested field argument, and does not read media data.

#### SC-b5w7 — The selected project does not belong to the context organization

The context refers to a project of another organization or to a deleted project. The namespace does
not read its asset group, files, or CDN settings and does not return an indication that would allow
distinguishing a foreign resource from a missing one.

### BR-v3x8 — Access errors distinguish authentication and authorization without leaking the tenant

A missing or invalid session, an unverified context, and the absence of a selected project must
return `UNAUTHENTICATED`. A verified subject without `project.data:read` must get the `FORBIDDEN`
policy result. A correctly signed context with a deleted or foreign project must return a safe
`NOT_FOUND` that does not allow distinguishing these cases. None of the errors may contain an
internal project ID, organization ID, or information about the presence of media.

#### SC-j7b2 — Three classes of denial

An unauthenticated client, an authenticated subject without permission, and a subject with the
context of a foreign project call `mediaQuery` in turn. The responses have `UNAUTHENTICATED`,
`FORBIDDEN`, and a safe `NOT_FOUND` respectively; in all cases the media storage is not read.

### BR-f9d4 — Reading media requires a permission of the selected project

Access to `MediaQuery` and every returned media object must be checked against the effective
permission `project.data:read` in the domain `project:<projectId>` and the organization from the
verified context. A permission in one project must not open media of another project of the same
organization. An access denial must end with the GraphQL result defined by the policy before reading
data and must not reveal the presence of files, asset groups, CDN configurations, rules, or their
number.

#### SC-t3j6 — No permission to read media

An authenticated subject selected an existing project but has no effective `project.data:read` in
its domain. No nested field of `MediaQuery` reads the media storage or returns project data or
distinguishable information about its presence.

#### SC-a7u1 — Permission limited to one project

The subject has `project.data:read` only in the domain of one project. Querying its `MediaQuery` is
allowed, but matching IDs, filters, or cursors do not allow reading media of another project.
