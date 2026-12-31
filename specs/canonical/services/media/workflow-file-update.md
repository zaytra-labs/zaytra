---
id: "rqqr"
type: feature
title: "`fileUpdate` workflow"
status: verified
service: media
owners:
  - media
parent: "[[specs/canonical/services/media/index]]"
api:
  - Mutation.fileUpdate
implementation:
  - services/media/src/resolvers/admin/MediaMutationResolver.ts
  - services/media/src/repositories/FileDeletionStateRepository.ts
  - services/media/src/__tests__/media-storage.integration.test.ts
  - services/media/src/workflows/CommandEffects.ts
  - services/media/migrations/domains/0700_commands/0700_commands__results.sql
  - services/media/src/repositories/Repository.ts
  - packages/workflow-runtime/src/registry/CommandResults.ts
  - services/media/src/workflows/file-update/FileUpdateWorkflow.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
related:
  - "[[specs/canonical/services/media/known-issue-delete-deadline]]"
  - "[[specs/canonical/services/media/workflow-file-hard-delete]]"
  - "[[specs/canonical/shared/command-application-recovery]]"
---

## Requirements

### BR-fu1a — A File is changed only in the project media of the current tenant

`fileUpdate` must require the `write` permission on the `project.data` resource in the domain
`project:<projectId>` of the organization from the workflow context. The target File, the preview
File, and all prepared source Files must belong to the project-owned asset group of the selected
project. A valid ID of another owner or tenant must yield a safe `NOT_FOUND` without revealing its
fields or lifecycle. Authorization and tenant checks must complete before the first write and event
publication.

#### SC-fu1b — Changing a file of one's own project

An allowed user updates a File of the project-owned media library of the current project. The change
is visible only in this library and does not affect same-named resources of another owner.

#### SC-fu1c — File of another project

A valid global ID of a File of another tenant is passed. The payload contains a safe `NOT_FOUND`,
`file` is `null`, the operation results are empty, and the foreign File does not change.

### BR-fu2v — The command contains a non-empty set of well-formed operations

An update must contain at least one `fields`, `lifecycle`, `sourceCreate`, `sourceUpdate`, or
`sourceDelete` operation. An empty set must return `EMPTY_OPERATIONS` for `operations`. `fields` and
source update-values must not be empty, a source create must contain `kind` and `format`, and a
passed empty `sources` list must yield `EMPTY_OPERATION_LIST`. Each File ID must be a global ID of
the correct type; a format or type error must return `INVALID_ID` with the full field path before
the workflow starts. An unknown type must end with an explicit error before writing.

#### SC-fu2w — Empty set of changes

Neither fields, nor lifecycle, nor sources are passed. The payload contains `EMPTY_OPERATIONS`, the
File does not change, and there are no operation results and no event.

#### SC-fu2x — Source create without required values

A `CREATE` operation does not contain `kind` or `format`. The command gets `INVALID_OPERATION` with
the prefix of the source position, and the workflow does not start applying the batch.

#### SC-fu2y — Unsupported operation

An unknown type reaches the internal contract. The workflow ends with an explicit error without a
fallback handler, write, or publication.

### BR-fu3n — Aggregate existence is checked before the batch is applied

Before the first write, the workflow must find the target File, including a File in the trash, only
in the media of the current project. If the File is missing, the result must contain `NOT_FOUND` for
`fileId`, `file: null`, and an empty list of operation results, and must not publish an event. A
File in `SOFT_DELETED` is not a common error, since the batch may start with a lifecycle restore;
the validity of each operation is determined by its position and the current state at the time of
application.

#### SC-fu3p — The aggregate is missing

The command contains several valid operations, but the File does not exist in the current project
media. The workflow returns one aggregate error, executes no position, and does not publish an
event.

#### SC-fu3q — The batch starts with a restore

The File is in `SOFT_DELETED`, and the batch first restores it and then changes fields. The common
check allows the batch; restore moves the File to `ACTIVE`, after which fields is applied
successfully.

### BR-fu4e — Operations run independently in the original order

After the common check, each position must run in its own local transaction strictly in input order
and be returned at the same position. The input of the Admin API is an object without an order of
its own, so the Admin API must pass its sections as `fields`, then `lifecycle`, then the `sources`
in the order of their list. A business error of a position must yield `applied: false`, keep
previously applied independent operations, and allow subsequent ones to run. An unexpected
infrastructure error must roll back the current transaction, exit the workflow, and after resumption
not repeat completed positions. Admin commands on one File must be serialized by a partition key of
`projectId`, the type `file`, and `fileId`; different Files may be processed in parallel.

