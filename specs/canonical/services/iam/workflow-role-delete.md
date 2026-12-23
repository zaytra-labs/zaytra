---
id: "3a4t"
type: feature
title: "Delete a custom role in `organizationUpdate`"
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

### BR-rd01 — Deleting a role requires an administrative permission

A role resolved before closure must remain unchanged if organization closure commits first.

The `DELETE` role position must require a verified subject with `org.roles:admin` in the command's
`organizationId`. The verified workflow tenant and the role's organization must match. A missing
context, permission or scope match must end the command before policies and assignments are removed.

A closed project retained for cleanup must not authorize role deletion through a former project
grant.

A recipient accepting ownership earlier in the group must already have permission to delete a custom
role. Acceptance cannot supply missing authority for this position.

#### SC-rd11 — An administrator deletes a custom role

A user with `org.roles:admin` passes the ID of a custom role of their organization. The checks pass,
and the workflow proceeds with the deletion.

#### SC-rd12 — A user with write but without admin

The user can create and update roles but does not have `org.roles:admin`. The deletion attempt
returns `FORBIDDEN`; the role, policies and assignments remain.

### BR-rd02 — Only a found custom role can be deleted

The role must be looked up by the exact `organizationId` and `roleId` in a ready domain. A missing
role or one belonging to another organization must return `NOT_FOUND` without revealing the other
organization's metadata. A role with `isSystem: true` must return `SYSTEM_ROLE`. System roles cannot
be deleted with a regular command, even by the organization owner.

#### SC-rd13 — A system role is protected

An administrator tries to delete the system role `admin`, `member`, `manager` or `viewer`. The
position result contains `entityId: null` and `SYSTEM_ROLE`, and the role catalog is not changed.

#### SC-rd14 — A role of another tenant

The command uses the ID of a custom role of another organization. A safe `NOT_FOUND` or access
denial is returned; the other organization's role and its assignments are kept.

### BR-rd03 — Deletion revokes the role's policies and all its assignments

Before the role disappears, the workflow must remove all its permissions and all assignments in the
same organization and domain. The organization membership and these users' roles in other domains
must not be removed. After the commit, no user may keep a permission of the deleted role through a
stale authorization state. Existing assignments must not prevent deleting a custom role: the
operation's contract is a cascading revocation, not a `ROLE_IN_USE` rejection.

#### SC-rd15 — An assigned custom role is deleted

A custom role is assigned to several members of a project domain. After the deletion, the role is
gone, its policies and assignments are removed, and the members lose the corresponding project
access but remain members of the organization and keep their roles in other domains.

#### SC-j3vw — A new assignment competes with role deletion

One command deletes a custom role while another tries to assign it to a new member. Serialization by
role identity and domain allows only a consistent outcome: either the assignment is committed before
the cascading deletion and is revoked as well, or it receives `ROLE_NOT_FOUND`; no assignment of a
missing role remains.

### BR-rd04 — Deletion is committed in a single transaction and has an unambiguous result

For a verified repeat of the same role deletion, the broker must preserve the original outcome under
BR-rb06 even if the initiator has since lost write permission. A fresh command requires current
authority.

Removing the policies, assignments and the role record must be atomic. The workflow must preserve
the deleted role's ID and name. The Admin position must return the original `entityId`, null `role`
and empty `errors` only after the full commit. A failure of any write must restore the whole role
and access. Repeating the same durable execution must return the previous result without deleting
again. A new command for an already missing role must return `NOT_FOUND`.

#### SC-rd16 — Failure between policies and the role

The policies are prepared for removal, but deleting the role record fails. The transaction is rolled
back: the role, policies and assignments remain consistent, and no success is returned.

#### SC-rd17 — Repeating a completed deletion

The workflow recovers after the transactional step is committed. It restores the original ID without
affecting a newly created role with the same name, its permissions or its assignments.

#### SC-rd21 — The role disappears during final deletion

An error prevents deletion of the locked custom role after the affected assignments have been
identified. All assignments and permissions remain intact. The caller receives no successful
deletion result and the organization cache version remains unchanged.
