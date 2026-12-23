---
id: "5dkh"
type: feature
title: "`organizationUpdate` workflow"
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
api:
  - Mutation.organizationUpdate
depends_on:
  - "[[specs/canonical/services/events/workflow-emit]]"
related:
  - "[[specs/canonical/services/iam/contract-security-audit]]"
  - "[[specs/canonical/services/iam/contract-deletion-recovery]]"
  - "[[specs/canonical/services/iam/contract-ownership]]"
  - "[[specs/canonical/services/media/workflow-file-hard-delete]]"
  - "[[specs/canonical/shared/command-application-recovery]]"
  - "[[specs/canonical/services/iam/workflow-organization-delete]]"
  - "[[specs/canonical/services/iam/contract-admin-oauth]]"
  - "[[specs/canonical/services/iam/contract-live-authorization]]"
  - "[[specs/canonical/services/iam/contract-auth-realms]]"
implementation:
  - services/iam/src/authorization/organizationInput.ts
  - services/iam/src/workflows/organization-update/scripts/OrganizationUpdateScenario.ts
  - services/iam/src/workflows/organization-update/dto/OrganizationUpdateWorkflowInput.ts
  - services/iam/src/authorization/organizationRole.ts
  - services/iam/src/workflows/organization-update/OrganizationUpdateRecovery.ts
  - services/iam/src/workflows/organization-update/organizationUpdateOutcome.ts
  - services/iam/src/workflows/organization-update/organizationUpdateAudit.ts
  - services/iam/src/workflows/organization-update/organizationUpdateErrors.ts
  - services/iam/src/workflows/organization-update/organizationUpdateTypes.ts
  - services/iam/src/workflows/organization-update/organizationUpdateTransaction.ts
  - services/iam/src/workflows/organization-update/organizationUpdatePlanner.ts
  - services/iam/src/repositories/organization/MembershipRepository.ts
  - services/iam/src/repositories/organization/RoleRepository.ts
  - services/iam/src/resolvers/admin/organizationGlobalId.ts
  # recoverOrganizationUpdate broker action
  - services/iam/src/actions/index.ts
  - packages/workflow-runtime/src/registry/WorkflowRegistry.ts
  - services/iam/src/workflows/IamTransactionalStep.ts
  - services/iam/src/runtime-declaration.ts
  - packages/event-contracts/src/events.ts
  - services/iam/migrations/domains/0700_identity/0702_identity__command_effects.sql
  - services/iam/src/workflows/CacheMutationWorkflows.ts
  - packages/service-runtime/src/workflows/AggregateUpdateWorkflow.ts
  - services/iam/src/resolvers/admin/organizationContext.ts
  - services/media/src/actions/index.ts
  - services/media/src/repositories/FileBackRefRepository.ts
  - services/media/migrations/domains/0200_files/0207_files__logo_attachment.sql
  - packages/broker-contracts/src/actions/media.ts
  - services/iam/src/workflows/organization-update/validateOperation.ts
  - services/iam/src/workflows/organization-update/dto/OrganizationUpdateDto.ts
  - services/iam/src/resolvers/admin/MemberResolver.ts
  - services/iam/src/services/membershipRead.ts
  - services/iam/src/workflows/organization-update/dto/OwnershipTransferDto.ts
  - services/iam/migrations/domains/0700_identity/0701_identity__organization_update_result.sql
  - services/iam/src/repositories/organization/OrganizationUpdateResultRepository.ts
  - services/iam/src/repositories/models/organization-update-result.ts
  - services/iam/src/authorization/organizationUpdateOutcome.ts
  - services/iam/src/api/graphql-admin/schema/organization.graphql
  - services/iam/src/resolvers/admin/OrganizationMutationResolver.ts
  - services/iam/src/workflows/organization-update/OrganizationUpdateWorkflow.ts
  - services/iam/src/workflows/organization-update/LogoAttachments.ts
  - services/iam/src/workflows/organization-update/dto/OrganizationAggregateUpdateDto.ts
  - services/iam/src/workflows/organization-update/scripts/OrganizationUpdateReadScript.ts
  - services/iam/src/workflows/organization-update/scripts/OrganizationUpdateScript.ts
  - services/iam/src/workflows/organization-update/scripts/OwnershipTransferScript.ts
  - services/iam/src/repositories/organization/OrganizationRepository.ts
  - services/iam/src/authorization/operationAccess.ts
  - services/iam/src/authorization/organizationTransitions.ts
  - services/iam/src/repositories/authorization/AuthorizationStateReader.ts
  - services/iam/src/repositories/authorization/lockAuthorizationFacts.ts
  - services/iam/src/services/commandAuthorization.ts
  - services/iam/src/services/organizationCommand.ts
  - services/iam/src/workflows/organization-update/dto/OrganizationUpdateReadResult.ts
  - services/iam/src/workflows/organization-update/scripts/index.ts