#### SC-fu4f — Order affects a soft-deleted File

For a File in the trash, the batch contains fields before restore. Fields gets `NOT_FOUND`, then
restore is applied successfully; operations are not reordered.

#### SC-fu4g — Business error of a middle position

The first fields operation succeeds, a source create violates an invariant, and a subsequent valid
source operation succeeds. The payload keeps three positions, and the first and third writes remain
committed.

#### SC-fu4h — Infrastructure failure of a position

The database aborts the current operation. Its changes and checkpoint are rolled back, the error
does not turn into a user error, and previously completed operations are not repeated on resumption.

### BR-fu5t — Fields changes only the passed canonical fields

The fields operation must support the nullable `altText`, `originalName`, `meta`, `previewFileId`,
`thumbhash`, and `processingError`, as well as `mediaType` and `processingStatus`. `altText` and
`originalName` must be at most 255 characters long, `thumbhash` at most 1024, and `processingError`
at most 4096; strings are stored after trimming. `mediaType` must be one of `IMAGE`, `VIDEO`,
`EXTERNAL_VIDEO`, `MODEL_3D`, `GENERIC_FILE`, and `processingStatus` one of `PENDING`, `PROCESSING`,
`READY`, `FAILED`. Fields that are not passed must be kept, and an explicit `null` must clear a
nullable field. Fields is not allowed for `SOFT_DELETED` and `DELETING`; in the latter case
`FILE_BEING_DELETED` must be returned.

#### SC-fu5u — Partial text change

The operation passes only `altText`. After trimming, only the alt text changes, the other File
fields are kept, and the result has `type: fields` and `applied: true`.

#### SC-fu5w — Fields for a file in the trash

The File is in `SOFT_DELETED` and was not restored by a previous position. The operation gets
`NOT_FOUND`, does not change the metadata, and has `applied: false`.

#### SC-fu5x — Fields during a hard delete

The lifecycle is `DELETING`. The operation returns `FILE_BEING_DELETED`, does not change the File,
and does not reset the deletion lock.

### BR-fu0m — Meta has a bounded safe JSON shape

A non-null `meta` must be a JSON object with a depth of at most 8, at most 256 keys, and a size of
at most 64 KiB in canonical UTF-8 serialization. A root scalar/array, a non-finite number,
prototype-pollution keys, credentials, tokens, cookies, and private data of another tenant are not
allowed. `meta` must not override the ID, ownership, provider, lifecycle, or processing state; an
explicit `null` clears the object, and an absent field keeps the previous one.

#### SC-fu0n — Clearing meta

Fields explicitly passes `meta: null`. The position clears only meta and does not change the
provider, lifecycle, or processing state.

#### SC-fu0p — Credential in meta

The object contains an access token or exceeds the limit. The position gets `INVALID_META`, and the
File and the other fields of this position do not change.

#### SC-mu47 — Reordered metadata has the same value

The client sends the stored JSON object with different key ordering, including nested objects. The
operation leaves the update timestamp unchanged and emits no change event.

### BR-fu6r — Media type, preview, and processing state keep mutual invariants

`EXTERNAL_VIDEO` must be allowed only for a File of provider `YOUTUBE` or `VIMEO`; otherwise fields
returns `INVALID_MEDIA_TYPE`. A non-null `previewFileId` must not equal the target File and must
point to an active File with `mediaType: IMAGE` in the same project; violations must return
`SELF_REFERENCE` or `INVALID_PREVIEW`. A non-empty `processingError` is allowed only with the
resulting status `FAILED`; otherwise `INVALID_PROCESSING_STATE` is returned. A transition to `READY`
must set `isProcessed: true` and the actual `processedAt`, other statuses `isProcessed: false` and
`processedAt: null`; a transition from an error to a non-`FAILED` status must clear the old
processing error.

#### SC-fu6s — Valid preview

A video File gets a preview pointing to an active IMAGE File of the same project. The reference is
stored and resolved by the read model within the same tenant scope.

#### SC-fu6t — Preview self-reference

`previewFileId` equals `fileId`. The position gets `SELF_REFERENCE`, and the reference and the other
fields of this position do not change.

#### SC-fu6u — Processing error without FAILED

