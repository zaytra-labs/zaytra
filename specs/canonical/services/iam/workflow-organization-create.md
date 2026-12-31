---
id: "1qeu"
type: feature
title: "`organizationCreate` workflow"
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
related:
  - "[[specs/canonical/shared/soc2-ready/s05-authentication]]"
  - "[[specs/canonical/services/operations/contract-instance-settings]]"
  - "[[specs/canonical/services/iam/workflow-user-update-profile]]"
  - "[[specs/canonical/services/iam/contract-admin-oauth]]"
  - "[[specs/canonical/services/iam/contract-live-authorization]]"
  - "[[specs/canonical/services/iam/workflow-create-roles]]"
related_adrs:
  - "[[specs/docs/adrs/iam-authentication-storage]]"
api:
  - Mutation.organizationCreate
implementation:
  - services/iam/src/repositories/organization/instance.ts
  - services/iam/src/authorization/organizationInput.ts
  - services/iam/src/kernel/types.ts
  - services/iam/src/runtime-declaration.ts
  - e2e/tests/platform/account-workflows.spec.ts
  - services/iam/src/__tests__/mutation-recovery.test.ts
  - services/iam/src/api/graphql-admin/resolvers/index.ts
  - services/iam/src/repositories/organization/MembershipRepository.ts
  - services/iam/src/repositories/organization/RoleRepository.ts
  - services/iam/src/resolvers/admin/organizationGlobalId.ts
  - services/iam/src/workflows/CommandEffects.ts
  - services/media/src/repositories/AssetGroupRepository.ts
  - packages/workflow-runtime/src/registry/CommandResults.ts
  - services/iam/src/workflows/organization-create/dto/OrganizationCreateWorkflowInput.ts
  - services/iam/src/workflows/organization-create/dto/OrganizationCreateDto.ts
  - services/iam/src/repositories/models/authorization.ts
  - services/iam/src/casbin/systemRoleGrants.ts
  - services/iam/src/resolvers/admin/OrganizationMutationResolver.ts
  - services/iam/src/workflows/organization-create/scripts/OrganizationCreateScript.ts
  - services/iam/src/workflows/organization-create/scripts/OrganizationProvisioning.ts
  - services/iam/src/repositories/organization/capacity.ts
  - services/iam/src/workflows/organization-create/OrganizationCreateWorkflow.ts
  - services/iam/src/workflows/organization-create/scripts/OrganizationFinishProvisioningScript.ts
  - services/iam/src/workflows/organization-create/scripts/OrganizationCreateCompensateScript.ts
  - services/iam/src/repositories/organization/OrganizationRepository.ts
  - services/iam/src/repositories/organization/organizationReadiness.ts
  - packages/rbac/src/registry.ts
  - services/iam/src/repositories/user/UserRepository.ts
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

### BR-oc01 — Only a verified user can create an organization

Admission must use the installed registration mode under the same lock as instance capacity. `OPEN`
allows ordinary registration and valid invitations. `INVITE_ONLY` must reject creation without an
accepted invitation, and `CLOSED` or maintenance must deny both paths. A rejection must consume no
resources. Already committed work may finish.

Verified invitation acceptance must use the same account path as self-service.

The creator must have an active platform account. This check is independent of the email
verification required to receive a membership invitation.

Before allocating an organization ID, `organizationCreate` must use verified account authorization
at instance scope. The workflow must take the subject only from this context. A command without an
authenticated platform user must return `UNAUTHORIZED`, must not allocate an organization and must
not create external resources. The client must not be able to pass the owner ID, `grantedBy` or any
other trusted subject attribute.

#### SC-oc11 — An authenticated user creates an organization

A verified platform user calls `organizationCreate(input: ...)` with a valid `name` and
`displayName`. This is the user's first organization. The workflow takes the owner and the initiator
of the role assignment from the verified subject. No tenant is selected or invented. Provisioning
uses only the newly allocated organization ID. A creator with a mixed-case platform ID receives the
ownership assignment under that exact ID.

#### SC-oc12 — Anonymous creation

A request without a verified user receives `organization: null` and `UNAUTHORIZED`. No state for
this command appears in IAM or Media.

