---
id: "6spm"
type: feature
title: "Admin API query `ApplicationQuery.application`"
status: draft
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
api:
  - ApplicationQuery.application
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

### BR-plth — Organization and application IDs are validated before the domain read

`ApplicationQuery.application` must accept `organizationId` as a global ID of type `Organization`
and `id` as a global ID of type `Application`, decode them with mandatory namespace and type
validation, and must not use the raw payloads as internal IDs. After the common platform Admin
authentication check, `organizationId` must be validated first, then `id`. A corrupted ID or an ID
of another type must return a GraphQL error with `extensions.code: INVALID_ID` and the actual
response path of the field, taking aliases into account, before the application is read.

#### SC-f7mr — Reading by two valid global IDs

The confirmed organization of the Admin context matches the decoded `organizationId`, and `id`
denotes an application that belongs to it. The field uses the pair of internal identities as a
single read key and does not weaken the ownership predicate to `id` alone.

#### SC-uao1 — Invalid organization ID

An administrator passes a corrupted `organizationId` or a global ID of an entity of another type.
The query returns `INVALID_ID` before decoding `id`, checking the application's existence and
reading storage.

#### SC-e21l — Invalid application ID

An administrator passes a valid organization ID and an ID of type `ApplicationUser` instead of
`Application`. The query returns `INVALID_ID`, does not interpret the payload as an application UUID
and does not perform a weakened read by it.

#### SC-cbcf — The ID error takes aliases into account

A client requests `realm: application(...)` inside `apps: applicationQuery` and passes a corrupted
ID. `errors[].path` contains `['apps', 'realm']`, not the schema field names; the error code remains
`INVALID_ID`.

### BR-q8xi — A single application is available only in the confirmed organization

After decoding the IDs, the field must verify that the organization matches the selected
organization of the confirmed Admin context and that the subject has effective
`org.applications:read` in the `org` domain. `organizationId` is a selector, not a trusted
authorization context. An existing application of another organization, an application without the
permission, a missing application and an application of a deleted organization must produce the same
`null` result without disclosing the name, internal ID, status or reason for unavailability. The
organization and permission check must precede reading an application from another scope.

#### SC-z6ob — Allowed application read

The subject is the organization owner, a site-admin with effective access, or has
`org.applications:read`; the ID pair corresponds to this organization. The field returns the
accessible application.

#### SC-taqm — No permission on applications

A platform member of the selected organization does not have `org.applications:read` and passes the
ID of an existing application. The field returns `null`, the nested `Application` fields are not
executed, and the response does not allow distinguishing a denial from a missing application.

#### SC-6jlh — The application ID belongs to another organization

An administrator passes the `organizationId` of their own organization and the `id` of an existing
application of another organization. The field returns `null`, does not disclose the internal ID or
profile of the foreign application and does not try to find it without the organization predicate.

#### SC-jdc8 — The selector does not match the Admin context

The subject has permissions in several organizations, but the current Admin context confirms one of
them, and the argument points to another. The field returns `null`; the client selector does not
switch the tenant within the current request.

### BR-29dq — An accessible application reflects the canonical lifecycle state

The field must return an `Application` object from the current canonical state: `id` as a global ID
of type `Application`, `organizationId` as a global ID of type `Organization`, the stored `name`,
`displayName`, the nullable `description`, `revision`, `createdAt`, `updatedAt` and consistent
`status` and `archivedAt`. A non-archived application must have `status: ACTIVE` and
`archivedAt: null`; an archived one must have `status: ARCHIVED` and a non-null `archivedAt`.
Archiving must not by itself hide the application from a single read by an authorized administrator.

#### SC-61r2 — Reading an active application

An authorized administrator reads a non-archived application. The response contains the global IDs,
the stored profile, the current revision, `status: ACTIVE` and `archivedAt: null`.

#### SC-tse7 — Reading an archived application

After archiving, an authorized administrator repeats the query. The same application remains
accessible and returns `status: ARCHIVED`, a non-null `archivedAt` and the current revision.

#### SC-bs3v — Nested sensitive fields keep their own authorization

The subject has `org.applications:read` but no permission on the authentication configuration,
provider, OAuth client or application user. The base object is accessible, but a request for a
sensitive nested field applies its own policy and does not inherit a broader permission merely from
being able to read `Application`.

#### SC-0zlw — The same model on the single and list paths

One application is read directly and as a node of `ApplicationQuery.applications` in the same
canonical state. Both paths return the same global IDs, profile, lifecycle, revision and timestamps.

### BR-7hdn — Absence does not mask a system error

Only an inaccessible or missing application must result in a successful `null`. A storage error, a
loader error, a decoder error after successful transport validation, or any other unexpected error
must remain a GraphQL error with the actual response path and must not be replaced with `null`, an
empty object, data from another tenant or a stale cross-request cache. The read operation must not
change domain state or produce an external side effect.

#### SC-a53t — Failure while reading an application

An authorized request passes the ID and permission checks, after which storage fails during the
read. GraphQL returns a field error and propagates `null` according to the schema in the standard
way; the response does not present the failure as an ordinary absence of the application.