The operation sets a non-empty `processingError` with a resulting `READY` or `PROCESSING`. It gets
`INVALID_PROCESSING_STATE`, and the File keeps its previous consistent processing state.

#### SC-fu6w — Successful completion of processing

The operation moves the File to `READY` without a new error. The File becomes processed, gets the
completion time, and no longer contains the previous processing error.

### BR-fu0h — Processing status follows a closed state machine

The allowed transitions are `PENDING -> PROCESSING|FAILED`, `PROCESSING -> READY|FAILED`, and
`FAILED -> PENDING|PROCESSING`. `READY` is terminal for the processing pipeline: a repeated `READY`
is a no-op and keeps the original `processedAt`, and a transition from `READY` to another status
must return `INVALID_PROCESSING_TRANSITION`. A transition to `FAILED` requires a non-empty safe
`processingError`; a transition to `READY` is allowed only when the provider metadata and the
required prepared outputs are consistent with the resulting media type. The `processedAt` time is
created within the transactional durable boundary.

#### SC-fu0j — Repeated READY

An already ready File gets `processingStatus: READY` again. The position is a no-op, does not change
`processedAt`, and does not create `fileUpdated` merely because of the repeat.

#### SC-fu0k — Invalid rollback of READY

The operation tries to move a ready File back to `PENDING`. It gets `INVALID_PROCESSING_TRANSITION`,
and the state and timestamp are kept.

### BR-fu7p — Lifecycle supports only restoration and clearing of the deletion error

`restore` must atomically move a File from `SOFT_DELETED` to `ACTIVE` and clear `deletedAt`,
`deletingStartedAt`, and all deletion error fields. For `ACTIVE` or a missing deletion state it must
return `INVALID_STATE`, for `DELETING` `FILE_BEING_DELETED`, and for a missing File
`FILE_NOT_FOUND`. `clearError` must be allowed only for `SOFT_DELETED` with a non-empty
`deletionErrorCode` and clear the code, message, and `failedAt` without restoring the File; other
states get the same stable errors. Both operations must be atomic with their checkpoints.

A successful restore must start a new lifecycle generation. Any outstanding storage operation with
an uncertain result must keep restore unavailable, including after the deletion owner stops and
until a new authorized attempt confirms the outcome.

#### SC-fu7q — Restoring a file from the trash

The File is in `SOFT_DELETED` and has an error from a previous hard delete. Restore makes it
`ACTIVE` and clears `deletedAt` and all deletion diagnostics; an active read returns the File again.

#### SC-fu7s — Restore during deletion

The File is in `DELETING`. The lifecycle result contains `FILE_BEING_DELETED`, and the lock state
and the storage object do not change.

#### SC-fu7t — Clearing FATAL for a retry

The File stays `SOFT_DELETED` with `deletionErrorCode: FATAL`. `clearError` clears the diagnostic
fields but not `deletedAt`; after that, the File can again be selected for an explicit or scheduled
hard delete.

#### SC-fu7v — Clearing an error recorded by the collector

The File is `SOFT_DELETED` with a `RETRYABLE` error that the garbage collector recorded because the
organization of its project could not be resolved. `clearError` clears the diagnostic fields, and
the next scheduled run selects the File without waiting for the cooldown.

#### SC-fu7u — Clear error without an error

A soft-deleted File has no error code. The operation gets `INVALID_STATE`, changes nothing, and does
not claim a successful application.

### BR-fu8m — Prepared source operations keep the tenant and slot uniqueness

Source create and update must require two different active Files of the current project. `kind` and
`format` must be non-empty after trimming, at most 32 and 64 characters long, and stored in upper
case; `sortOrder` must be an integer from 0 to 10000, defaulting to `0`. For one media File, the
source File combination must be unique, as must the slot `(kind, sortOrder)`. Creating an existing
relation must return `ALREADY_EXISTS`, and an occupied slot `SOURCE_SLOT_OCCUPIED`. Update must
change only the passed values and require an existing relation. Delete must delete only an existing
relation and may accept an already soft-deleted source File, so as not to block cleanup.

#### SC-fu8n — Creating a prepared source

Two different active Files of the current project are linked with a valid kind and format. The
values are normalized to upper case, a missing sort order becomes `0`, and the result returns the
source.

#### SC-fu8p — Source of another tenant

`sourceFileId` points to a File of another project. The operation gets a safe `NOT_FOUND`, the
relation is not created, and the foreign metadata is not revealed.