### BR-oc02 — The organization identifier and names are validated before the write

A cancelled name must become available only after confirmed compensation.

`name` must be a globally unique URL identifier from 3 to 64 characters long, consisting only of
lowercase Latin letters, digits and hyphens; a leading or trailing hyphen is not allowed. The name
must not be reused after the organization is soft-deleted. `displayName`, after surrounding
whitespace is removed, must contain from 1 to 256 characters. The organization ID must be a UUID
allocated by a durable step exactly once for the given execution.

#### SC-oc13 — Valid names

The command contains `name: acme-42` and a non-empty `displayName`. The created organization
receives a stable UUID and the normalized `displayName`.

#### SC-oc14 — Invalid slug

The command contains a space, an uppercase letter or a leading or trailing hyphen in `name`. The
result contains a validation error with the path `name`, and there is no organization, roles or
Media asset group.

#### SC-oc15 — Name already taken

An organization with this `name` already exists. The new command returns `organization: null` and
`ORGANIZATION_CREATE_FAILED` without changing the existing organization and its access.

#### SC-v8jd — Concurrent creation with the same name

Two users create an organization with the same free `name` at the same time. The uniqueness
constraint allows only one complete IAM transaction to commit; the losing execution receives a
conflict and does not create a membership, roles, policies or a Media asset group.

#### SC-x3kn — The name of a deleted organization stays taken

An organization with the requested `name` was soft-deleted. The new command receives the same
conflict as for an active organization; the previous record is not restored, and no new tenant or
Media asset group is created.

### BR-oc03 — The base state of the organization is created atomically

The initial owner membership must account for one seat at activation. An owner invitation before
provisioning must not consume a seat.

The transaction must reserve instance and creator capacity including pending organizations.

Only initialization may install the owner, catalog and initial grant while the organization is
pending.

A single transactional operation must create the organization, all current system roles of the `org`
domain with access from the current registry, the creator's membership with `isOwner: true` and the
effective `admin` system role assignment to the creator. The `admin` system role must be recorded
with `grantedBy` equal to the verified creator. A partially created organization must not be
observable.

The local authorization check must precede capacity admission. A missing instance policy must be
fetched outside the transaction without falling back to defaults.

#### SC-oc30 — Instance policy unavailable

A transient failure to load a missing instance policy keeps the original workflow retryable.
Recovery uses the same identity and current committed settings before reserving any slots.

#### SC-oc16 — A fully created organization

After Media confirmation and the readiness commit, the organization contains the `admin` and
`member` system roles with their normative permissions, a single initial owner member and one
organization-level `admin` assignment for that member. The creator's access checks use these
policies immediately.

#### SC-oc17 — Failure while establishing the initial permissions

The organization and roles are prepared inside the transaction, but applying the initial access
fails. The whole operation rolls back. No organization, membership, roles, assignments or access
remain.

### BR-oc04 — The Media asset group is a mandatory part of creation

The provisioning flag must agree with the lifecycle state. Only active rows have a cleared flag and
cancelled rows must be closed.

Readiness must install a valid IAM snapshot together with activation after Operations assignment and
Media confirmation. Delayed assignment must keep the organization private.

Once Media has closed the owner, delayed creation and upload requests must not recreate its asset
group.

After the IAM state is committed, the workflow must create exactly one asset group in Media with
`ownerType: organization` and `ownerId` equal to the ID of the new organization. Media success must
be confirmed by the absence of `userErrors` and a matching `ownerId`; only after that can the
creation be considered complete.

Until Media confirms the group and IAM commits readiness, IAM must reserve the organization name and
hide the organization from ordinary reads, lists, counts and membership lookups. IAM must not issue
an Admin context for it or accept ordinary changes, including deletion, access management,
application creation and project creation. Only the creating workflow may confirm or compensate the
pending organization. Subsequent reads must reflect confirmation.

#### SC-oc25 — Organization visibility while Media is pending

While the Media call is pending, the creator cannot look up the organization, see it in a page or
its total count, or select it as an Admin tenant. Another command using the same name receives
`ORGANIZATION_CREATE_FAILED`. Once Media succeeds and readiness commits, the same owner can read the
organization and resolve its Admin context without a new login.

