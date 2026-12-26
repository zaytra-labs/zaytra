---
id: "4nvt"
type: feature
title: "`memberInvite` organization update operation"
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
implementation:
  - services/iam/src/repositories/organization/capacity.ts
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
  - services/iam/src/workflows/organization-update/dto/MemberInviteDto.ts
  - services/iam/src/resolvers/admin/OrganizationMutationResolver.ts
  - services/iam/src/workflows/organization-update/OrganizationUpdateWorkflow.ts
  - services/iam/src/workflows/organization-update/scripts/MemberInviteScript.ts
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

### BR-mi01 — Inviting requires permission to manage organization members

An invitation must apply BR-rb07 to both the new membership and its first assignment.

`memberInvite` must require a verified subject with `org.members:write` in the organization from the
command. `invitedBy` must be determined by the verified actor and must not be accepted from the
client as a trusted value. A project admin without an organization-level permission cannot invite
members, even if the assignment relates only to their project.

#### SC-mi11 — An org admin invites a member

An administrator with `org.members:write` invites a user to their organization. The verified actor
is recorded as the initiator of the invitation, and the workflow continues.

#### SC-mi12 — A project admin without org access

The administrator of a single project tries to invite a user through the organization workflow. The
command returns `FORBIDDEN`; no membership or assignments are created.

### BR-mi02 — Invitations require an active platform account with a verified current email

Trim the address and compare it in lowercase. Before submitting an invitation, the interface must
explain the account and verification requirements. IAM must check that the recipient is an active
platform user with that verified address and repeat the check under lock in the transaction that
grants membership and roles. A missing, changed, blocked, unverified or application-only account
must return `USER_NOT_FOUND` for `email` without registration, delivery, membership or assignments.
The message must explain the active account and verified email requirements uniformly without
revealing whether an account exists. An owner creating their own organization does not require an
invitation.

#### SC-mi13 — Email found case-insensitively

An active platform user has verified the email `User@example.com`, and the command contains
`user@example.com`. The workflow finds the same user and continues the invitation.

#### SC-mi14 — The user is not registered yet

IAM has no platform user with the given email. The payload contains `member: null` and
`USER_NOT_FOUND`, and there is no organization membership or roles. An unverified user receives
the same account and email verification guidance.

#### SC-7zrd — Eligibility changes during an invitation

The recipient changes email, becomes blocked or loses verification after lookup and before the
grant. The workflow returns `USER_NOT_FOUND` on `email`. No membership or role is added.

### BR-mi03 — All role assignments are checked before membership is created

The `roles` list must be nonempty and contain each domain at most once. Duplicate domains must fail
even if the role names match. The domain must be `org` or `project:<uuid>` of an existing project of
the same organization. Each role must exist under the given name in the exact organization and
domain. A role of another domain, another organization's or a non-existent project, and an unknown
role must return a safe error, including `ROLE_NOT_FOUND`, before the first write.

#### SC-mi15 — Simultaneous org and project access

The command assigns `member` in `org` and `manager` in a project domain belonging to the
organization. Both roles are looked up beforehand, after which the invitation is applied as a single
operation.

#### SC-mi16 — A role of a non-existent project

The command contains a valid org role and `viewer` for a non-existent `project:<uuid>`. The whole
command is rejected; not even the org membership and the first role are created.

#### SC-mi17 — Two different roles in one domain

The list tries to assign `viewer` and `manager` in the same project domain. The workflow returns a
validation error. Repeating the same role twice in one domain also fails.

### BR-z8qy — An invitation cannot grant privileges beyond the initiator's

For each assignment, the initiator must have all effective permissions of the target role in the
same organization and domain with the same or a higher action level. Having `org.members:write` must
not by itself allow inviting with the `admin` org role or project role. The owner may use only the
documented bypass rules. All assignments must be checked as a single set before membership is
created.

#### SC-z8qy — A manager does not invite a new administrator

The initiator has `org.members:write` but lacks one of the permissions of the target `admin` org
role. The invitation returns `FORBIDDEN`; the user does not become a member and does not receive any
of the other valid roles from the command.

#### SC-n4ub — One of several roles is not allowed

The first role of the command does not exceed the initiator's privileges, but the second project
role contains an action unavailable to them. The whole command is rejected before the membership and
the first assignment are written.

### BR-mi04 — Membership and all assignments are committed atomically

Each new membership must consume one `iam.members` seat in the same commit as all assignments. The
organization must serialize invitations and grouped invitations against the installed policy. A
failed group must leave all seats, memberships and assignments unchanged.

An invitation that loses a race with organization closure must create neither membership nor
assignments.

A successful invitation must create one organization membership with `isOwner: false` and, for each
domain, one assignment that is immediately applied in access checks. `grantedBy` and `invitedBy`
must contain the verified initiator. All changes of one command must be committed atomically and
must not leave a partially invited user.

#### SC-mi18 — Successful invitation into two domains

After the commit, the user is a non-owner member of the organization, has exactly one assignment in
`org` and in the project domain, and immediately passes permission checks for both roles.

#### SC-mi19 — Failure applying the second assignment

The membership, the org role and the first assignment are prepared, but applying the project role
fails. The operation rolls back all parts; the user does not appear in any membership list.

#### SC-i4ms — Two invitations compete for the last seat

Two invitations with different role sets compete. One creates a member and all requested roles. The
other reports LIMIT_EXCEEDED and writes nothing. Replaying the successful command consumes no
additional seat.

### BR-mi05 — Re-inviting an existing member is rejected without changing access

A duplicate invitation must consume no seat, even when the organization is already full.

If the platform user is already a member of the organization, a new invitation must return
`USER_ALREADY_MEMBER` for the email and must not add, replace or remove their roles. Use
`GRANT_ACCESS` for an unassigned domain, `CHANGE_ROLE` to replace a role and `REMOVE_ACCESS` to
revoke it. Concurrent invitations of the same user must create at most one membership.

#### SC-mi20 — Re-invitation with the same roles

A new command invites an existing member. It returns `member: null` and `USER_ALREADY_MEMBER`. The
original assignments and their `grantedAt` stay the same. A new invitation after the last revocation
also fails because membership survives.

#### SC-mi21 — Concurrent invitations

Two administrators invite the same email at the same time. Exactly one command creates the
membership and the full set of roles; the second receives a typed conflict and does not overwrite
the access of the winning command.

### BR-mi06 — The payload represents a fully invited member

After success, the position must identify the membership and return the `Member` for the first
assignment in input order when readable, with no errors. All other assignments of the command must
already be committed. A validation, authorization or business invariant error must return
`member: null`. An unexpected storage error must not be masked by a successful domain result.

#### SC-mi22 — Result of a multi-domain invitation

The `org:member` assignment is passed first, a project role second. The payload returns the member
with the `member` role, and reading the project membership confirms the second assignment before the
successful response is received.