includes:
  - spec: "3a4t"
    ref: "[[specs/canonical/services/iam/workflow-role-delete]]"
  - spec: "31nn"
    ref: "[[specs/canonical/services/iam/workflow-role-update]]"
  - spec: "kbat"
    ref: "[[specs/canonical/services/iam/workflow-role-create]]"
  - spec: "omem"
    ref: "[[specs/canonical/services/iam/contract-organization-members]]"
  - spec: "4nvt"
    ref: "[[specs/canonical/services/iam/workflow-member-invite]]"
  - spec: "mag1"
    ref: "[[specs/canonical/services/iam/workflow-member-access-grant]]"
  - spec: "3mt8"
    ref: "[[specs/canonical/services/iam/workflow-member-role-change]]"
  - spec: "566r"
    ref: "[[specs/canonical/services/iam/workflow-member-access-remove]]"
  - spec: "vf14"
    ref: "[[specs/canonical/services/iam/workflow-member-remove]]"
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---

## Requirements

### BR-ou50 — One organization update entry point

IAM must expose only `iam.organizationUpdate` for profile, ownership acceptance, membership and role
changes. The broker must reject removed commands before execution. New grants must use
`GRANT_ACCESS`.

#### SC-ou50 — Removed entry points cannot start work

A caller requests a standalone profile edit, ownership transfer, invitation, removal, role change,
revocation, assignment, role creation, update or deletion. No handler is registered and no workflow
starts.

### BR-ou01 — Authorize each position in one verified organization

`organizationUpdate` must match the verified subject and tenant to the command actor,
`organizationId` and current record. It must authorize each supplied position. Only `fields`
requires `org.profile:write`. Invitations, grants and assignment changes require `org.members:write`
and delegation. Ownership transfer, revocation and removal require `org.members:admin`. Only the
proposed recipient may accept ownership. Role creation and updates must require `org.roles:write`
and delegation for supplied permissions. Role deletion must require `org.roles:admin`. Role-only
requests must not require permission to change the profile. IAM must reject the entire request
before the first Media effect or business write for any denial known at preflight. Denials must
never disclose another tenant's data. A later loss of authority follows BR-ou05 and BR-ou06.

Resolving the owner of an existing Media object cannot substitute for authorization in the current
organization.

#### SC-ou11 — An administrator changes their organization

A member with `org.profile:write` passes the ID of their organization. Authorization passes, and the
workflow applies the valid fields. A non-UUID platform subject can submit the same update. The
organization ID still follows the organization identifier rules.

#### SC-ou12 — Changing another organization

A user passes the ID of an organization of another tenant. The payload contains no organization and
returns the same `NOT_FOUND` for `organizationId` as for a missing organization, and the IAM and
Media state of the other organization is not changed.

#### SC-ou25 — Member operations alone do not require profile access

A manager with sufficient member and delegation rights but no `org.profile:write` grants a role. The
request succeeds. Adding `fields` to a fresh request with another valid grant causes a denial at
`operations.fields` and neither change takes effect.

#### SC-ou27 — An unauthorized removal blocks a new logo