#### SC-fu8q — The slot is already occupied

The media File already has another source with the same normalized kind and sort order. Create or
update gets `SOURCE_SLOT_OCCUPIED`, and neither the existing slot nor the new relation changes.

#### SC-fu8r — Deleting a relation with a soft-deleted source

The source File is already in the trash, but the prepared source relation exists. Delete
successfully removes the relation, returns the ID of the source File, and thereby removes the block
on its future hard delete.

### BR-fu0r — Preview and source relations do not form cycles

Before setting a non-null `previewFileId`, the workflow must make sure that following preview
references from the target does not lead back to the File being changed. Before a source
create/update, it must make sure that adding the directed edge media File -> source File does not
create a path back to the media File. The check is limited to the same asset group, is performed in
the write transaction, and must be protected against concurrent creation of a second edge. A
detected cycle returns `CYCLIC_MEDIA_REFERENCE` without a partial write.

#### SC-fu0s — Indirect preview cycle

Image A already references Image B via a preview chain, and the operation tries to link B to A. The
position gets `CYCLIC_MEDIA_REFERENCE`, and both previous references are kept.

#### SC-fu0t — Concurrent source cycle

Two commands simultaneously create opposite source relations between Files. The serialized check
allows committing at most one edge; the second command gets a cycle error.

### BR-fu9d — Results and the event reflect only applied changes

For each started position, the operation result must contain the type `fields`, `lifecycle`, or
`source`, the `applied` flag, an optional entity ID, a nullable source read model, and errors with
the full prefix of the original operation. The final `userErrors` must be the concatenation of the
result errors in the original order. If at least one position actually changed the state, the
workflow must, after the commits, publish exactly one `fileUpdated` with `fileId`, `projectId`, and
an ordered `changedOperationTypes`. The array must contain one element per applied position, keep
the original order, and allow a repeated type. The tenant context, File subject, actor, and
`emitKey: file:<fileId>` must match the command. The `aggregate-mutation` audit envelope of version
`1` for the `fileUpdate` command must include only applied changes with their original positions and
paths. A fully unsuccessful batch and a no-op must not publish an event.

#### SC-fu9e — Partially successful payload

One fields position is applied, and a source position got a business error. The payload contains the
File, both results, and the error of the second position; one event and the audit describe only
fields.

#### SC-fu9f — Fully unsuccessful batch

All positions get lifecycle or source errors. The payload returns the File and the unapplied
results, but there is no `fileUpdated`.

#### SC-fu9g — Publication failure after several changes

The local positions are committed, but Events is temporarily unavailable. Resuming restores the
stored facts of the changes, does not re-execute the positions, and publishes one event with the
same audit.

### BR-fu0v — Update has short-term idempotency of the ordered batch

A public start must use a `time-window` of 5000 milliseconds with the tenant, `fileId`, the
`fileUpdate` operation, and the normalized ordered list of operations. Reordering positions makes a
different command; actor, request ID, and timestamp are not part of the content. A retry within the
window must get the stored results without a repeated write, a timestamp change, or a second event;
after the window the command is evaluated against the current state.

#### SC-fu0w — Update retry after a lost response

The client repeats a partially successful ordered batch within five seconds. The payload, results,
and errors match, and the applied positions and the event exist as a single instance.

### BR-fuc9 — Independent operations have durable results

Validation and each operation position have separate command results. The service commits a position
with its result and preserves the outcomes of other positions on a business refusal.

#### SC-fuc9 — A committed position is retried

A retry with the same command identity reuses the recorded position and continues pending effects
without applying that position again.

### BR-fug9 — Restore respects the deletion claim

A restore may transition a soft-deleted file only while garbage collection has no active claim.
Claim validation preserves the full timestamp precision of the database.

A restore must remain blocked while the deletion owner is active or its status is unknown, even when
the lease is older than six hours.

#### SC-fug9 — Restore waits behind garbage collection

A committed claim prevents the waiting restore. If the claim rolls back, restore may proceed.

### BR-mru7 — Restoration respects active source identity

Restoring an older upload must report RESTORE_CONFLICT when a newer file already owns the active
source URL or request identity. Both physical objects must remain unchanged.

#### SC-mru7 — Reimport before restore

An image is trashed and imported again with the same bytes. Restoring the first file reports
RESTORE_CONFLICT. Deleting the old file leaves the newer object readable.
