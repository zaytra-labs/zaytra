---
id: "d23o"
type: feature
title: "Admin API query `Query.applicationQuery`"
status: draft
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
api:
  - Query.applicationQuery
implementation:
  - services/iam/src/api/graphql-admin/schema/base.graphql
includes:
  - spec: "6ce4"
    ref: "[[specs/canonical/shared/admin-query-resolver]]"
tags:
  - admin
  - graphql
  - query
---

## Requirements

### BR-kpgt — The application query namespace requires platform Admin authentication

`Query.applicationQuery` and all of its nested fields must execute only for a subject with a live
platform session and a confirmed Admin context of the current request. The user identity in the
context must match the session subject, and the selected organization must be confirmed before
arguments are decoded and applications are read. A missing, revoked or expired session, or a missing
or internally inconsistent Admin context, must fail the field with a GraphQL error with
`extensions.code: UNAUTHENTICATED` and must not disclose the existence of applications or
organizations.

#### SC-77qg — Opening the namespace with a platform session

A platform administrator passes a valid session and a consistent Admin context of the selected
organization. `applicationQuery` returns a non-null `ApplicationQuery` namespace, and its nested
fields apply their own argument and permission checks within the same request scope.

#### SC-q9fx — Anonymous namespace request

A client without a valid platform session requests `applicationQuery` with a nested field. The
response contains `UNAUTHENTICATED`, no `ApplicationQuery` object is returned, the nested field
arguments are not decoded and the IAM storage is not read.

#### SC-12bf — An application realm user token is not Admin authentication

A client passes a cookie or bearer token issued for a user of a separate application realm and
requests `applicationQuery`. Such a credential is not recognized as a platform session: the request
fails with `UNAUTHENTICATED` and receives no Admin API data even if the application ID matches.

### BR-cgm5 — The namespace preserves the confirmed scope and performs no domain read

`Query.applicationQuery` must create the namespace through the common resolver registry with the
same request-scoped context, subject, organization and request ID. The root field itself must not
read applications, evaluate the permission of an individual resource, take the tenant from nested
field arguments, change state or produce an external side effect. The `organizationId` of a nested
field is only a selector within the confirmed scope and must not replace the organization of the
Admin context.

#### SC-zcdz — Creating the namespace without a premature read

An authenticated administrator requests `applicationQuery` and several nested fields. The namespace
is created once in the context of the current GraphQL request; each nested field validates its own
selector and permission independently, and creating the namespace performs no SQL, workflow, audit
record or other domain write.

#### SC-xp35 — A selector of another organization does not switch the tenant

The Admin context confirms one organization, and a nested field receives the global ID of another.
`applicationQuery` keeps the original confirmed scope; the selector does not issue a new context and
does not allow reading an application of another organization.