The actor can edit the profile but lacks `org.members:admin`. The request names a new logo and a
removal. IAM returns `FORBIDDEN` at the offending member position before linking the logo. No
business data, audit or cache versions change.

### BR-ou02 — The command is an ordered, validated partial update

A broker request with an unknown operation type must fail before recording any positions. Public
organization and recipient inputs require typed global IDs, even for UUID-shaped keys.

IAM must map at least one operation in the order `fields`, `ownership`, `members[]`, then `roles[]`,
preserving each array order and skipping absent blocks. Each member or role action must have exactly
its matching input. The public position and original field path must survive validation, commit and
recovery. An invalid request shape or global ID must fail before workflow admission.

`organizationId` must be a UUID. A present `name` must follow the same canonical slug contract as on
creation. It must contain from 3 to 64 lowercase Latin letters, digits or hyphens, with no leading
or trailing hyphen. IAM must not change case or replace characters. A present `displayName` after
trimming must contain from 1 to 256 characters. A missing field keeps the previous value. A present
`logoId` must be a UUID or `null`. A missing `logoId` keeps the current logo and `null` removes it.
The new `name` must be globally unique among active and deleted organizations.

#### SC-ou13 — Only the display name is changed

The command sets a new `displayName` without passing `name` and `logoId`. The organization keeps the
previous slug and logo and receives the normalized display name.

#### SC-ou14 — Removing the logo

The command passes `logoId: null`. After successful execution, the logo field is empty, and the
other missing fields are kept.

#### SC-ou15 — Validation error

The command contains a name that is empty after trimming or an invalid logo UUID. The payload
contains an error with the path of the corresponding field; the IAM record and the Media
back-references are not changed.

#### SC-j4q8 — Changing the name keeps the slug invariant

The command passes, in turn, a two-character name, a name with an uppercase letter, a space or a
leading or trailing hyphen, and a name longer than 64 characters. Each variant returns an error for
`name` before the Media call and the write; the valid free name `new-acme-42` is stored without any
implicit character changes.

#### SC-b7mx — The name of a deleted organization is not reused

A soft-deleted organization with the requested `name` exists in the system. Updating another
organization returns a uniqueness conflict, does not create an alias to the deleted record and keeps
the previous name.

#### SC-ou28 — Invalid member action payload

A caller sends `GRANT_ACCESS` without `grantAccess` or with both `grantAccess` and `changeRole`. The
response identifies the original member index. Neither request starts a workflow. An empty operation
list fails at `operations`.

### BR-ou03 — A missing organization causes no Media effects

The workflow must durably read the current state of the organization before linking the new logo. If
the ready organization is not found, it must return `organization: null` and `NOT_FOUND` for
`organizationId` without linking or unlinking Media files.

#### SC-ou16 — Updating a deleted organization

The ID points to a deleted or missing organization. `NOT_FOUND` is returned, and the passed file
does not receive a back-reference.

### BR-ou04 — A new logo is checked and linked before its ID is stored

When actually replacing the logo with a non-null `logoId`, the workflow must first link the active
Media file to the entity `iam/organization/<organizationId>`, with the role `logo` and the owner
`organization/<organizationId>`. A non-existent file must return `MEDIA_FILE_NOT_FOUND`, an inactive
one `MEDIA_FILE_INACTIVE`, a mismatched owner `MEDIA_FILE_FORBIDDEN`, and a final link failure
`MEDIA_LINK_FAILED`. The error path must be `operations.fields.logoId`.

#### SC-ou17 — A valid new logo

The active file belongs to this organization. Media confirms the link, after which IAM stores its ID
as the logo.

#### SC-ou18 — A file of another organization

Media reports an owner mismatch. The payload contains `MEDIA_FILE_FORBIDDEN`, the organization keeps
the previous `logoId`, and no new back-reference appears.

#### SC-ou19 — The current logo is passed again

`logoId` matches the stored one. The workflow neither creates nor removes a back-reference and may
apply the other fields of the command.

