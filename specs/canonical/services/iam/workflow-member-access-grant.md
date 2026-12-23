---
id: "mag1"
type: feature
title: "First access through `organizationUpdate.members`"
status: verified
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
  - services/iam/src/workflows/organization-update/scripts/MemberAccessGrantScript.ts
  - services/iam/src/repositories/organization/organizationReadiness.ts
  - services/iam/src/authorization/AuthorizationPolicy.ts
  - services/iam/src/authorization/organizationUpdateOutcome.ts
  - services/iam/src/repositories/organization/OrganizationRepository.ts
  - services/iam/src/repositories/organization/OrganizationUpdateResultRepository.ts
  - services/iam/src/authorization/accessScope.ts
  - services/iam/src/api/graphql-admin/schema/organization.graphql
  - services/iam/src/resolvers/admin/OrganizationMutationResolver.ts
  - services/iam/src/workflows/organization-update/OrganizationUpdateWorkflow.ts
  - services/iam/src/workflows/organization-update/dto/OrganizationAggregateUpdateDto.ts
  - services/iam/src/services/RolePermissionPolicy.ts
  - services/iam/src/authorization/operationAccess.ts
  - services/iam/src/authorization/organizationTransitions.ts
  - services/iam/src/repositories/authorization/AuthorizationStateReader.ts
  - services/iam/src/repositories/authorization/lockAuthorizationFacts.ts
  - services/iam/src/workflows/organization-update/dto/MemberRoleChangeDto.ts
  - services/iam/src/services/commandAuthorization.ts
  - services/iam/src/services/organizationCommand.ts
  - services/iam/src/workflows/organization-update/validateOperation.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
  - spec: "omem"
    ref: "[[specs/canonical/services/iam/contract-organization-members]]"
tags:
  - workflow
  - authorization
  - aggregate-update
---

## Requirements

### BR-ag01 — Granting the first role is a member operation

A grant must wait for a concurrent organization closure under BR-rb07, even for an existing
membership.

`organizationUpdate.members[]` must accept `action: GRANT_ACCESS` with
`grantAccess { userId, domain, role }` as one `memberAccessGrant` position. In both `org` and a
project it must require `org.members:write` in the verified organization and permission to delegate
the role. The initiator must come from the verified context. IAM must reject a grant to the
initiator before reading the recipient, including when the initiator is the owner.
This operation must not require permission to create projects.

#### SC-ag14 — Member management and delegation suffice in both domains

An actor with `org.members:write` and sufficient delegation but without `org.projects:write` grants
a project role to another member. The grant succeeds. The same conditions allow the first grant in
`org`.

#### SC-ag15 — Project management alone cannot grant member access

The actor can delegate the role and has `org.projects:write` but lacks `org.members:write`. Passing
another administrator's ID as the recipient does not authorize the actor. Both organization and
project grants fail without creating assignments.

#### SC-ag11 — The owner and operator cannot grant themselves access

An owner and an operator each request a grant to their own user ID. In each case IAM denies the
position before looking up the target, with no change, audit or invalidation.

### BR-ar02 — The role and the recipient belong to the same tenant scope

The target role must exist under the given `role` in the exact `organizationId` and `domain`, and
the recipient must be a member of that organization. The organization and any target project must be
ready and belong to the verified scope. A role with the same name from another domain or tenant must
not be found or assigned.

#### SC-ar13 — The role is missing in the target domain

The command specifies the name of an existing role but a different domain. The result reports that
the role was not found in the target domain. No assignment or effective access is created.

#### SC-ar14 — The recipient is not a member of the organization

The role exists, but `userId` is not a member of the organization. The command is rejected without
creating a hidden membership or assignment.

### BR-ar03 — An existing member can receive one assignment per domain

If the user has no assignment in the domain, `memberAccessGrant` must create one without changing
any other domain. Repeating the assignment of the same role must be a successful no-op. An existing
assignment of a different role must return a conflict and require `CHANGE_ROLE`.

#### SC-ar15 — First assignment

A member has no roles. A grant in a ready project creates one assignment with the verified actor as
`grantedBy`. A later grant in `org` preserves the project assignment and the original membership.
Neither requires a new invitation.

#### SC-ar16 — Conflict with the current role

The member already has the `viewer` role, and the command tries to assign `manager` via
`GRANT_ACCESS`. `viewer` is kept, no new access appears, and the result reports a conflict.

#### SC-q6ft — A new command asks for the same role

The member already has the requested role in the exact domain. The position has `applied: false` and
no errors. The assignment ID, `grantedAt` and `grantedBy` remain unchanged. The position causes no
write, event or invalidation.

### BR-v9km — The initiator cannot assign a stronger role

Every effective permission of the target role must be available to the initiator in the same
organization and domain with the same or a higher action level. The `org.members:write` permission
by itself must not allow assigning `admin` or any other resource the initiator does not have. The
current organization owner may use only the documented bypass rules. The check
must be performed against the live policy set before the assignment is changed.

#### SC-v9km — A project manager cannot delegate project admin

A project manager with `org.members:write` lacks a permission of the project's `admin` role.
Assigning that role to another member returns `FORBIDDEN`. The recipient's assignments and the
Casbin state stay unchanged.

#### SC-a2wr — The owner assigns an allowed system role

The current organization owner assigns a member a system project role in a domain belonging to the
tenant. The documented owner bypass satisfies every permission, and the assignment passes the
remaining checks without weakening the tenant scope.

### BR-ar04 — The assignment and effective access are reconciled atomically

A successful command must, in a single atomic operation, create the role assignment and make it
applicable in access checks for the same organization, user, role and domain. `grantedBy` must
reflect the verified initiator. The result must not be successful if membership reads and
authorization observe different roles.

#### SC-ar17 — Failure while applying access

The assignment is prepared but making it effective fails. Both changes roll back. The recipient
gains no access and the failed write remains retryable.

#### SC-ag16 — A failed grant rolls back the entire organization update

The profile change is prepared and the grant fails during the write. The entire organization update
rolls back. The previous profile remains visible and the member has no new access.

### BR-ar05 — Redelivery preserves the original assignment result

A no-op grant must preserve the assignment ID even without an audit entry.

A repeated delivery of the original grant must return the original position's outcome even if the
assignment or workflow history has since been deleted. It must not recreate access, repeat audit or
invalidate state. A new command after revocation must perform all checks again and, if allowed,
create a new assignment ID. An unexpected write error must escape the step.

#### SC-ar18 — Repeating a successful assignment

The same grant is delivered twice with the same command identity. Both deliveries return the
original successful result. Membership and authorization observe one assignment.

#### SC-ag17 — A retry after revocation cannot restore access

A grant accepted at 4,900 ms commits. Its workflow history is forcibly removed before the normal
retention deadline. A different command revokes the assignment. A retry at 5,100 ms returns the
original assignment ID with `member: null` and leaves access revoked. A new request at 9,900 ms can
grant access again with a different ID. Redelivering the original command still returns no nested
member and preserves the new assignment.

#### SC-ar19 — Transient database error

The storage is unavailable on the first attempt. The workflow does not commit a business rejection.
A retry after recovery creates one consistent assignment.
