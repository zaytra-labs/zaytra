---
id: "6spm"
type: feature
title: "Admin API query `Organization.application`"
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
related:
  - "[[specs/canonical/services/iam/contract-tenant-lifecycle]]"
  - "[[specs/canonical/services/iam/workflow-organization-create]]"
  - "[[specs/canonical/services/iam/contract-rbac]]"
  - "[[specs/canonical/services/iam/contract-admin-oauth]]"
api:
  - Organization.application
implementation:
  - services/iam/src/repositories/ApplicationOAuthClientRepository.ts
  - services/iam/src/repositories/application-user/ApplicationUserRepository.ts
  - services/iam/src/resolvers/admin/OrganizationResolver.ts
  - services/iam/src/resolvers/admin/ApplicationResolver.ts
  - services/iam/src/resolvers/admin/ApplicationConnectionResolver.ts
  - services/iam/src/resolvers/admin/adminReadContext.ts
  - services/iam/src/repositories/ApplicationRepository.ts
  - services/iam/src/api/graphql-admin/schema/organization.graphql
  - services/iam/src/api/graphql-admin/resolvers/types.ts
includes:
  - spec: "d23o"
    ref: "[[specs/canonical/services/iam/contract-application-read-context]]"
  - spec: "6ce4"
    ref: "[[specs/canonical/shared/admin-query-resolver]]"
tags:
  - admin
  - graphql
  - query
---

## Requirements

### BR-plth — Parent identity and application ID are validated before the domain read

`Organization.application(id:)` must obtain its organization from the parent. A lookup by
organization ID validates `by.id` first. Once the parent is visible and the Admin context is
verified, the child must decode `id` as a global ID of type `Application`. Corrupt or mismatched IDs
must return `INVALID_ID` at the relevant alias before the application read.

#### SC-f7mr — Reading by two valid global IDs

The Admin context is one that IAM signed for the user of the session. Its confirmed organization
matches the parent organization, and `id` denotes an application that belongs to it. The field uses
the pair of internal identities as a single read key and does not weaken the ownership predicate to
`id` alone. Reading the application and its confidential OAuth client must never expose the current
or previous client secret, either stored hash or any combined credential representation. The web
client belongs to the selected realm and resource audience. Its redirect URIs identify client
callbacks, never IAM login pages. A web client created from the first callback URL holds the login
scopes and every account scope.

#### SC-uao1 — Invalid organization ID

An administrator passes a corrupted `by.id` or a global ID of an entity of another type. The query
returns `INVALID_ID` before decoding `id`, checking the application's existence and reading storage.

#### SC-e21l — Invalid application ID

An administrator passes a valid organization ID and an ID of type `ApplicationUser` instead of
`Application`. The query returns `INVALID_ID`, does not interpret the payload as an application UUID
and does not perform a weakened read by it.

#### SC-cbcf — The ID error takes aliases into account

A client requests `realm: application(...)` inside `apps: organization(by: ...)` and passes a
corrupted ID. `errors[].path` contains `['apps', 'realm']`, not the schema field names; the error
code remains `INVALID_ID`.

### BR-q8xi — A single application is available only in the confirmed organization

After decoding the IDs, the field must verify that the organization matches the selected
organization of the confirmed Admin context and that the subject has effective
`org.applications:read` in the `org` domain. The parent supplies a selector only. An existing
application of another organization, an application without the permission, a missing application
and an application of a deleted organization must produce the same `null` result without disclosing
the name, internal ID, status or reason for unavailability. The organization and permission check
must precede reading an application from another scope.

#### SC-z6ob — Allowed application read

The subject is the organization owner or has `org.applications:read`; the ID pair corresponds to
this organization. The field returns the accessible application.

#### SC-taqm — No permission on applications

A platform member can read the roster but lacks `org.applications:read`. The member passes the ID of
an existing application. The field returns `null`, the nested `Application` fields are not executed,
and the response does not allow distinguishing a denial from a missing application.

#### SC-6jlh — The application ID belongs to another organization

An administrator selects their own organization and the `id` of an existing application of another
organization. The field returns `null`, does not disclose the internal ID or profile of the foreign
application and does not try to find it without the organization predicate.

#### SC-jdc8 — The selector does not match the Admin context

The subject has permissions in several organizations, but the current Admin context confirms one of
them, and the parent points to another. The field returns `null`; the client selector does not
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
being able to read `Application`. The refused field reports `FORBIDDEN`.

#### SC-0zlw — The same model on the single and list paths

One application is selected from its parent and as a node of `Organization.applications` in the same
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