#### SC-og49 — Concurrent lifecycle changes during logo attachment

Media locks the target file when linking the logo. If trashing the file committed first, the
attachment is refused and the organization keeps its previous logo.

### BR-ou05 — The full organization update has one commit boundary

A hold or deletion request must block new tenant edits. The committed outcome must remain available
to settle Media and publication before purge compacts its receipt.

Acceptance must recheck the proposal and capacity before applying any position.

IAM must simulate the ordered fields, ownership, member and role positions before preparing Media,
then repeat the entire decision on fresh locked facts before the first local write. Required
authority must hold both at the start and at the current position. Conditions on the recipient must
reflect all prior accepted positions. A rejection must retain its position and input path. If a
dependency changes during locking, IAM must reacquire the ordered set or fail the attempt. Returned
row identities and final state must agree with the accepted transitions before commit.

`fields`, `ownership`, `members[]` and `roles[]` must form a single dependent group under BR-a7a0.
Before linking a logo IAM must check authority and simulate the ordered transitions, including
previous changes of ownership, membership, assignments and role permissions. A later position must
never acquire extra authority from this request. IAM must recheck the current facts and permissions
inside the write transaction, including any loss of authority before each write.

All local changes, their ordered result, audit facts, cache invalidations and the successful write
checkpoint must commit together. Any error after writing starts must roll back the entire group and
its checkpoint. A missing organization at the write boundary must produce `NOT_FOUND`. A unique
value that another command took before the write must produce `CONFLICT` with the relevant path. An
unexpected infrastructure failure must remain retryable under the workflow policy without a
committed business rejection.

#### SC-ou20 — Failure writing logoId

The name change is prepared, but storing the new `logoId` fails. The organization keeps all previous
fields; the payload does not contain a partially updated organization.

#### SC-ou21 — Successful compound update

The command changes the name, display name and logo at the same time. The payload returns the
organization only after all three values are committed.

#### SC-ou26 — A late position fails after two successful writes

IAM links a new logo, writes profile fields and changes a role. A business conflict occurs while
changing the next role. The profile, old logo, both assignments and cache versions remain at their
original values. IAM removes the new link, emits no event and records no successful write
checkpoint. All three positions have `applied: false`. The error retains the second member's path
and code after recovery.

#### SC-ou29 — A later position violates an invariant

A recipient accepts ownership and then attempts to remove their own membership. A separate request
against inconsistent data with a missing owner would demote both remaining system org admins. Both
requests fail before linking a logo or writing any position. Ownership, memberships and assignments
remain unchanged.

#### SC-ou30 — Authority is lost before commit

A manager passes the preliminary checks but loses the required permission before applying the
changes. A resumed attempt also sees the revocation and rejects the request. If the permission
changes after commit, recovery finishes only outstanding cleanup and audit delivery.

#### SC-ou31 — An earlier position changes the actor's effective permissions

A recipient accepts ownership, then attempts a grant requiring the owner exception. The permissions
held before acceptance do not cover the target role. IAM rejects the whole request. An assignment
added by an earlier position also cannot supply missing delegation authority for a later position.

#### SC-ou41 — A new assignment can refer to an earlier invitation

The initiator invites an existing platform account by normalized email with a role in P, grants
another role in Q, revokes it and grants it again. The preview and locked decision agree for the
same initial facts. One membership and two assignments remain. The second grant in Q has a new
identity. A different persisted identity or role than the authorized transition rolls back the whole
group and all its cache changes.

#### SC-ou42 — An invitation address changes while authorization waits

An account changes its login address and another account acquires the requested address. When the
new binding becomes visible before the final authorization decision, IAM resolves the new account
and repeats the checks in the correct lock order or aborts the attempt. The original account never
receives the invitation through its former address.

### BR-ou06 — Logo links are compensated and cleaned up in a safe order

