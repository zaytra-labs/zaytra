---
id: "566r"
type: feature
title: "`memberAccessRemove` organization update operation"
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
  - services/iam/src/workflows/organization-update/dto/MemberAccessRemoveDto.ts
  - services/iam/src/resolvers/admin/OrganizationMutationResolver.ts
  - services/iam/src/workflows/organization-update/OrganizationUpdateWorkflow.ts
  - services/iam/src/workflows/organization-update/scripts/MemberAccessRemoveScript.ts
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

### BR-ma01 — Revoking domain access requires an administrative permission and a different initiator

`memberAccessRemove` must require a verified subject with `org.members:admin` in the command's
organization. The initiator must not be the same as the target `userId`: a user cannot revoke their
own org or project access even as an operator. IAM must reject self-revocation before
reading the target assignment.

#### SC-ma11 — An administrator revokes another member's access

An org admin revokes the project access of another member of their organization. Authorization and
the self-modification ban pass, after which the workflow checks the assignment.

#### SC-ma12 — A project admin revokes their own access

A project admin calls the operation for their own user ID and project domain. The position has
`applied: false` and an error. Their role and access are kept.

### BR-ma02 — Only an existing assignment in the exact domain is revoked

A rolled-back closure must leave the original assignment eligible for revocation under BR-rb07.

The target user must be a member of the specified organization and have an assignment in the exact
`domain`. The domain must be `org` or `project:<uuid>` of that organization. A missing assignment,
another organization's project or a mismatched tenant must return a safe `NOT_FOUND` for `domain`
without reading or removing access in another scope.

#### SC-ma13 — Access in another project

The user has a role in project A, and the command specifies project B. The operation returns
`NOT_FOUND`; the role and access in project A are kept.

#### SC-ma14 — The project belongs to another organization

The command combines the organizationId of one tenant with the project domain of another tenant. The
workflow does not reveal the other assignment and does not change any organization.

### BR-ma03 — Revocation protects the owner and the last system org admin

IAM must preserve the owner's organization assignment. Revoking a system `admin` assignment in `org`
must leave at least one other system org admin, even under concurrent revocations. Another
authorized administrator may revoke a project assignment of any level, including the last project
admin, without changing ownership.

#### SC-ma15 — Attempt to remove the owner's org access

An administrator specifies the owner and the `org` domain. The command is rejected; the admin role
and the owner flag are kept.

#### SC-ma16 — The last project admin is removed

The project has one explicitly assigned admin. Another authorized administrator revokes their
project-domain access; the operation succeeds, and the user's org membership is kept.

#### SC-d8lp — The last system org admin keeps access

In an isolated organization with a missing owner, the target holds the last system `admin`
assignment in `org`. Revocation returns a typed conflict and preserves the assignment, membership
and effective permissions. If two such administrators remain, concurrent revocations cannot both
commit.

### BR-ma04 — Removal is limited to one domain and reconciles projections atomically

If closure wins the race, the pending revoke must not modify an assignment after closure.

A successful command must, in a single atomic operation, remove the target assignment and revoke the
corresponding access. Organization membership, the user's roles in other domains and the role
definitions themselves must not change. After the commit, the revoked permissions must no longer
take effect in authorization.

#### SC-ma17 — Access to one of two projects is revoked

The user has roles in project A and project B. After project A is revoked, they lose permissions
only there, keep the project B role and remain a member of the organization.

#### SC-ma18 — Access revocation failure

The assignment is prepared for removal, but revoking the applied access fails. The operation rolls
back both parts, and the previous access remains consistent.

### BR-ma05 — Success and missing access are distinguished

After a full commit the changed position must identify the removed assignment with `applied: true`
and no errors. A new command for a user without an assignment must return `NOT_FOUND` and
`applied: false`. Replaying a completed command must return the stored result. An unexpected storage
error must escape the write boundary.

#### SC-ma19 — Repeating a completed execution

The workflow recovers after a successful transactional step. It returns the previous success with
the original assignment ID without trying to remove the already missing record again.

#### SC-ma20 — A new command after revocation

After a completed revocation, a new semantic command arrives for the same domain. It receives
`NOT_FOUND`, does not affect the user's other roles and does not restore the previous access.
