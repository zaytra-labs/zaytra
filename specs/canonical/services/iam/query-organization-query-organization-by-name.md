---
id: "s5ts"
type: feature
title: "Admin API query `OrganizationQuery.organizationByName`"
status: draft
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
api:
  - OrganizationQuery.organizationByName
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

### BR-4iy7 — Lookup uses the exact canonical organization name

`OrganizationQuery.organizationByName` must look up the current organization by the exact stored
`name`, not by `displayName`, a previous name, a partial match, a case-insensitive variant or a name
from an unconfirmed context. The input must conform to the canonical slug contract of organization
creation: 3 to 64 characters, only lowercase Latin letters, digits and hyphens, with no hyphen at
the start or end. The field must not trim, lowercase or replace characters on behalf of the client.
An empty string, a whitespace-only string and a value of another format must return a GraphQL error
`BAD_USER_INPUT` before reading storage. A valid name of a missing or soft-deleted organization must
return `null`.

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

Even a globally unique name must return the organization only to a live platform member, the owner
or a site-admin with access. An anonymous user, an application realm credential, a removed member
and a user without access must get `null` without disclosure of existence or profile. A successful
result must use the same canonical `Organization` model as `OrganizationQuery.organization` and must
not change state.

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
