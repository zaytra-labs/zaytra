---
id: "5dkh"
type: feature
title: "`organizationUpdate` workflow"
status: draft
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
implementation:
  - services/iam/src/workflows/organization-update/OrganizationUpdateWorkflow.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---

## Requirements

### BR-ou01 — A change requires a profile permission in the same organization

`organizationUpdate` must require a verified subject with `org.profile:write` in the specified
organization. The verified workflow tenant, the command's `organizationId` and the organization of
the record being changed must match. Missing authentication or permission must end the command
before the Media call and the write; data of another organization must not be revealed.

#### SC-ou11 — An administrator changes their organization

A member with `org.profile:write` passes the ID of their organization. Authorization passes, and the
workflow applies the valid fields.

#### SC-ou12 — Changing another organization

A user passes the ID of an organization of another tenant. The payload contains no organization and
returns a safe access or not-found error, and the IAM and Media state of the other organization is
not changed.

### BR-ou02 — The command is a validated partial update

`organizationId` must be a UUID. A present `name` must follow the same canonical slug contract as on
creation: contain from 3 to 64 characters, only lowercase Latin letters, digits and hyphens, with no
leading or trailing hyphen. `name` must not be normalized by changing case or replacing characters.
A present `displayName`, after surrounding whitespace is removed, must contain from 1 to 256
characters; a missing field must keep the previous value. A present `logoId` must be a UUID or
`null`; a missing `logoId` must keep the current logo, and `null` must remove it. The new `name`
must be globally unique among active and deleted organizations: the name of a soft-deleted
organization must not be reused.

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

### BR-ou03 — A missing organization causes no Media effects

The workflow must durably read the current state of the organization before linking the new logo. If
the active organization is not found, it must return `organization: null` and `NOT_FOUND` for
`organizationId` without linking or unlinking Media files.

#### SC-ou16 — Updating a deleted organization

The ID points to a deleted or missing organization. `NOT_FOUND` is returned, and the passed file
does not receive a back-reference.

### BR-ou04 — A new logo is checked and linked before its ID is stored

When actually replacing the logo with a non-null `logoId`, the workflow must first link the active
Media file to the entity `iam/organization/<organizationId>`, with the role `logo` and the owner
`organization/<organizationId>`. A non-existent file must return `MEDIA_FILE_NOT_FOUND`, an inactive
one `MEDIA_FILE_INACTIVE`, a mismatched owner `MEDIA_FILE_FORBIDDEN`, and a final link failure
`MEDIA_LINK_FAILED`; the error path must be `logoId`.

#### SC-ou17 — A valid new logo

The active file belongs to this organization. Media confirms the link, after which IAM stores its ID
as the logo.

#### SC-ou18 — A file of another organization

Media reports an owner mismatch. The payload contains `MEDIA_FILE_FORBIDDEN`, the organization keeps
the previous `logoId`, and no new back-reference appears.

#### SC-ou19 — The current logo is passed again

`logoId` matches the stored one. The workflow neither creates nor removes a back-reference and may
apply the other fields of the command.

### BR-ou05 — The local update is committed in a single atomic operation

Changing `name`, `displayName` and the stored `logoId` must be performed within a single
transactional boundary for the active organization. If any change fails, the whole operation must be
rolled back. A missing record during the transactional update must return `NOT_FOUND`, and the
inability to commit the fields must return `UPDATE_FAILED` with a suitable path.

#### SC-ou20 — Failure writing logoId

The name change is prepared, but storing the new `logoId` fails. The organization keeps all previous
fields; the payload does not contain a partially updated organization.

#### SC-ou21 — Successful compound update

The command changes the name, display name and logo at the same time. The payload returns the
organization only after all three values are committed.

### BR-ou06 — Logo links are compensated and cleaned up in a safe order

If a new back-reference was created but the local update was not committed, the workflow must
durably remove the new link and keep the old one. After a successful local commit, it must record
the compensation boundary and only then remove the back-reference of the previous logo. When the
logo is removed, no new link is created, but the previous one is removed after `null` is committed.

#### SC-ou22 — Error after linking the new file

Media linked the new file, and the IAM transaction returned a business error. The new link is
removed; the previous logo and its link are kept.

#### SC-ou23 — Failure removing the old link

The new `logoId` is already committed, but Media temporarily does not remove the previous link. The
workflow retries the cleanup and does not roll back the confirmed local update; successful
completion is not observed until the mandatory cleanup is done.

### BR-ou07 — The result is idempotent and reflects the final state

On success, the payload must contain the current organization and an empty `userErrors`. On an
expected error, it must contain `organization: null` and typed errors. Repeating the same execution
must return the stored result and must not repeat the local write or the Media links. Changes to one
organization must be serialized by its aggregate identity.

#### SC-ou24 — Resuming after the local commit

The process stops after the new fields are stored but before the old back-reference is removed.
After resuming, the transaction is not repeated, only the remaining cleanup is performed, and the
same organization is returned.

#### SC-c9tw — Concurrent updates of one organization are serialized

Two commands change the name and logo of the same organization at the same time. They are committed
in an unambiguous order by aggregate identity; the second command reads the state after the first,
does not remove the current back-reference as stale and returns the result of its own fully
completed cleanup.
