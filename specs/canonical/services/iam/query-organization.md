---
id: "nyvy"
type: feature
title: "Admin API query `Query.organization`"
status: verified
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
related:
  - "[[specs/canonical/services/iam/workflow-organization-create]]"
  - "[[specs/canonical/services/iam/workflow-organization-delete]]"
  - "[[specs/canonical/services/iam/contract-auth-realms]]"
  - "[[specs/canonical/services/iam/contract-organization-members]]"
api:
  - Query.organization
implementation:
  - services/iam/src/api/graphql-admin/resolvers/types.ts
  - services/iam/src/authorization/organizationInput.ts
  - services/iam/src/repositories/organization/MembershipRepository.ts
  - services/iam/src/resolvers/admin/organizationGlobalId.ts
  - services/iam/src/repositories/authorization/AuthorizationStateReader.ts
  - services/iam/src/repositories/organization/organizationReadiness.ts
  - services/iam/src/api/graphql-admin/schema/organization.graphql
  - services/iam/src/repositories/organization/OrganizationRepository.ts
  - services/iam/src/resolvers/admin/OrganizationQueryResolver.ts
  - services/iam/src/resolvers/admin/OrganizationResolver.ts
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

`Query.organization` must decode `by.id` via `@zaytra/graphql-global-id` with namespace and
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

A client requests `selected: organization(by: { id: ... })` and passes a corrupted ID.
`errors[].path` contains `['selected']`.

### BR-havx — A single read requires the user's live access to the organization

A hold or cutoff must immediately hide the organization. Restoration must reapply live
membership checks and respect independent holds.

After a rolled-back closure the original membership must still permit access if it remains valid.

A previously cached membership must not keep an organization visible to a removed member.

A visible organization does not imply access to its roster. Selecting `members`, even for
`totalCount` alone, requires `org.members:read` in the parent organization.

The organization must be returned only to a platform user who is in its current membership including
its owner. The organization selected in the Admin context must not restrict switching between
several organizations accessible to the same user, but a client-supplied ID must not by itself
create membership or a role. For an anonymous subject, a removed member, a user without access, or a
missing, pending or soft-deleted organization, the field must return `null`; these cases must not
differ in message, profile, response time or execution of nested fields.

#### SC-gg5a — A member reads an accessible organization

The user is a live member of the organization with any assigned role. The field returns its
canonical object regardless of whether this organization is selected as the current one in the Admin
context.

#### SC-otlu — Anonymous lookup

A client without a platform session passes a known ID of an existing organization. The field returns
`null`, does not read its profile, membership or applications and does not disclose that it exists.

#### SC-a7am — Organization without the user's membership

An authenticated user passes the ID of an existing organization they are not a member of. The result
is `null` and is indistinguishable from a missing organization.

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

One organization is read via `organization(by: { id: ... })`, `organization(by: { name: ... })` and
as a node of `organizations` in the same canonical state. All paths return the same IDs, profile,
logo and identities of nested relations.

#### SC-6cdk — Unexpected read error

After a successful ID and access check, storage fails during the read. GraphQL returns an error with
the actual response path and does not mask it with a successful `null`, the profile of another
organization or a stale cache.

### BR-gq34 — Exactly one organization key

`Query.organization(by:)` must accept exactly one non-empty key, `id` or `name`. Missing, null,
empty or multiple keys must fail with `BAD_USER_INPUT` before lookup. Each valid key must use the
same visibility and readiness rules as a federated organization reference.

#### SC-gq34 — Multiple keys or an empty key

A client passes both keys, a second explicit null, an empty object, a single null or an empty
string. Each selection reports its own argument error. A valid sibling selection still resolves.

### BR-4iy7 — Lookup uses the exact canonical organization name

`Query.organization` must look up the current organization by the exact stored `name`, not by
`displayName`, a previous name, a partial match, a case-insensitive variant or a name from an
unconfirmed context. The input must conform to the canonical slug contract of organization creation:
3 to 64 characters, only lowercase Latin letters, digits and hyphens, with no hyphen at the start or
end. The field must not trim, lowercase or replace characters on behalf of the client. An empty
string, a whitespace-only string and a value of another format must return a GraphQL error
`BAD_USER_INPUT` before reading storage. A valid name of a missing, pending or soft-deleted
organization must return `null`.

#### SC-6kjy — Exact name of an accessible organization

A platform user passes the exact canonical `name` of an organization they have access to. The field
returns its current `Organization` object.

#### SC-hj37 — Display name is not used as a key

A client passes a `displayName` that matches the display name of an existing organization but not
its `name`. The field returns `null` and does not perform a fallback lookup by display name.

#### SC-9901 — Old name after renaming

After an organization is renamed, a query with the old `name` returns `null`, and a query with the
new exact name returns the current organization. An old value from the Admin context or cache does
not create an alias.

#### SC-5van — Invalid name

A client passes an empty or syntactically invalid name. The field returns `BAD_USER_INPUT` with the
actual response path, does not normalize the value into another tenant and does not read
organizations.

#### SC-r2cz — Lookup does not fix case or whitespace

An accessible organization `acme-42` exists. The values `Acme-42`, `acme-42` and `acme_42` return
`BAD_USER_INPUT`, not the same organization; the exact value `acme-42` passes validation and
performs the regular access check.

### BR-30a6 — Lookup by name applies the same access contract as lookup by ID

A held organization or one past cutoff must be hidden by handle. A timely restore may
make that same handle visible again only with current authority.

A rolled-back closure must leave lookup by name available to a member who retains access.

A cached membership from before closure must not make the old organization visible by name.

A visible organization does not imply access to its roster. Selecting `members`, even for
`totalCount` alone, requires `org.members:read` in the parent organization.

Even a globally unique name must return the organization only to a live platform member including
the owner. An anonymous user, an application realm credential, a removed member and a user without
access must get `null` without disclosure of existence or profile. A successful result must use the
same canonical `Organization` model as `Query.organization` and must not change state.

#### SC-0oxh — A member finds one of several accessible organizations

A user is a member of several organizations and passes the exact name of one of them that is not
selected in the Admin context. The field returns this organization, because access is determined by
live membership, not by a client-side tenant switch.

#### SC-ht0l — Name of a foreign organization

An authenticated user knows the exact name of an organization they are not a member of. The field
returns `null` and does not disclose its global ID, display name, membership or applications.

#### SC-vmfq — Anonymous lookup by name

A client without a platform session passes the exact name of an existing organization. The field
returns `null`, preventing the endpoint from being used to enumerate names.

#### SC-5h9p — Consistency of lookup by ID and by name

A user with access reads an organization by ID and by exact name. Both results have the same global
ID and the current profile; an unexpected failure of one read is not replaced with the result of the
other.
