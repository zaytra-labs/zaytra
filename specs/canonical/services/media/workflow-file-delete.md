---
id: "wo59"
type: feature
title: "`fileDelete` workflow"
service: media
owners:
  - media
parent: "[[specs/canonical/services/media/index]]"
api:
  - Mutation.fileDelete
implementation:
  - services/media/src/resolvers/admin/MediaMutationResolver.ts
  - services/media/src/lifecycle/FileLifecycle.ts
  - services/media/src/repositories/FileBackRefRepository.ts
  - services/media/src/workflows/file-delete/scripts/FileDeleteScript.ts
  - services/media/src/workflows/file-delete/FileDeleteWorkflow.ts
  - admin/src/domains/media/page/page.tsx
  - admin/src/domains/media/hooks/use-delete-files.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---

## Requirements

### BR-fd1a — Deletion is allowed only to the owner of project media

`fileDelete` must require the `write` permission on the `project.data` resource in the domain
`project:<projectId>` of the organization from the workflow context. The target File must belong to
the project-owned asset group of the selected project; a global ID of a file of another owner or
tenant must yield a safe `FILE_NOT_FOUND` without revealing its state. Authorization and the
ownership check must complete before the lifecycle is changed and the event is published.

#### SC-fd1b — Deleting a file of the current project

An allowed user passes the ID of a File of the project-owned asset group of the current project. The
workflow proceeds to the lifecycle check and does not affect files of other owners.

#### SC-fd1c — File ID of another tenant

A user passes a valid global ID of a File of another project. The result contains a safe
`FILE_NOT_FOUND`, `deletedFileId` is `null`, and the foreign File and its lifecycle do not change.

### BR-fd2v — The command accepts only an existing file not under an active hard delete

`fileId` must be a valid global ID of type File and resolve within the current project media. If the
File is missing, the result must contain `FILE_NOT_FOUND` for `id` and `deletedFileId: null`. If the
lifecycle is already `DELETING`, the result must contain `FILE_BEING_DELETED`, not change the file,
and not start a second hard delete. A wrong type or format of the global ID must return `INVALID_ID`
for `fileId` before the workflow starts.

#### SC-fd2w — The file is missing

The selected media library has no File with the given ID. The command returns `FILE_NOT_FOUND`, and
there are no records and no events.

#### SC-fd2x — A hard delete is already running

The File is in `DELETING`. A repeated command gets `FILE_BEING_DELETED`, does not change
`deletingStartedAt`, and does not start a concurrent cleanup.

### BR-fd3n — Soft deletion atomically moves the File to the trash

Trash must retain the full size charged to the organization. Restoring it must not allocate again.

The first deletion of an active File must, in one local transaction, set an immutable `deletedAt`
and move the lifecycle from `ACTIVE` to `SOFT_DELETED`. The S3 object, external metadata, prepared
sources, and back-references must be kept at this stage until restoration or hard delete. The result
must contain the ID of the accepted File. Repeating the soft deletion of an already `SOFT_DELETED`
File must be a successful no-op even if the File has active references: keep the original
`deletedAt`, return the same ID, and not publish a second event.

#### SC-fd3p — First soft deletion

An active File is deleted with `permanent: false`. After the transaction it is not available in the
active selection, is visible in the trash as `SOFT_DELETED`, and the physical object and related
metadata still exist.

#### SC-fd3q — Repeated soft deletion

The File is already in `SOFT_DELETED`. The command returns its ID without errors, does not change
the time of the first deletion, and does not create a second `fileDeleted`.

#### SC-fd3r — Failure between lifecycle changes

Writing `deletedAt` or the deletion state transition fails with an unexpected error. The transaction
rolls back both changes together with the checkpoint, and the File is not left in a contradictory
state.

### BR-fd0h — Active usage blocks the first soft deletion

Before the `ACTIVE -> SOFT_DELETED` transition, the workflow must, within the same consistent tenant
boundary, check all canonical active references to the File, including preview, prepared source, and
references from other bounded contexts registered in the media usage index. The presence of at least
one active reference must return `FILE_IN_USE`, a safe `usage.totalCount`, and a breakdown by entity
type without entity IDs; the lifecycle, File, and event do not change. Historical, soft-deleted, or
already invalid references do not block deletion. The check and the transition must be protected
against concurrent addition of a new reference. Releasing one attachment must leave the file in use
while another attachment of the same entity remains active.

#### SC-fd0j — The File is used by an active entity

An active File is a preview and is used by another entity. Delete gets `FILE_IN_USE` with aggregated
counts, does not reveal entity IDs, and does not move the File to the trash.

#### SC-fd0k — Only historical references remain

All references belong to deleted or inactive entities and are not in the active usage index. The
first soft deletion is allowed and atomically commits the lifecycle.

### BR-fd4e — Permanent deletion is delegated to `fileHardDelete`

With `permanent: true`, after successfully reaching `SOFT_DELETED`, the workflow must durably start
`media.fileHardDelete` for the same File and wait for its result. This rule also applies to a File
that was soft-deleted earlier. A successful `fileDelete` payload must not claim full permanent
deletion until the child workflow has completed the required physical and local cleanup; its
operational error must surface, keeping the already committed soft deletion.

#### SC-fd4f — Immediate permanent deletion of an active File

A command with `permanent: true` first commits `SOFT_DELETED`, then starts the hard delete with the
same ID. Success is returned after the canonical record is deleted and the required cleanup is
started.

#### SC-fd4g — Permanent deletion of a file from the trash

The File is already `SOFT_DELETED`, and a new command passes `permanent: true`. The repeated soft
stage is a no-op, but the hard delete is started and completes the permanent deletion.

#### SC-fd4h — Transient hard delete error

