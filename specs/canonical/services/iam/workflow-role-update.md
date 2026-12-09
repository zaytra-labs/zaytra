---
id: "31nn"
type: feature
title: "`roleUpdate` workflow"
status: draft
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
implementation:
  - services/iam/src/workflows/OrganizationAccessWorkflows.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---

## Requirements

### BR-ru01 — Changing a role requires a permission and a matching tenant

`roleUpdate` must require a verified subject with `org.roles:write` in the command's
`organizationId`. `id` must denote a role of the same organization; a role of another tenant must be
indistinguishable from a missing one. An access denial or `NOT_FOUND` must occur before metadata and
policies are changed.

#### SC-ru11 — Updating a role of one's own organization

An administrator passes the ID of a custom role of their organization. Authorization and the tenant
check pass, after which the changes are applied.

#### SC-ru12 — Role ID of another tenant

A user passes the role ID of another organization together with their own `organizationId`. The
payload contains `role: null` and a safe not-found or access error; the other organization's role is
not changed.

### BR-ru02 — System roles are immutable

A role with `isSystem: true` must not change its `displayName`, `description` or permissions through
any public command. The attempt must return `SYSTEM_ROLE` for `id` and leave the catalog,
assignments and access rules unchanged.

#### SC-ru13 — Changing the system admin role

An administrator tries to replace the permissions of the `admin` system role. The result contains
`SYSTEM_ROLE`, `role` is `null`, and the system permissions are kept.

### BR-ru03 — The update is partial for metadata and does not change the identity

The command may change `displayName` with a length from 1 to 128 characters and `description` with a
length of up to 512. An empty description string is a stored value; a GraphQL `null` and a missing
field mean "do not change", since the public input provides no operation to remove the description.
A missing field must keep the previous value; `name`, `domain`, `organizationId` and `isSystem` must
remain unchanged. A command without actual changes must end as a successful no-op and must not
create a new state revision.

#### SC-ru14 — Only displayName is changed

The custom role receives a new `displayName`, keeping the previous description, name, domain and
permissions.

#### SC-ru15 — Empty change

The command sets no new values. The current role is returned without an error; its metadata and
policies are not rewritten.

#### SC-b3aq — A nullable description does not remove the value

The role has a non-empty description. The command does not pass the field, or the GraphQL adapter
receives `null` and does not include it in the operation; the stored description does not change. An
explicit empty string is stored as the new value.

### BR-ru04 — A passed list fully replaces the permissions

If `permissions` is present, it must replace the previous set entirely; an empty list must remove
all permissions. Each element must refer to a registered resource and the action `read`, `write` or
`admin`, must not repeat, must match the type of the immutable domain according to the unified RBAC
registry and must not exceed the initiator's privileges in that domain. A missing `permissions` must
leave the policies unchanged.

#### SC-ru16 — Full replacement of permissions

The role had read and write permissions, and the command passed one new read permission. After the
commit, only the new set exists; the previous permissions no longer grant access.

#### SC-ru17 — Escalation via update

The initiator can change roles but does not have the requested `admin` permission. The whole update
is rejected, including the displayName change passed at the same time.

#### SC-u2rv — Resource of another domain type

An update of a project role passes a registered org-only resource. The whole update returns
`INVALID_INPUT` for `permissions`; the metadata and the previous policies are kept.

### BR-ru05 — Metadata and policies are updated atomically

Checking the role, changing the metadata, removing the previous policies and adding the new set must
be performed in a single atomic operation. After the commit, the new permissions must apply to
existing assignments without a window with the old access. A write error must not leave a mixed set.

#### SC-ru18 — Failure after removing the old policies

The old policies are removed inside the transaction, but the new policy is not written. The whole
transaction is rolled back: the role keeps its previous metadata and the full previous set of
permissions.

#### SC-ru19 — An assigned member sees the new access

After a successful update, a member with this role passes the new checks and no longer passes the
removed permissions, without the role being reassigned.

### BR-ru06 — The result reflects the fully stored role

On success, the payload must return the same role in its organization and domain without
`userErrors`. Validation errors must have `INVALID_INPUT` and the field path, a missing role
`NOT_FOUND`, a system role `SYSTEM_ROLE`, and an access denial `FORBIDDEN`. An unexpected database
error must not be recorded as a successful domain result.

#### SC-ru20 — Successful result

A valid update is fully committed. The payload contains the updated role and an empty `userErrors`
list; a repeat with the same idempotency identity returns the same result.

#### SC-n7em — Update competes with role deletion

An update and a delete of the same custom role arrive at the same time. Serialization by role ID
allows only a consistent outcome: the update is either committed before the subsequent deletion or
receives `NOT_FOUND`; the deleted role and its policies are not restored by a late update.
