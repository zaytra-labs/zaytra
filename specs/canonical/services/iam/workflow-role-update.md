---
id: "31nn"
type: feature
title: "Update a custom role in `organizationUpdate`"
status: verified
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
related:
  - "[[specs/canonical/services/iam/contract-tenant-lifecycle]]"
  - "[[specs/canonical/shared/command-application-recovery]]"
  - "[[specs/canonical/services/iam/workflow-organization-delete]]"
  - "[[specs/canonical/services/iam/contract-auth-realms]]"
  - "[[specs/canonical/services/iam/contract-organization-members]]"
api:
  - Mutation.organizationUpdate
implementation:
  - services/iam/src/workflows/organization-update/scripts/OrganizationUpdateScenario.ts
  - services/iam/src/workflows/organization-update/OrganizationUpdateRecovery.ts
  - services/iam/src/workflows/organization-update/organizationUpdateOutcome.ts
  - services/iam/src/workflows/organization-update/organizationUpdateAudit.ts
  - services/iam/src/workflows/organization-update/organizationUpdateTransaction.ts
  - services/iam/src/api/graphql-admin/schema/organization.graphql
  - services/iam/src/authorization/organizationUpdateOutcome.ts
  - services/iam/src/resolvers/admin/OrganizationMutationResolver.ts
  - services/iam/src/authorization/organizationRole.ts
  - services/iam/src/services/organizationCommand.ts
  - services/iam/src/authorization/organizationTransitions.ts
  - services/iam/src/workflows/organization-update/OrganizationUpdateWorkflow.ts
  - services/iam/src/services/emitIamEvent.ts
  - services/iam/src/repositories/organization/MembershipRepository.ts
  - services/iam/src/repositories/organization/RoleRepository.ts
  - services/iam/src/resolvers/admin/organizationContext.ts
  - services/iam/src/repositories/project/ProjectRepository.ts
  - services/iam/src/repositories/organization/OrganizationRepository.ts
  - services/iam/src/authorization/accessScope.ts
  - services/iam/src/services/RolePermissionPolicy.ts
  - services/iam/src/authorization/operationAccess.ts
  - services/iam/src/loaders/RoleLoader.ts
  - services/iam/src/repositories/authorization/AuthorizationStateReader.ts
  - services/iam/src/repositories/authorization/lockAuthorizationFacts.ts
  - services/iam/src/repositories/organization/roleViews.ts
  - services/iam/src/resolvers/admin/RoleResolver.ts
  - services/iam/src/services/commandAuthorization.ts
includes:
  - spec: "rbac"
    ref: "[[specs/canonical/services/iam/contract-rbac]]"
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - organization
  - roles
  - aggregate
---

## Requirements

### BR-ru01 — Changing a role requires a permission and a matching tenant

An update waiting for organization closure must recheck the parent before changing the role or its
permissions.

The `UPDATE` role position must require a verified subject with `org.roles:write` in the command's
`organizationId`. `roleId` must denote a role in a ready domain of the same organization. A role of
another tenant must be indistinguishable from a missing one. An access denial or `NOT_FOUND` must
occur before metadata and policies are changed.

An ownership record retained after project closure must not make that project a valid domain for
changing permissions.

A recipient accepting ownership earlier in the group must already have permission to change a custom
role. Acceptance cannot supply missing authority for this position.

#### SC-ru11 — Updating a role of one's own organization

An administrator passes the ID of a custom role of their organization. Authorization and the tenant
check pass, after which the changes are applied.

#### SC-ru12 — Role ID of another tenant

A user passes the role ID of another organization together with their own `organizationId`. The
position result contains `role: null` and a safe not-found or access error; the other organization's
role is not changed.

### BR-ru02 — System roles are immutable

A role with `isSystem: true` must not change its `displayName`, `description` or permissions through
any public command. The attempt must return `SYSTEM_ROLE` for `roleId` and leave the catalog,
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

The command supplies values equal to the current ones. The current role is returned without an
error; its metadata and policies are not rewritten.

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

#### SC-ru21 — Omitting and clearing permissions differ

A custom role grants two permissions. Updating only its display name keeps both. Sending an empty
permission list clears both while preserving the role ID and all assignment IDs.

### BR-ru05 — Metadata and policies are updated atomically

For a verified repeat of the same role update, the broker must preserve the original outcome under
BR-rb06 even if the initiator has since lost write permission. A fresh command requires current
authority.

Checking the role, changing the metadata, removing the previous policies and adding the new set must
be performed in a single atomic operation. After the commit, the new permissions must apply to
existing assignments without a window with the old access. A write error must not leave a mixed set.
Concurrent updates in which two callers change each other's roles in the same domain must produce a
result consistent with a serial execution, including the second delegation check.

#### SC-ru18 — Failure after removing the old policies

The old policies are removed inside the transaction, but the new policy is not written. The whole
transaction is rolled back: the role keeps its previous metadata and the full previous set of
permissions.

#### SC-ru19 — An assigned member sees the new access

After a successful update, a member with this role passes the new checks and no longer passes the
removed permissions, without the role being reassigned.

### BR-ru06 — The result reflects the fully stored role

On success, the position must return the same role in its organization and domain without
`userErrors`. Validation errors must have `INVALID_INPUT` and the field path, a missing role
`NOT_FOUND`, a system role `SYSTEM_ROLE`, and an access denial `FORBIDDEN`. An unexpected database
error must not be recorded as a successful domain result.

#### SC-ru20 — Successful result

A valid update is fully committed. The position result contains the updated role and an empty
`errors` list; a repeat with the same idempotency identity returns the same result.

#### SC-n7em — Update competes with role deletion

An update and a delete of the same custom role arrive at the same time. Serialization by role ID
allows only a consistent outcome: the update is either committed before the subsequent deletion or
receives `NOT_FOUND`; the deleted role and its policies are not restored by a late update.