The logo ID in the normalized operation must also identify the file used for preparation. An
uncertain attempt must resolve the outcome under the original command lock. A retryable failure must
preserve the preparation. Only an explicit cancellation or rejection can fence a missing preparation
against delayed delivery. Media must treat effect and attachment IDs as opaque.

IAM must prepare a genuinely new logo link outside the local transaction. On a confirmed rejection
or rollback, it must durably remove only a link created by this command and keep the old one. If the
commit outcome is unknown, it must establish the outcome before removing either link. After a
successful local commit, it must record the compensation boundary and only then remove the
back-reference of the previous logo. When the logo is removed, no new link is created, but the
previous one is removed after `null` is committed.

`organizationUpdate` must check the previous logo under lock whenever the caller supplies `logoId`,
including `null` or the same ID. If the logo changed during preparation to a different non-null
target, IAM must reject the write with `CONFLICT` for `logoId`. If the current logo already matches
the prepared target, keep its attachment and release the redundant preparation. A cleared logo
requires a fresh preparation before reattachment. An omitted `logoId` must leave the current logo
unchanged.

The preparation identity must be recorded before contacting Media. A failed transaction with
uncertain status requires a fresh read under the command lock. Only a committed cancellation or a
recorded rejection authorizes release of the prepared attachment. A cancellation must fence late
writes and delayed preparations. The service recovery action verifies a previously accepted registry
binding and never executes input operations.

#### SC-ou22 — Error after linking the new file

Media linked the new file, and the IAM transaction returned a business error. The new link is
removed; the previous logo and its link are kept.

#### SC-ou43 — A concurrent change takes effect during logo preparation

A command reads logo A. Another command commits B before the first command writes. Setting C,
clearing the logo or requesting A again yields a conflict. B and its reference survive, and only a
new reference prepared for C is released. If the first command also selected B, it keeps the winning
attachment and releases its own unused preparation. A concurrent file cleanup that clears A requires
a new preparation before writing A again. A separate display name edit that omits the logo preserves
B.

#### SC-ou44 — Delayed cleanup targets one use of a file

A logo changes from A to B and back to A. Delayed or repeated cleanup of the first A leaves the
second A attached. Repeating the original preparation cannot reopen a released attachment. Ordinary
unlink cannot release a managed attachment. Closing an organization prevents later preparations for
that owner.

#### SC-ou4p — Preparation stops while cleanup remains recoverable

Media fails to confirm preparation on three consecutive attempts. The command checks for a
concurrent result, preserves the intent if none exists and yields the organization queue. When a
saved outcome instead requires release, three unconfirmed responses followed by a confirmation
complete cleanup using the same attachment and effect. A permanent conflict stops immediately.

#### SC-ou23 — Failure removing the old link

The new `logoId` is already committed, but Media temporarily does not remove the previous link. The
workflow retries the cleanup and does not roll back the confirmed local update; successful
completion is not observed until the mandatory cleanup is done.

#### SC-ou32 — A worker loses the commit response

A worker stops after requesting the commit. Recovery establishes whether the changes committed. On
success it preserves the new link and cleans up the old one. On rollback it preserves the old link
and removes only a newly created link. Rollback preserves any link that already existed.

### BR-ou07 — Ordered results and audit reflect the whole outcome

The audit group must include accepted ownership changes at their original positions.

On success IAM must return the currently readable organization or null if access has ended, empty
`userErrors` and one ordered operation result per position. An unchanged position must have
`applied: false` and no errors. After commit IAM must complete required cleanup and durably publish
one `organizationUpdated` and exactly one private audit fact per applied organization group. The
owner saves the original actor, changed positions, group identity, time and sequence with the
committed outcome. Each changed role retains its own integration notification. No role notification
creates a second audit entry. The command identity survives recovery.

A request without changes must produce neither an event nor business invalidation.

For a business rejection of a mapped group IAM must return `organization: null`, typed errors and
`applied: false` for every position. The failing position must preserve the code and original path.
A changed position undone by rollback must return `BATCH_ROLLED_BACK`. A position that did not run
must return `BATCH_SKIPPED`. Both errors must carry the position's original input path. Top-level
`userErrors` must contain only primary causes in input order. No cancelled position may expose a
success ID or object. Changes to one organization must be serialized by aggregate identity. Recovery
must preserve the meaning of completed steps under BR-06ab.

