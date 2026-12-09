---
id: "3xp8"
type: feature
title: "`organizationDelete` workflow"
status: draft
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
implementation:
  - services/iam/src/workflows/organization-delete/OrganizationDeleteWorkflow.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---

## Requirements

### BR-od01 — Only the current owner can delete an organization

`organizationDelete` must require a verified subject, the organization-level permission
`org.profile:admin` and an actual membership with `isOwner: true` in the same organization. A
regular organization administrator, a project administrator and a user of another tenant must not
delete the organization. The subject ID must be taken only from the verified workflow context.

#### SC-od11 — The owner deletes the organization

The current owner passes the ID of their organization. The policy and ownership checks pass, after
which the workflow starts the deletion.

#### SC-od12 — The administrator is not the owner

A member with the `admin` role but without `isOwner` sends the command. The payload contains
`deletedOrganizationId: null` and `FORBIDDEN` for `organizationId`; IAM and Media are not changed.

#### SC-od13 — Cross-tenant attempt

A user passes the ID of another organization. The command ends with a safe error before any write
and does not reveal the members or Media resources of the other tenant.

### BR-od02 — The command accepts only a valid identifier

`organizationId` must be a UUID. A format error must be returned as a validation error with the path
`organizationId` before the ownership check, the local write and the external cleanup.

#### SC-od14 — Invalid ID

The command contains a string that is not a UUID. The payload contains no deleted ID, and the IAM
and Media state remains unchanged.

### BR-od03 — The organization and its applications become unavailable atomically

The local transactional step must soft-delete the active organization and all of its active
applications with a single consistent time boundary. After the commit, the organization and
applications must not be returned by regular reads or accept new changes. If the active organization
cannot be deleted, the result must contain `NOT_FOUND` for `organizationId` and must not start the
Media cleanup.

#### SC-od15 — Deleting an organization with applications

The owner deletes an organization with several active applications. After the commit, the
organization and all these applications are missing from active queries, and the payload contains
its ID.

#### SC-od16 — Failure while deleting applications

The soft delete of the organization is prepared, but updating the dependent applications fails. The
whole transaction is rolled back; the organization and applications remain active, and the Media
cleanup does not start.

#### SC-od17 — The organization is already deleted

A new semantic command specifies an organization that is no longer active. It returns
`deletedOrganizationId: null` and `NOT_FOUND`; a repeat of a previously completed workflow instead
returns the stored success.

### BR-od04 — Media is cleaned up only after the local commit

After a successful soft delete, the workflow must durably delete the Media asset group with
`ownerType: organization` and `ownerId` equal to the deleted organization, and then notify Media of
the deletion of the entity `iam/organization/<organizationId>` so that all remaining back-references
are removed. None of these effects must be performed on a business error of the local step.

#### SC-od18 — Full external cleanup

The IAM soft delete is committed. Media deletes the asset group, then processes the entity deletion
fact; after that, the workflow returns a successful payload.

#### SC-od19 — Local deletion error

The transactional step returns `FORBIDDEN` or `NOT_FOUND`. There are no calls to delete the asset
group or to clean up the entity.

### BR-od05 — A Media failure does not restore the deleted organization

A transient or unexpected Media cleanup error must remain a workflow error and be retried from the
same incomplete durable step. The committed soft delete must not be compensated, and an already
successfully completed previous cleanup must not be duplicated during recovery.

#### SC-od20 — Media temporarily unavailable

The organization is already soft-deleted, but deleting the asset group temporarily fails. The
workflow retries this step; the organization stays unavailable the whole time and, after recovery,
is cleaned up exactly once.

#### SC-od21 — Failure between the two cleanup steps

The asset group is deleted, but the entity deletion notification has not completed yet. Resuming
does not repeat the first step and continues removing the remaining back-references.

### BR-od06 — The payload and idempotency unambiguously reflect the deletion

A successful payload must contain the global ID of the deleted organization and an empty
`userErrors`. Any expected error must return `deletedOrganizationId: null`. Repeating the same
command with the previous idempotency identity must return the stored result and must not repeat the
soft delete or the Media cleanup. Changes to one organization must be serialized by its aggregate
identity.

#### SC-od22 — Repeating a completed deletion

The client receives the result of the same execution again. The same deleted ID is returned, and no
new write or external cleanup operations occur.

#### SC-s6ka — Deletion competes with an organization update

A delete and an update of the same active organization arrive at the same time. Serialization by
aggregate identity allows only an unambiguous order: the update either fully completes before the
delete or receives `NOT_FOUND`; after the delete is committed, a later update does not restore the
profile or a Media back-reference.
