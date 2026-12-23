---
id: "2z6h"
type: feature
title: "`projectCreate` workflow"
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
related:
  - "[[specs/canonical/services/audit/contract-security-history]]"
  - "[[specs/canonical/shared/command-application-recovery]]"
  - "[[specs/canonical/services/iam/workflow-organization-delete]]"
  - "[[specs/canonical/services/iam/contract-auth-realms]]"
  - "[[specs/canonical/services/iam/workflow-create-roles]]"
depends_on:
  - "[[specs/canonical/services/events/workflow-emit]]"
api:
  - iam.projectCreate
  - Mutation.projectCreate
implementation:
  - services/iam/src/repositories/organization/MembershipRepository.ts
  - services/iam/src/repositories/organization/RoleRepository.ts
  - services/iam/src/workflows/CommandEffects.ts
  - services/media/src/repositories/AssetGroupRepository.ts
  - services/iam/src/services/emitIamEvent.ts
  - packages/workflow-runtime/src/registry/CommandResults.ts
  - services/iam/src/resolvers/admin/organizationContext.ts
  - services/iam/src/resolvers/admin/projectArguments.ts
  - services/iam/src/services/project/projectErrors.ts
  - services/iam/src/repositories/organization/OrganizationRepository.ts
  - services/iam/src/repositories/project/ProjectRepository.ts
  - services/iam/src/casbin/systemRoleGrants.ts
  - services/iam/src/workflows/mutationPolicies.ts
  - services/iam/src/workflows/mutationAuthorization.ts
  - services/iam/src/workflows/project-create/ProjectCreateWorkflow.ts
  - services/iam/src/workflows/project-create/dto/index.ts
  - services/iam/src/workflows/project-create/scripts/ProjectCreateScript.ts
  - services/iam/src/workflows/project-create/scripts/ProjectProvisioningScripts.ts
  - services/iam/src/services/project/projectLifecycleEvents.ts
  - services/iam/src/resolvers/admin/ProjectMutationResolver.ts
  - packages/rbac/src/registry.ts
  - services/iam/src/authorization/operationAccess.ts
  - services/iam/src/repositories/authorization/AuthorizationStateReader.ts
  - services/iam/src/repositories/authorization/lockAuthorizationFacts.ts
  - services/iam/src/services/commandAuthorization.ts
includes:
  - spec: "rbac"
    ref: "[[specs/canonical/services/iam/contract-rbac]]"
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
  - spec: "t9b6"
    ref: "[[specs/canonical/shared/tenant-isolation]]"
tags:
  - workflow
  - dbos
  - project
  - provisioning
---

## Requirements

### BR-b3u7 — Validate the organization identifier and authenticated actor

The command must reject an invalid global organization ID with `INVALID_ID` on
`input.organizationId` and require verified Admin claims before starting the workflow.

#### SC-r2d8 — Invalid organization ID

A corrupted identifier or an ID of another entity produces a field error and a null project. No
project, access or event is created.

#### SC-k9f4 — Unauthenticated command

A public session without verified Admin claims submits valid input. The command returns
`UNAUTHENTICATED` and starts no workflow.

### BR-c7m2 — Creation requires a ready organization and current membership

The verified actor must have `org.projects:write` in the selected organization. The organization
must exist, be ready and have the actor as a member at the initial project and access commit. These
checks must serialize with parent deletion and membership removal. The command must use only
organization permissions, even if the actor has a project selected.

#### SC-r9c7 — Creation with a selected project

A member with organization permission to create projects also has a role on a selected project.
Creation uses the organization context without the selected project or its project permissions.

#### SC-a4k7 — Missing permission

A member without write permission attempts creation. No project or access is created.

#### SC-f1q8 — Inaccessible organization

An administrator without membership or a creator whose membership has been removed attempts
creation. No role, assignment or project is committed.

#### SC-y8p2 — Inconsistent tenant context

The organization in the command differs from the verified one. The command returns `NOT_FOUND` for
`organizationId` before any change, as it does for a missing organization, and reveals no data about
the other organization.

### BR-p4v8 — Validate identity before the first write