#### SC-ou24 — Resuming after the local commit

The process stops after the new fields are stored but before the old back-reference is removed.
After resuming, the transaction is not repeated, only outstanding cleanup and delivery run, and the
same organization is returned.

#### SC-c9tw — Concurrent updates of one organization are serialized

Two commands change the name and logo of the same organization at the same time. They are committed
in an unambiguous order by aggregate identity; the second command reads the state after the first,
does not remove the current back-reference as stale and returns the result of its own fully
completed cleanup.

#### SC-ou33 — A mixed success keeps the original positions

The profile changes at position zero, an unchanged grant occupies position one and an invitation
succeeds at position two. The response has three ordered results with applied flags true, false,
true and no errors. One event records positions zero and two. A repeat creates no second event.

#### SC-ou34 — No position changes anything

An owner sends the current profile, grants a member their existing role. IAM returns the
organization and unchanged results with empty errors. No business write, audit event, Media call or
cache invalidation occurs.

#### SC-ou35 — Original errors survive rollback and recovery

The first position writes a change, the second fails with a business error and the third has not
run. The first is marked rolled back, the second retains its exact code and path, and the third is
marked skipped. No position returns an object or a successful ID. Recovery returns the same
distinctions and positions.

#### SC-ou36 — Recovery across a change to the commit boundary

An execution stops after a separately committed profile step. A workflow version that groups all
positions in one transaction cannot interpret that checkpoint as a successful group or silently
repeat the profile change.

### BR-ow01 — Ownership requires proposal and acceptance

IAM must reject direct changes, stale proposals and self-transfer. A system organization admin must
accept a valid proposal after reauthentication. Both parties retain their role assignments.

#### SC-ow11 — Acceptance preserves assignments

The proposed administrator accepts. Only the recipient becomes owner and both role assignments
remain.

#### SC-ow12 — Self-transfer is rejected

The current owner selects themselves. IAM rejects the proposal without changing ownership.

#### SC-ow13 — Ineligible recipient

A missing member, a member of another organization, a blocked member, a project-only admin and a
member with equivalent permissions from a custom role are ineligible. Losing eligibility during
transfer or failing between ownership writes preserves the original owner and assignments. If the
recipient has no remaining capacity, a grouped profile edit and the transfer both fail.

#### SC-ow15 — Closed proposal and old session

A closed, foreign or unavailable proposal returns `STALE_PROPOSAL` at the proposal ID. An open
proposal for the recipient with a session predating the proposal returns
`REAUTHENTICATION_REQUIRED`. Closing the organization closes every outstanding proposal.

#### SC-ow14 — Transfer and recipient removal compete

A recipient accepts ownership while another administrator tries to remove or demote the recipient.
If the transfer commits first, the new owner remains an administrator and keeps their membership. If
the removal or demotion commits first, the transfer fails and the original owner remains in place. A
rolled-back transfer leaves the prior memberships, assignments and cache versions intact.

### BR-ou08 — A retry and a new organization update have distinct identities

Replay must not move capacity twice or republish the owner change.

A verified repeat may return the saved outcome after loss of write permission. A transient failure
recording a Media or event acknowledgement or final completion must retry that recording before
reporting success. Recovery must not rerun input operations.

The command identity must include the verified organization, actor and operation. An update
accepting an ownership proposal must bind the supplied client key to the full group. Other updates
must use a trusted 5,000 millisecond window. Both paths must retain the original admission and bind
normalized operations in input order, including each action, proposal, recipient, domain and role.
Transport request IDs, timestamps and the selected project stay out of the content. IAM must use the
identity selected before enqueueing under BR-tw01. The workflow runtime must preserve the admission
binding across executor recovery independently of Conductor state. It must verify the actor and
scope on replay. A different input under the same identity must conflict before effects.

