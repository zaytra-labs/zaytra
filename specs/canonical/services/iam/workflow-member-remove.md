---
id: "vf14"
type: feature
title: "`memberRemove` organization update operation"
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
api:
  - Mutation.organizationUpdate
related:
  - "[[specs/canonical/services/iam/contract-tenant-lifecycle]]"
  - "[[specs/canonical/services/iam/contract-ownership]]"
  - "[[specs/canonical/shared/command-application-recovery]]"
  - "[[specs/canonical/services/iam/workflow-organization-delete]]"
  - "[[specs/canonical/services/iam/contract-auth-realms]]"
implementation:
  - services/iam/src/workflows/organization-update/organizationUpdateOutcome.ts
  - services/iam/src/workflows/organization-update/organizationUpdateAudit.ts
  - services/iam/src/workflows/organization-update/organizationUpdateTransaction.ts
  - services/iam/src/workflows/organization-update/organizationUpdatePlanner.ts
  - services/iam/src/repositories/organization/MembershipRepository.ts
  - services/iam/src/repositories/organization/RoleRepository.ts
  - services/iam/src/resolvers/admin/organizationGlobalId.ts
  - services/iam/src/workflows/organization-update/dto/MemberRemoveDto.ts
  - packages/workflow-runtime/src/registry/CommandResults.ts
  - services/iam/src/authorization/AuthorizationPolicy.ts
  - services/iam/src/workflows/organization-update/validateOperation.ts
  - services/iam/src/scripts/organization/inputValidation.ts
  - services/iam/src/repositories/organization/OrganizationRepository.ts
  - services/iam/src/authorization/accessScope.ts
  - services/iam/src/resolvers/admin/OrganizationMutationResolver.ts
  - services/iam/src/workflows/organization-update/OrganizationUpdateWorkflow.ts
  - services/iam/src/workflows/organization-update/scripts/MemberRemoveScript.ts
  - services/iam/src/authorization/operationAccess.ts
  - services/iam/src/authorization/organizationTransitions.ts
  - services/iam/src/repositories/authorization/AuthorizationStateReader.ts
  - services/iam/src/repositories/authorization/lockAuthorizationFacts.ts
  - services/iam/src/services/commandAuthorization.ts
  - services/iam/src/services/organizationCommand.ts
includes:
  - spec: "omem"
    ref: "[[specs/canonical/services/iam/contract-organization-members]]"
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---

## Requirements

### BR-mr01 — Fully removing a member requires an administrative permission

`memberRemove` must require a verified subject with `org.members:admin` in the command's
`organizationId`. The workflow tenant and the membership organization must match. A user with
`org.members:write`, a project admin or a member of another organization must not remove a member or
revoke their roles.

#### SC-mr11 — An org admin removes a member

An administrator with `org.members:admin` selects another member of their organization.
Authorization passes, and the workflow continues with the protected role checks.

#### SC-mr12 — Insufficient permission

The user can invite members but does not have `org.members:admin`. The command returns `FORBIDDEN`;
the target membership and access remain.

### BR-mr02 — The owner and the initiator themselves are protected from removal

IAM must reject self-removal before reading the target, including for the owner and operator. A
member with `isOwner: true` cannot be removed by another administrator or by the owner. The target
must first cease to be owner through a valid transfer. A violation must return a typed error,
including `CANNOT_REMOVE_OWNER` for the owner, before any roles are removed.

#### SC-mr13 — The owner tries to remove themselves

The organization owner calls `memberRemove` for their own user ID. The operation fails without an
entity ID and the owner's membership and admin role are kept.

#### SC-mr14 — Another administrator removes the owner

An administrator specifies the owner as the target. The command returns `CANNOT_REMOVE_OWNER`; the
ownership, membership and all of the owner's assignments are not changed.

### BR-mr03 — Member removal protects the last system org admin

Removing a member with the system `admin` role in `org` must leave at least one other system org
admin. The check and removal must hold under concurrency. Removing all project admins is allowed
when the organization-level conditions are satisfied.

#### SC-mr15 — Attempt to remove the last system org admin

In an isolated organization with a missing owner, the target is the last system org admin. IAM
rejects removal before deleting any membership or assignment.

#### SC-mr16 — One of two system org admins is removed

A ready organization has an owner and one other system org admin. The owner removes the other admin.
The owner retains their membership and system `admin` assignment in `org`.

#### SC-mr17 — The last project admin is removed

The target member is the only admin of one project but a regular member at the organization level.
Full removal is allowed; no special project-level last-admin guarantees are created.

### BR-mr04 — Full removal revokes access in all domains of the organization

A successful command must remove the organization membership and all of the user's assignments in
`org` and in every project domain of that organization. The user's roles, memberships and
permissions in other organizations must not be affected. After the commit, the previous permissions
must no longer take effect in authorization.

#### SC-mr18 — The member had access to several projects

The user has an org role and roles in two projects of the same organization. After removal, they
disappear from the organization and project membership lists and fail checks in these domains, but
their access in another organization is kept.

### BR-mr05 — Membership and all access projections are removed atomically

Removing a membership must release exactly one seat on commit. Replaying removal must release none.

Removal must wait for any pending organization closure and preserve membership if closure commits.

A late removal must not modify the membership of a closed organization.

Checking the protected invariants and removing the membership, the assignments and the effective
access must be a single atomic operation. A successful position must identify the removed membership
and have no errors. The affected user ID must be recorded separately. A missing member must return
`NOT_FOUND`. A write error must roll everything back and must not return a partial success.
Repeating a completed workflow must return the stored result.

#### SC-mr19 — Failure while revoking a project role

The org role is already prepared for removal, but revoking one project access fails. The operation
is rolled back: the membership and all previous access are restored consistently.

#### SC-mr20 — Member not found

The target organization has no membership for the specified user. The position reports `NOT_FOUND`
without an entity ID and the user's roles in other organizations are not read or changed.

#### SC-h4vz — Resuming after full removal

The workflow stops after the removal of the membership and all assignments is committed. Resuming
returns the original membership ID and does not interpret the already missing member as a new
`NOT_FOUND`; a new semantic command for the same user receives `NOT_FOUND`.

#### SC-i4mr — A replacement member

Removing a member with three roles frees one place. A retry leaves that place available once. A
failed removal leaves usage unchanged.