`name` must contain 3 to 63 characters matching `^[a-z0-9]+(-[a-z0-9]+)*$`. `displayName` must
contain 1 to 255 characters after trimming. The only other creation options are `organizationId` and
the optional status `ACTIVE` or `INACTIVE`.

#### SC-e8n2 — Minimal input

The actor supplies an organization and both names. The project is created active and its display
name is trimmed.

#### SC-q5w9 — Invalid identity

An invalid slug or whitespace-only display name yields a validation error on the offending input
field. No tenant is created.

### BR-n6q3 — A non-deleted project name is globally unique

Both active and inactive projects must reserve their name across all organizations until deletion. A
collision must return `DUPLICATE_VALUE` on `input.name` without identifying the other project.

#### SC-r7c3 — Repeating a taken name

A different command tries to reuse an inactive project's slug. The attempt fails and the existing
identity remains unchanged.

#### SC-h2v6 — Concurrent claim of a name

Two organizations submit the same available name at once. One project commits with its complete
access domain and the other request receives a duplicate-name error.

### BR-t8k5 — Commit the project and its initial access in one transaction

Creation must reserve a project slot with initial access under the local policy lock.

IAM must allocate a stable project ID, store its identity and parent, create the catalog's project
system roles and assign the creator the administrator role in that domain in one atomic change. The
caller must not choose the initial roles.

#### SC-u2m6 — Complete initial access

The committed project has one matching set of system roles and a single administrator assignment for
the creator. Its parent membership is unchanged.

#### SC-d9p4 — Server defaults

The creator omits status. IAM records an active project with both timestamps and no deletion mark.

### BR-q7d4 — Access failures roll back the entire creation

Rollback must leave no reservation.

A failure before commit must leave no project, roles, assignments, reserved slug or event.

#### SC-b5n7 — Assignment failure

An error prevents the creator's administrator assignment after roles have been prepared. The entire
change rolls back and the name remains available.

### BR-w2f9 — Project creation provisions the Media library

Confirmed cancellation must release the pending slot once.

Purging a project must serialize with every way of creating its Media group, including uploads and
CDN settings. An operation that arrives after closure must leave the group absent.

After committing the project and access together, IAM must call `media.provisionProjectAssetGroup`
with the allocated project ID, organization ID and actor ID. Media accepts this command and
`media.removeProjectAssetGroup` from IAM. The workflow must verify the returned project owner before
publishing `projectCreated` or returning success.

The project ID used for provisioning must identify its original organization throughout the Media
lifecycle, including cleanup after closure.

#### SC-f3h8 — Provisioning access and Media

Before the first upload, a created project has its initial roles, an administrator assignment and
one asset group owned by the project's internal ID.

#### SC-a9m3 — Retry with an existing Media asset group

Media returns an existing group for the allocated project ID. The workflow accepts the matching
owner and completes creation without allocating another group.

#### SC-v9c4 — Media provisioning fails

Media rejects creation. IAM compensates the project and its access together. The failed project is
unavailable, its name can be claimed again and no creation event is published.

#### SC-h7q2 — Media confirmation races a reversible cutoff

A project is already reserved when its parent enters recovery. Matching Media confirmation allows
the admitted creation to settle behind the cutoff. The user gains no access. Mismatched ownership or
irrecoverable failure follows compensation and removes the possible group first.

#### SC-pc14 — A late upload follows project closure

IAM removes the group without a provision ID. Repeated removal succeeds and a delayed provisioning
request cannot recreate the group. This holds both with and without a previous provisioning record.

Media closes the project while a previously accepted upload is waiting. The upload resumes after
closure. Neither the file nor a new project asset group is created.

#### SC-pg47 — An incomplete provision retry

A second request to provision an existing project omits the verified organization. Media rejects the
request and preserves the original owner binding.

### BR-v8m5 — The project remains private until Media confirms ownership

Confirmation must convert the reservation without increasing usage.

The initial transaction must reserve the slug and create the access domain. Until IAM confirms the
Media group for this project in a live organization, it must exclude the project from lookups,
authorization, profile changes, direct deletion and ordinary changes to project roles and
assignments. Removing a member from the organization must still revoke all their assignments,
including those in a pending project. Confirmation must make the project available under its
requested status and invalidate cached misses and lists. Creation compensation must only close a
project still awaiting confirmation.