IAM must preserve the outcome independently of workflow history, membership and assignment lifetime.
A completed result, including a no-op, must survive expiry of the admission window while redelivery
is possible. An expected rejection must survive rollback separately from the rejected writes.
Recovery must resolve a prior outcome before Media preparation or another write. After a local
commit it must resume only unfinished effects using the saved facts and event identity. A failed
command awaiting compensation must finish only its outstanding cleanup. The final result must be
recorded after required effects.

A stored position describes the action at commit. Nested objects must respect current read access
and the exact recorded ID. A missing assignment must yield `member: null` even if the user now has
another assignment in that domain. A wait for a missing workflow must follow BR-r9w4 independently
of command redelivery.

A mismatched input hash must provide no evidence for recovery, whether the command has only a
preparation or a recorded outcome. An attempt to mutate that preparation must report a conflict.

#### SC-ou4a — Recover a keyed transfer

A transfer commits and its publication is interrupted. The recipient retries the same key from a
renewed session. Recovery uses the accepted organization, actor and original command, finishes the
pending effects once and preserves the ownership counts. A changed proposal or different group under
this key conflicts. Current membership still governs nested reads.

#### SC-ou37 — Order and recipients are part of the command

Changing only the request ID or selected project within the window reuses the result. Changing the
actor or organization on a fresh request, reordering member positions or changing an action,
recipient, domain or role selects a different command. Reusing an existing identity with different
content returns a conflict before linking a file or writing.

#### SC-ou38 — Recovery after event acceptance

Events accepts the update but the worker stops before recording completion. A resumed delivery uses
the same event ID and saved facts. The organization changes once and there is one audit event.
Deleting workflow history cannot cause the profile, grants, links or event to be applied again.

#### SC-ou39 — A rejected command has pending compensation

A group rolls back after linking a new logo. Undoing that link fails temporarily. Redelivery
finishes only that cleanup and returns the original rejection even if permissions have changed. The
old logo, data and cache versions are intact.

#### SC-ou40 — Historic results do not authorize a fresh read

The actor loses permission to read an assignment after a successful grant. A retry in the original
scope retains the committed operation identity without disclosing the protected nested member. If
the caller still has read access and the same assignment has changed roles, the nested member shows
the current role and grant metadata together. A replacement assignment stays hidden. Waiting on an
expired workflow ID returns `WORKFLOW_RESULT_UNAVAILABLE`. Redelivering the original command finds
its saved result without reapplying the grant.

### BR-gq35 — Role changes belong to the organization transaction

Every `roles[]` entry must select exactly the one branch matching `CREATE`, `UPDATE` or `DELETE`.
The root `organizationId` must scope all positions. Updates and deletions must identify an existing
role by its typed `roleId`. A create position cannot supply a temporary ID for other positions.
Assignment to a new role requires a later command. Every role result must carry its zero-based
position in the complete group, `applied`, `errors` and the committed role ID as `entityId` on
success. A readable created or updated role must return its current identity, domain and
permissions. A deleted role must resolve to null. A retry must preserve the recorded identity even
when another role reuses the same name.

#### SC-gq35 — Failed final role change

An owner changes a profile, updates an assignment and submits two creates with the same scope and
name. The last position fails at `operations.roles.1.create.name`. No change, event or successful
position survives. Recovery returns the same rejection.

#### SC-gq36 — Assignment races with deletion

A grant and deletion of the assigned role run concurrently. A committed grant is revoked by the
later deletion. A grant ordered after deletion cannot use the missing role. Other assignments and
organization membership survive.

#### SC-gq37 — Lost reply during a role batch

A client loses the reply after a role update commits. The same durable command returns the original
operation order and IDs, without repeating a write or duplicating audit or lifecycle events. If
recovery resumes after a role event was published, it uses the original command ID and operation
position to identify that event. The group is acknowledged only after all role events and the
organization event have been accepted. A new command requires a fresh permission check.
