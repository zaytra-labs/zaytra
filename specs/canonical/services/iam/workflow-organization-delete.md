---
id: "3xp8"
type: feature
title: "`organizationDelete` workflow"
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
related:
  - "[[specs/canonical/services/audit/contract-security-history]]"
  - "[[specs/canonical/services/iam/contract-deletion-recovery]]"
  - "[[specs/canonical/services/iam/contract-auth-realms]]"
  - "[[specs/canonical/services/iam/contract-organization-members]]"
api:
  - Mutation.organizationDelete
implementation:
  - services/iam/src/services/lifecycle/commands.ts
  - services/iam/src/resolvers/admin/deletion.ts
  - services/iam/src/services/lifecycle/transitions.ts
  - services/iam/src/services/lifecycle/purge.ts
  - services/iam/src/workflows/lifecycle/PurgeTenantWorkflow.ts
  - services/iam/src/workflows/lifecycle/LifecycleWorkflow.ts
  - services/iam/src/api/graphql-admin/resolvers/index.ts
  - services/iam/src/repositories/organization/MembershipRepository.ts
  - services/iam/src/resolvers/admin/organizationGlobalId.ts
  - services/iam/src/workflows/CommandEffects.ts
  - services/iam/src/services/emitIamEvent.ts
  - packages/workflow-runtime/src/registry/CommandResults.ts
  - services/iam/src/resolvers/admin/organizationContext.ts
  - services/iam/src/repositories/project/ProjectRepository.ts
  - services/iam/src/resolvers/admin/OrganizationMutationResolver.ts
  - services/iam/src/workflows/mutationPolicies.ts
  - services/iam/src/workflows/mutationAuthorization.ts
  - services/iam/src/workflows/organization-delete/OrganizationDeleteWorkflow.ts
  - services/iam/src/services/project/projectLifecycleEvents.ts
  - services/iam/src/services/project/projectMedia.ts
  - services/iam/src/repositories/organization/OrganizationRepository.ts
  - services/iam/src/authorization/operationAccess.ts
  - services/iam/src/repositories/authorization/AuthorizationStateReader.ts
  - services/iam/src/repositories/authorization/lockAuthorizationFacts.ts
  - services/iam/src/services/commandAuthorization.ts
includes:
  - spec: "rbac"
    ref: "[[specs/canonical/services/iam/contract-rbac]]"
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---

## Requirements

### BR-od01 — Authority to request organization deletion

A tenant `organizationDelete` must require a verified active platform identity, a matching tenant
context, `org.profile:admin` and current owner membership. IAM must also accept an instance Owner
through the separate Ops command. Both paths must verify authority before the first change. A tenant
administrator without ownership and an instance Admin must be unable to request deletion. The
organization page must offer the transfer and the deletion only to the owner, and must explain that
an owner with an unverified address cannot delete the organization.

#### SC-od11 — The verified owner requests deletion

The current owner supplies the exact handle and a durable command key for their organization. IAM
verifies ownership and records a pending request. An instance Owner can make the same request
through Ops without a tenant role.

#### SC-od12 — The administrator is not the owner

An administrator without ownership, or an owner with an unverified address, attempts deletion. The
request fails with `FORBIDDEN`. No tenant state, Media resource or lifecycle event changes. The page
of the administrator has no such action. The page of the unverified owner shows it disabled, with
the reason.

#### SC-od13 — Cross-tenant attempt

A user who works in one organization passes the ID of another one. The command returns `NOT_FOUND`
for `organizationId` before any write and does not reveal the members or Media resources of the
other tenant.

### BR-od02 — Target confirmation and command identity

The target must be an Organization global ID. Invalid IDs must yield `INVALID_ID` before submission.
A valid request must include a durable `commandKey` and the exact stored handle. A missing key or
incorrect handle must leave tenant data, Media and publication untouched.

#### SC-od14 — Invalid target or confirmation

A malformed ID is rejected before submission. A verified owner submits a handle with an extra space.
IAM returns `INVALID_HANDLE` and creates no deletion request.

### BR-od03 — Immediate cutoff preserves recoverable state

Only an organization that finished provisioning may enter `PENDING_DELETION`. Cutoff must exclude
the organization, active and inactive projects and Application Realms from ordinary access. New
grants and transfers must observe closure. Committed work may finish. IAM must retain memberships,
roles, applications, Media groups, handle and capacity until purge. The request must commit its
`organization.deletionRequested` publication obligation atomically.

#### SC-od15 — Application access stops at cutoff

An owner requests deletion with active applications. Live use of existing access tokens and new
logins fails immediately. Application and grant records remain available for restoration.

#### SC-od24 — Active and inactive projects share the cutoff

Both projects disappear from selection. Roles, assignments and Media resources remain intact until
the purge. After ordered cleanup each project has a single final deletion event.

#### SC-od16 — Final removal of applications fails

The purge cannot remove an application. Final local removal rolls back, the claim remains
irreversible and access stays closed. Retrying completes the removal without a second release.

#### SC-od17 — Another request is already pending

An authorized operator submits a distinct request for an already pending organization. IAM returns
`ALREADY_PENDING` without changing the generation, cutoff or deadline. Repeating the original key
returns the original receipt.

### BR-od04 — Ordered cleanup begins only after an irreversible claim

After claiming a due request IAM must drain each remaining project group and unlink its external
references in stable project ID order. It must then close organization logos, remove the
organization asset group and unlink remaining `iam/organization/<organizationId>` references. Only
then may IAM remove dependent applications, grants and roles, release instance and ownership
capacity once and publish the final project events followed by `organization.purged`. The
organization handle must stay reserved.

#### SC-od18 — Full external cleanup

A due parent request has two projects. Their direct cleanup completes in ID order, followed by logo
closure, organization group removal and unlinking. Final publication uses each original project
identity exactly once and then records the organization purge.

#### SC-od19 — Local deletion error

An invalid request or a stale claim reaches no cleanup step. The previous resources and reservations
remain unchanged.

#### SC-og48 — A project still has a pending Media receipt

Media has accepted a project closure but still has files to drain. The purge waits between attempts.
It continues in order after the remaining receipt arrives.

### BR-od05 — Recovery resumes the incomplete purge effect

A Media error must leave the organization closed. Recovery must use the original claim and effect
identities, preserve acknowledged steps and finish mandatory publication without a new tenant grant.
The claim must confer no authority on another deletion.

#### SC-od20 — Media temporarily unavailable

The due purge has been claimed. Media cannot remove the organization group. The workflow retries
that step, keeps access closed and completes cleanup once Media recovers.

#### SC-od21 — Failure between the two cleanup steps

The asset group is deleted, but the entity deletion notification has not completed yet. Resuming
after a worker restart continues removing the remaining back-references without repeating the first
step or requiring access to the deleted organization.

### BR-od06 — Pending and terminal receipts

A successful request must return the global `organizationId`, `PENDING_DELETION`, request ID, UTC
cutoff and deadline, lifecycle generation and empty `userErrors`. An expected failure must return a
null target ID and a safe error. A verified replay must use the scoped key and original digest under
BR-rb06, including after selection closes. Final compaction must return `PURGED` without the earlier
payload. New requests must require current authority.

#### SC-od22 — Repeating a completed deletion

The client resubmits the same command after losing its selection and receives the recorded pending
request. After purge the same key returns the terminal outcome. A different handle conflicts. No
replay creates new work.

#### SC-s6ka — Deletion competes with an organization update

An organization edit and a deletion request arrive concurrently. The edit commits before cutoff or
observes the closed organization. Its admitted effects can settle. A new edit cannot reopen the
organization or introduce a new Media reference after cutoff.
