---
id: "nyvy"
type: feature
title: "Admin API query `OrganizationQuery.organization`"
status: draft
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
api:
  - OrganizationQuery.organization
implementation:
  - services/iam/src/api/graphql-admin/schema/organization.graphql
includes:
  - spec: "6ce4"
    ref: "[[specs/canonical/shared/admin-query-resolver]]"
tags:
  - admin
  - graphql
  - query
---

## Requirements

### BR-yz3l — Organization ID is validated as a typed Global ID

`OrganizationQuery.organization` must decode `id` via `@zaytra/graphql-global-id` with namespace and
`Organization` type validation. A corrupted ID or a global ID of another type must return a GraphQL
error with `extensions.code: INVALID_ID` before looking up the organization or checking its
membership. The raw payload must not be used as an internal ID, and `errors[].path` must contain the
actual response path, taking aliases into account.

#### SC-27iy — Valid global organization ID

A platform user passes an ID of type `Organization`. The field decodes it into the internal stable
identity and uses only that identity to check access and read the canonical record.

#### SC-kzwm — ID of another type

A client passes a valid global ID of type `Application`. The field returns `INVALID_ID`, does not
interpret the payload as an organization ID and does not perform a lookup by it.

#### SC-fqpg — The ID error takes the field alias into account

A client requests `selected: organization(id: ...)` inside `iam: organizationQuery` and passes a
corrupted ID. `errors[].path` contains `['iam', 'selected']`, not the schema field names.

### BR-havx — A single read requires the user's live access to the organization

The organization must be returned only to a platform user who is in its current membership, is its
owner or has site-admin access. The organization selected in the Admin context must not restrict
switching between several organizations accessible to the same user, but a client-supplied ID must
not by itself create membership or a role. For an anonymous subject, a removed member, a user
without access, or a missing or soft-deleted organization, the field must return `null`; these cases
must not differ in message, profile, response time or execution of nested fields.

#### SC-gg5a — A member reads an accessible organization

The user is a live member of the organization with any assigned role. The field returns its
canonical object regardless of whether this organization is selected as the current one in the Admin
context.

#### SC-otlu — Anonymous lookup

A client without a platform session passes a known ID of an existing organization. The field returns
`null`, does not read its profile, membership or applications and does not disclose that it exists.

#### SC-a7am — Organization without the user's membership

An authenticated user passes the ID of an existing organization they are not a member of and have no
site-admin access to. The result is `null` and is indistinguishable from a missing organization.

#### SC-goba — The member was removed from the organization

The user previously had access, but their membership was removed. A new query returns `null` and
does not use the previous role, an old Admin context or a cross-request cache to restore access.

#### SC-k09u — The organization is missing or soft-deleted

The ID points to a missing or soft-deleted organization. Even a former member gets `null`, and the
stored profile and relations of the deleted record are not disclosed.

### BR-nk2w — The returned Organization reflects the current canonical state

An accessible organization must return a global ID of type `Organization`, the current `name`,
`displayName`, `createdAt`, the nullable `updatedAt` and the nullable Federation reference `logo`
with a global ID of type `File`. The nested `membership` and `applications` must keep the identity
of this same organization and apply their own permission contracts. The profile must not be built
from claims, a client-supplied ID or a stale cross-request cache.

#### SC-u3vq — The organization profile changed after the context was issued

After the Admin context was issued, the organization was renamed. A new query by the same stable ID
returns the current `name`, `displayName` and `updatedAt`; the previous profile snapshot does not
replace the canonical state.

#### SC-50i1 — The model is the same across read paths

One organization is read via `organization`, `organizationByName` and as a node of `organizations`
in the same canonical state. All paths return the same IDs, profile, logo and identities of nested
relations.

#### SC-6cdk — Unexpected read error

After a successful ID and access check, storage fails during the read. GraphQL returns an error with
the actual response path and does not mask it with a successful `null`, the profile of another
organization or a stale cache.
