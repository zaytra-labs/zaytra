---
id: "3mt8"
type: feature
title: "`memberRoleChange` organization update operation"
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
  - packages/workflow-runtime/src/registry/CommandResults.ts
  - services/iam/src/authorization/AuthorizationPolicy.ts
  - services/iam/src/workflows/organization-update/validateOperation.ts
  - services/iam/src/scripts/organization/inputValidation.ts
  - services/iam/src/repositories/organization/OrganizationRepository.ts
  - services/iam/src/authorization/accessScope.ts
  - services/iam/src/workflows/organization-update/dto/MemberRoleChangeDto.ts
  - services/iam/src/resolvers/admin/OrganizationMutationResolver.ts
  - services/iam/src/workflows/organization-update/OrganizationUpdateWorkflow.ts
  - services/iam/src/workflows/organization-update/scripts/MemberRoleChangeScript.ts
  - services/iam/src/services/RolePermissionPolicy.ts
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

### BR-mc01 — Changing a role requires permission to manage members and a different initiator

An assignment resolved before a concurrent closure must still satisfy BR-rb07 at the write.

`memberRoleChange` must require a verified subject with `org.members:write` in the command's
organization. The verified actor must not be the same as the target `userId`: a user cannot promote,
demote or reassign their own role in either `org` or a project domain, including an operator. The
rejection must happen before the details of the target role are read.

#### SC-mc11 — An administrator changes another member's role

An org admin changes the project role of another user in their organization. Authorization and the
self-modification ban pass, after which the workflow checks the target and the role.

#### SC-mc12 — Self-promotion

An actor with management rights tries to change their own role in either domain. IAM rejects the
position before reading the previous role for audit or looking up the target role. An owner or an\noperator encounters the same restriction. No change or event occurs.

### BR-mc02 — The owner's organization role and the last system org admin are protected

IAM must reject attempts to change the owner's `org` role. Ownership transfer preserves both
parties' assignments. Demoting the only remaining system org admin must fail even under concurrent
changes. Another authorized actor can change the owner's project assignment and can demote the last
project admin.

#### SC-mc13 — Attempt to demote the owner

Another administrator changes the owner's org role from `admin` to `member`. The workflow returns
`CANNOT_CHANGE_OWNER_ROLE`; ownership and the role stay the same.

#### SC-mc14 — Demoting the last system org admin

In an isolated organization with a missing owner, the target is the last system org admin. IAM
rejects an attempt to assign them `member` and preserves their system `admin` assignment in `org`.

#### SC-mc15 — Demoting the only project admin

Another authorized administrator assigns `viewer` to the only project admin. The command succeeds.
Ownership and organization-level assignments are unaffected.

#### SC-mc21 — Another administrator changes the owner's project role

An administrator with delegation rights demotes the owner's only project admin assignment to
`viewer`. The project assignment retains its ID. Ownership and the system `admin` assignment in
`org` remain unchanged.

### BR-mc03 — The current and target roles must belong to the same domain and tenant

The target user must be a member of the specified organization and have exactly one existing
assignment in `domain`. The new role must exist by name in the same organization and domain. A
missing current assignment must return `MEMBER_NOT_FOUND`, a missing target role `ROLE_NOT_FOUND`; a
role with the same name from another tenant or domain must not be used.

#### SC-mc16 — The target role is in another project

The `manager` role exists in another project domain but is missing in the command's domain. The
payload contains `ROLE_NOT_FOUND`; the previous assignment and access are not changed.

#### SC-mc17 — The user has no access to the domain

The user is a member of the organization but has no role in the selected project. The command
returns `MEMBER_NOT_FOUND` and does not create a new assignment. The first grant requires
`GRANT_ACCESS`.

### BR-mc04 — A role change preserves assignment identity

Selecting the current role must return the original assignment ID even when no write occurs.

The workflow must, in a single atomic operation, replace the role and effective access while
retaining the assignment ID for the same organization, user and domain. The user's roles in other
domains and their organization membership must not change. Assigning the already current role must
end as a successful no-op without changing `grantedAt` and without a duplicate assignment.

#### SC-mc18 — Viewer promoted to manager

After the commit, the project domain has one `manager` assignment, the `viewer` access is gone, and
the new permissions apply immediately. The user's org role is not changed.

#### SC-mc19 — Failure between revoking and applying access

The previous access is prepared for revocation, but applying the new one fails. The whole operation
is rolled back; the user keeps the previous role and the previous access.

#### SC-f6js — The current role is selected again

A caller with member management permission selects another eligible member's current role. Even if
the caller could not delegate that role anew, the command returns a successful no-op, keeps the
previous assignment ID, `grantedAt` and `grantedBy` and produces no write, event or invalidation.

### BR-y5ne — The new role cannot exceed the initiator's privileges

Every effective permission of the new role must be available to the initiator in the same
organization and domain with the same or a higher action level. `org.members:write` must not by
itself allow promoting another user to org admin or project admin. The organization owner may use only the documented bypass rules. The check must take the live policies into
account before the current assignment is revoked.

#### SC-y5ne — A member manager does not promote another user to admin

The initiator can change members' roles but lacks one of the permissions of the `admin` role. An
attempt to promote another user returns `FORBIDDEN`; the target's current role, `grantedAt` and
applied access are kept.

### BR-mc05 — The payload reflects the final assignment

A successful position must identify the assignment and return the readable member with the exact
`userId`, `organizationId`, `domain` and the new role name. It must have no errors. Any invariant
violation must return `member: null` without changing access. An unexpected database error must
escape the durable step, and repeating the same execution must return the single stored result.

#### SC-mc20 — Successful response after the commit

The assignment and applied access are committed. The payload returns the new role, and an immediate
authorization check observes exactly its permissions.