#### SC-p8m7 — A concurrent request arrives before confirmation

Media has not finished creating the group. Even the owner cannot select the project, resolve its
identity, use its permissions or delete it. A competing creation with the same slug returns
`DUPLICATE_VALUE`. After confirmation the owner can select and edit the original project.

### BR-pc01 — Removing the creator after the initial commit cannot restore access

If organization membership is removed after the project and initial access commit, IAM must preserve
the revocation. In a live organization IAM must finish the pending operation as a service after
verifying Media ownership, without recreating the membership or assignment. It must publish one
creation event and apply current read permissions to the response. A pending parent must preserve
admitted work without restoring ordinary access. An irreversible purge must drain outstanding group
operations before final removal. Failed provisioning must follow BR-w2f9.

#### SC-pc12 — Membership disappears while Media is preparing the group

The project creator is removed from the organization after the initial transaction. Media confirms
the correct owner. The project becomes ready, one creation event is published and the creator has
neither membership nor an assignment. The response to the creator, first or repeated, contains
`project: null` and no user errors.

#### SC-pc13 — Parent cutoff during preparation

The creator loses membership and the organization enters recovery while provisioning is in progress.
Confirmation can complete under the admitted command without recreating a grant. Failure releases
the pending reservation once. Purge cannot leave a late group behind.

### BR-j3d6 — The payload identifies the ready project

On success the payload must return the created project's canonical identity and empty `userErrors`
under the applicable read policy.

#### SC-b8t7 — Returning the created project

The creator queries the project and its parent immediately. Both IDs match the creation result.

### BR-m9x4 — Publish creation after the commit

IAM must publish one `projectCreated` with the project ID, organization ID, name, display name and
creation audit after local success. The event must identify the actor and project.

#### SC-g5s3 — Lifecycle event of a ready project

Audit receives the IAM creation event. Its target is the new project whose roles already exist.

### BR-a8n5 — Publication failure preserves committed state

A resumed workflow must retry the outstanding publication without repeating the committed creation
or compensating the confirmed Media group.

#### SC-j6w2 — Temporary publishing failure

Events is temporarily unavailable after commit. Recovery publishes the creation once for the same ID
and leaves the original role assignments intact.

#### SC-u7k1 — Unrecoverable publishing failure

Publication exhausts its retries. The failed workflow remains observable, with a single complete
project and its access still present.

### BR-r3x7 — Downstream delivery is independent

After Events has accepted the event, a consumer failure must not undo the project.

#### SC-v4k1 — Success before consumer completion

The create command succeeds while Audit delivery is pending.

#### SC-n8h5 — Failed consumer delivery

A failed consumer can retry independently. The project remains available.

### BR-v6b2 — Retries preserve creation identity

Recovery must reuse the same reservation and provision identity.

For a verified repeat of the same project creation, the broker must preserve the original outcome
under BR-rb06 even if the initiator has since lost write permission. A fresh command requires
current authority.

Retries of a command in the same five-second window must reuse the durable result. Selecting or
leaving a project in the same organization must not change creation identity or bypass the
organization permission check.

#### SC-p7l4 — Retry in the same window

The same actor repeats the command after selecting the new project. Both payloads identify one
project, one set of roles, one administrator assignment and one creation event.

#### SC-z6r8 — Retry after the window

A later independent request for the same reserved name returns a duplicate-name error.

### BR-k4r6 — Command identity uses normalized input

Actor, organization, operation, normalized identity, status and the trusted request time window must
determine the command identity.

#### SC-m8d3 — Equivalent optional fields

An omitted status and explicit active status give the same command identity for otherwise equivalent
requests within a window.

#### SC-q2f7 — Changed content

A different name in the same window creates a separate project.

### BR-c5t9 — Limit creation audit data

The creation audit must identify the project and show its slug and status while omitting the display
name value.

#### SC-z4h6 — Audit sanitization

The audit event records a display name change with the value omitted. No profile data is copied into
the audit.