#### SC-oc26 — Compensation only closes a pending organization

An ordinary deletion cannot close an organization awaiting Media. Compensation after a failed
attempt closes the pending organization and releases its name after confirmed cleanup. A late
compensation cannot close an organization whose readiness has already committed. Closing a pending
organization also closes its application realms and revokes their sessions in the same transaction.

#### SC-oc24 — Project creation while the parent is being provisioned

The creator attempts to add a project before the organization's Media group is ready. Creation fails
without a project record. If compensation follows, no project can outlive the failed organization.

#### SC-oc18 — Asset group created

The IAM transaction is committed, and Media confirms the asset group for the same organization ID.
The workflow completes the creation and returns the organization.

#### SC-oc19 — Invalid Media response

Media returns an error or an asset group of a different owner. The workflow does not return a
successful payload and does not leave the organization without an asset group belonging to it.
Cleanup may remove only a resource created with the idempotency identity of this workflow and the
expected owner; another owner's asset group from the corrupted response is not changed.

#### SC-og47 — Confirm the organization as the Media owner

Provisioning an organization group binds it to the same organization ID. A contradictory
organization ID cannot create a group or reuse an existing one.

### BR-oc05 — A failed provision compensates the local creation

If the initial member policy cannot admit the owner, IAM must reject activation and compensate the
provision before making the handle or the reserved organization slots available again.

Cancellation must fence setup and confirm both Operations and Media cleanup before releasing both
reservations.

A transient internal error while creating the Media asset group must be retried by the durable step.
If the mandatory external resource is not created after the allowed retries, or Media finally
rejects the command, the workflow must compensate the IAM transaction: a soft delete of the created
organization and its related applications must make it unavailable. A successful provision must
record the compensation boundary, after which the organization is not deleted by this execution.

#### SC-oc27 — Initial assignment rejected

Operations durably rejects an unpublished, incomplete or over-ceiling profile before assigning it.
IAM records cancellation and confirms both cleanup operations, including the absence of an
assignment. The handle and slots are available again. A repeated cancellation for this provision
succeeds. A delayed provision cannot recreate an assignment.

#### SC-oc29 — Retry a cancelled invitation

A verified recipient accepts an invitation. Provisioning is cancelled. Only the invitation held by
this provision becomes available for a new command, in the same commit that releases the handle. Its
original expiry still applies. Replaying the cancelled command cannot consume or release it again.

#### SC-oc28 — Assignment acknowledgement lost

Operations commits an assignment and the response is lost. The organization stays hidden and
reserved. The same provision recovers its saved assignment, including after a failure while IAM
records it. Media setup starts only after the local receipt commits.

#### SC-oc20 — Transient Media failure

The first Media attempts end with `INTERNAL_ERROR`, and a subsequent one creates the asset group.
The retry uses the same organization ID, the local organization is not created again, and the result
is successful.

#### SC-oc21 — Final Media rejection

Media finally does not create the asset group. The compensation makes the local organization and its
applications unavailable, and the execution keeps the original error instead of a successful
business result.

#### SC-i4oc — Owner cannot fit

An initial profile permits zero members. No activation event is emitted. Cancellation releases the
provisional membership, handle and both organization reservations exactly once.

### BR-oc06 — The result and command retries do not create duplicates

Recovery must reuse the provision ID and saved assignment without regressing installed terms.

A successful payload must contain the fully created organization and an empty `userErrors`. An
expected business error must return `organization: null`. Repeating the same execution must return
the stored result with the same ID and must not create a second organization, a repeated membership,
assignments, policies or a Media asset group. A new semantic command from the same user with another
free `name` must create a separate organization.

Creation may supply a stable client key. Without a key, creation must use a 5,000 millisecond
admission window. A supplied key must contain 1 to 200 characters after trimming. An invalid key
must fail before admission.

#### SC-oc22 — Resuming after the IAM commit

The process stops after the IAM transaction and resumes before the Media provision. It uses the
previous ID, does not duplicate local records and creates one asset group.

#### SC-oc23 — The user creates a second organization

The same user sends a new command with another free `name`. It receives a new ID and does not change
the first organization.