The soft deletion is committed, and the child workflow gets a retryable storage error. The File
stays in the trash with deletion diagnostics, `fileDelete` does not return full success, and the
durable retry does not perform the soft deletion again.

### BR-fd5t — Commands on one File are serialized

The Admin commands `fileDelete` and `fileUpdate` on one File must run through a shared queue with a
partition key that includes `projectId`, the type `file`, and `fileId`. The order of accepted
commands must be preserved, while different Files may be processed in parallel. Serialization does
not replace conditional lifecycle transitions: a concurrent internal hard delete must still confirm
its own lock.

#### SC-fd5u — Update and delete of one File

An update and a deletion of one File arrive almost simultaneously. They run in queue order; no state
arises in which the update is successfully written after `DELETING` has started.

#### SC-fd5w — Deleting different Files

The commands relate to two Files of one project. Different partition keys allow running them in
parallel without mutual blocking.

### BR-fd6r — `fileDeleted` reflects only the first move to the trash

After the first successful `ACTIVE -> SOFT_DELETED` transition, the workflow must durably publish
exactly one `fileDeleted` event with `fileId` and `projectId`, the context of the current
organization and user, the File subject, and `emitKey: file:<fileId>`. The `aggregate-mutation`
audit envelope of version `1` must describe the `fileDelete` command, the `DELETE` action, and one
delete operation at position `0`. A no-op, a validation error, and an unsuccessful deletion must not
publish an event. With `permanent: true`, a separate `fileHardDeleted` belongs to the cleanup
contract and does not replace `fileDeleted`.

#### SC-fd6s — Event of the first deletion

An active File is moved to the trash. Events receives one `fileDeleted` with the correct tenant, and
actor after the local commit. The private audit uses the application time and sequence saved with
the transition. A replay uses the same command identity and application even if permanent deletion
has already started.

#### SC-fd6t — Retry for a file in the trash

The repeated command does not change the lifecycle. `fileDeleted` is not published again; if
permanent is requested, only the further hard delete may run.

### BR-fd7p — The deletion payload distinguishes a business error from an accepted File

A successful first or repeated deletion must return the internal ID in `deletedFileId`, which the
Admin API encodes as a global ID of type File, and an empty `userErrors`. When the File is missing,
in a wrong state, or on another business error, `deletedFileId` must be `null`, and the errors must
contain stable codes and paths. An infrastructure failure must not turn into a successful payload.

#### SC-fd7q — Successful soft deletion payload

The soft deletion is accepted. The response contains the same global File ID and an empty list of
errors, and an active read no longer returns this File.

### BR-fd0m — Delete has short-term idempotency that accounts for permanent

A public start must use a `time-window` of 5000 milliseconds with the tenant, `fileId`, the
`fileDelete` operation, and the value of `permanent`. A retry within the window gets the original
result and does not repeat the lifecycle change, the child workflow, or the event.
`permanent: false` and `permanent: true` are different semantic commands; after the window a new
command evaluates the current state.

#### SC-fd0n — Soft and permanent commands are not merged

First the File is soft-deleted, then `permanent: true` arrives within the same time window. The
second command does not join the soft-delete workflow and starts the required hard delete.

### BR-fd0p — Permanent success requires an accepted hard delete event

With `permanent: true`, a public successful payload is allowed only after the physical and local
deletion and after cleanup has achieved acceptance of `fileHardDeleted` by the Events service. A
transient cleanup error must leave the workflow incomplete and be retried; exhausting the operator
policy must end the GraphQL call with a system error, not with `userErrors` or a false success. A
retry of the same semantic command must join the stored workflow without requiring the already
deleted File to exist.

#### SC-fd0q — Cleanup temporarily unavailable

The File is physically and locally deleted, but Events is temporarily unavailable. The public call
does not get full success; replay repeats only the cleanup and, after the event is accepted, returns
the deleted ID.

### BR-lg01 — Active organization logos prevent deletion

A delayed preparation fenced by an earlier explicit cancellation must not block file deletion. A
release for an unknown attachment without that intent must fail.

Media must preserve files while a prepared or committed logo attachment is active.

#### SC-lg01 — A pending attachment protects its file

An organization prepares a logo and IAM has not returned a decision. A deletion attempt leaves the
file and its physical reference intact.

### BR-mfd4 — A committed move to trash has its own effect

The first committed soft transition must publish `fileDeleted` before a permanent child is awaited.
The command result must retain its generation across recovery. Restoring a File creates a fresh
generation which a prior command cannot remove.

#### SC-mfd4 — Hard deletion fails after a soft transition

Storage rejects removal. The caller receives a failure and the accepted soft event is retained.
Replaying the command cannot publish a second soft event or remove a later restored generation.

### BR-du47 — Report blocking references

When references block deletion, the payload must include the usage total and counts by entity type
in `usage` alongside the user error.

#### SC-du47 — An attached file stays active

Deletion returns `FILE_IN_USE` and usage counts. The file remains active and visible.

### BR-fd8b — Deleting selected files in Admin is confirmed and reported per file

The Files page must ask for confirmation, with the number of selected files, before it deletes them.
It must send one `fileDelete` per file and must not present a refused file as deleted: files that
were not deleted stay selected, and the page reports their count and the first reason. After the
last file is deleted, the page must say that the project has no files and offer an upload; when a
filter matches nothing, it must say so instead.

#### SC-fd8c — One of the selected files is in use

A user selects three files and confirms the deletion. The service refuses one of them with
`FILE_IN_USE`. The other two leave the list, the refused file stays in the list and in the
selection, and the page says that one file was not deleted and why. Canceling the confirmation sends
no command. A filter without matches does not claim that the project has no files.
