---
id: "3z04"
type: feature
title: "`fileHardDelete` workflow"
status: verified
service: media
owners:
  - media
parent: "[[specs/canonical/services/media/index]]"
related:
  - "[[specs/canonical/services/media/known-issue-delete-deadline]]"
implementation:
  - services/media/src/repositories/FileDeletionStateRepository.ts
  - services/media/src/repositories/models/fileDeletionStates.ts
  - services/media/src/lifecycle/requestRemoval.ts
  - services/media/src/lifecycle/storageAttempt.ts
  - services/media/src/infrastructure/S3Client.ts
  - services/media/src/infrastructure/s3/deleteOnce.ts
  - services/media/src/repositories/FileBackRefRepository.ts
  - services/media/src/workflows/file-hard-delete/FileHardDeleteWorkflow.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---

## Requirements

### BR-hd1a — Hard delete is available only to internal durable orchestration

`fileHardDelete` must accept an internal stable `fileId` only from a trusted workflow or the
scheduled media GC and must not be directly accessible to a public GraphQL client. The caller must
have already moved the File to `SOFT_DELETED`; the workflow ID must depend deterministically on the
File, so that a retry of one deletion joins the same execution. The absence of a user context must
not widen the deletion scope beyond the found File and its asset group.

#### SC-hd1b — Start after a permanent delete

`fileDelete` commits `SOFT_DELETED` and starts a child hard delete for the same internal ID. The
second workflow does not accept an owner or an arbitrary object key from a public client.

#### SC-hd1c — Retry of the internal start

GC and an explicit permanent delete address the same File almost simultaneously. The stable identity
and the conditional lifecycle lock do not allow two independent physical deletions.

### BR-hd2v — An invalid initial state ends with a safe skip

Before locking, the workflow must read the File together with its asset group and deletion state. A
missing File must return `deleted: false, skipped: file_not_found`; a missing asset group
`asset_group_not_found`; a missing lifecycle record `no_deletion_state`; a state other than
`SOFT_DELETED` `wrong_state:<state>`. The presence of `deletionErrorCode: FATAL` must return
`fatal_error` before a new attempt. Each skip must be a no-op without deleting the object or local
records, starting cleanup, or publishing an event.

#### SC-hd2w — The File is already permanently deleted

A repeated start finds neither the File nor a matching permanent deletion receipt. The result
reports `file_not_found`, the external storage is not called, and no repeated `fileHardDeleted` is
created.

#### SC-hd2x — The File was restored before the hard delete started

The lifecycle is `ACTIVE` again. The workflow returns `wrong_state:ACTIVE`, does not change the
File, and does not delete its physical object.

#### SC-hd2y — Unresolved FATAL error

A soft-deleted File has `deletionErrorCode: FATAL`. The workflow returns `fatal_error`; a new
attempt is allowed only after an explicit `clearError` lifecycle operation.

### BR-hd3n — The right to delete is acquired by a conditional lifecycle transition

Before any irreversible action, the workflow must atomically perform the conditional transition
`SOFT_DELETED -> DELETING`, clear the previous error fields, and store the actual
`deletingStartedAt` together with the durable workflow ID of the current attempt as the deletion
lease. If the condition no longer holds, the result must be `deleted: false, skipped: busy`. Before
accessing the object storage, the lock must be reconfirmed by an exact match of File, state, and
`deletingStartedAt`; a lost row or a changed state or timestamp must return `lock_lost` without an
external deletion. A restore or another hard delete attempt must not successfully change the
lifecycle while the lock is held. The timeout and retry policy of the external S3 step must not
allow one attempt to continue I/O after the lease expires; if the remaining lease is insufficient
for a new attempt, the workflow must renew the lease conditionally on the previous fence or finish
without an external call.

Each authorization, rejection, takeover and finalization must match the file, lifecycle generation,
`DELETING` state, workflow ID, attempt ID and exact start time at microsecond precision. A workflow
must compare its live identity to its recorded claim. A stale owner must not release the claim or
affect the charge.

#### SC-md12 — A workflow fork inherits an earlier claim

A fork resumes from the successful claim of the original execution. Its workflow ID differs. It
cannot issue a storage request, reject the claim or finalize the removal.

#### SC-hd3p — Successful lock acquisition

The File is in `SOFT_DELETED` without a concurrent owner. The conditional transition commits
`DELETING` and the timestamp, after which the workflow continues the deletion checks.

#### SC-hd3q — Two concurrent hard deletes

Two executions try to acquire the File simultaneously. Exactly one moves it to `DELETING`; the
second gets `busy` and does not access S3.

#### SC-hd3r — GC reset a stale lock

Before the physical deletion, the state changed from `DELETING` to `SOFT_DELETED` and the timestamp
was cleared. The lock check returns `lock_lost`, and the object and File are kept.

### BR-hd4e — A File with active external references is not permanently deleted

After acquiring the lock, the workflow must check all canonical active references to the File,
including prepared source, preview, and references of other bounded contexts from the media usage
index. The presence of at least one active link must block the hard delete as a fatal domain error:
the File stays in the trash, and the lifecycle returns to `SOFT_DELETED` with
`deletionErrorCode: FATAL`, `failedAt`, and a safe diagnostic message. Deleting a File that is the
main `mediaFileId` may cascade-delete the source relations it owns, but must not delete the source
Files themselves.

Media must treat each attachment ID on a file reference as an independent reason to retain the file.
Linking the same attachment twice is idempotent. Unlinking a single reference must match its
attachment ID. Unversioned single and batch unlinks must leave versioned references in place.

Creating a single link, a batch of links, a preview or a prepared source must serialize with
deletion of the referenced file. The worker must check active use while holding the file lock at
acquisition, before each storage attempt and again at local removal.

#### SC-md18 — A reference races with deletion

A new reference wins the file lock. The worker finds it and leaves the object intact. When deletion
wins, the competing link or graph update cannot point to the removed file.

#### SC-av7r — A delayed avatar unlink cannot release a newer attachment

IAM links the same file to the same user under two attachment IDs. Releasing the first attachment
twice leaves one active reference, which continues to block permanent deletion.

#### SC-hd4f — A prepared source is still in use

A soft-deleted File serves as a source for one or more media Files. The hard delete does not delete
the canonical record and the object, records FATAL diagnostics, and excludes the File from automatic
GC retries until the links are manually fixed and the error is cleared.

#### SC-hd4g — A main media File is deleted

The target File has its own list of prepared sources but is not itself used as a source. Its
relations are deleted together with the main File, while the source Files are kept as standalone
records.

#### SC-hd4h — The File is used by an entity of another bounded context

The usage index contains an active reference from an entity or profile to the File. The hard delete
does not delete the object or the canonical record, and returns the lifecycle to `SOFT_DELETED` with
`FATAL` and the safe reason `FILE_IN_USE` without the ID of the using entity.

### BR-hd5t — The physical object is deleted idempotently by stored metadata

Only confirmed physical absence must permit storage release for a managed file.

For the `S3` provider, the workflow must resolve the linked S3 metadata and a non-deleted Bucket
before the external step. Missing metadata or Bucket is a FATAL error and must not lead to a
deletion attempt by a presumed name or key. After the lock is confirmed, a separate durable external
step must delete exactly `objectKey` from `bucketName`. A storage response of "object not found"
must be treated as the reached state and allow the local deletion to continue. For external
providers, the workflow must not try to delete the remote provider resource or use S3.

Each authorization must permit at most one network request. A redirect or a transient error must not
trigger another request under that authorization. After a retry delay the worker must reconfirm the
complete claim, remaining lease, active references and address. The deadline must cover signing,
connection and response consumption and leave time before lease expiry. Diagnostics must omit
credentials, object addresses and response payloads.

#### SC-md14 — A redirect or incomplete response cannot authorize removal

The provider responds with a redirect or stalls after sending headers. The worker contacts no second
address and stops waiting at the deadline. A late success cannot release capacity.

#### SC-md15 — Ownership changes during backoff

The provider rejects one request with a transient error. A replacement claims the file during the
delay. The original worker sends no further request. With the original claim still in place the next
request requires a new authorization.

#### SC-hd5u — Deleting an existing S3 object

The File has consistent S3 metadata and Bucket, and the lock is valid. The workflow deletes exactly
the specified object and then proceeds to the local transaction.

#### SC-hd5w — The S3 object is already gone

The storage responds `NoSuchKey`, `NotFound`, or `NoSuchObject`. The step is considered successful,
because the required physical state is reached, and the local File may be deleted.

#### SC-hd5x — S3 metadata is missing

A File of provider `S3` has no linked metadata. The workflow does not build a key from the URL,
returns the lifecycle to `SOFT_DELETED` with a FATAL error, and keeps the File for manual fixing.

#### SC-hd5y — Deleting external media

A File of provider `YOUTUBE`, `VIMEO`, or `URL` passed the checks. The workflow does not call the
external provider API and deletes only the canonical records owned by Zaytra.

### BR-hd6r — The canonical File is deleted atomically after the physical object

The same commit must release the managed bytes of the verified organization exactly once.

After a successful external step, the local transaction must reconfirm the exact match of `fileId`,
the `DELETING` state, and the stored `deletingStartedAt` of the current attempt. Only then must it
delete the File and all rows it owns with cascade semantics: deletion state, S3 or external
metadata, back-references, and relations in which it is the main media File; preview references from
other Files must become `null`. The transaction must not delete the asset group, Bucket, other
Files, or prepared source Files. A retry after the object is deleted but before the local commit
must safely accept the absence of the object and repeat only the incomplete local transaction.

#### SC-hd6s — Full local cleanup of an S3 File

The object is deleted, then the transaction deletes the File and its dependent metadata, lifecycle,
and back-references. The Bucket, asset group, and neighboring Files are kept.

#### SC-hd6t — Database failure after the object is deleted

The S3 delete completed, but the local transaction rolled back. On resumption, the repeated S3
delete treats the absence as success, and the File is deleted in one atomic transaction without
partial dependencies.

#### SC-hd6u — A delayed response arrives after transfer to another owner

A delayed response reaches an obsolete attempt. The final transaction verifies the exact timestamp,
workflow, attempt and lifecycle generation. It makes no changes. The storage outcome remains
protected against restoration until confirmed by an authorized attempt.

### BR-hd7p — Classify known failures and preserve uncertain physical outcomes

Uncertain removal must preserve the entire storage charge.

A definitive rejection before removal must conditionally return the current claim to `SOFT_DELETED`
and record the time and a safe diagnostic. Missing metadata, active references, `AccessDenied`,
`InvalidAccessKeyId`, `SignatureDoesNotMatch` and `NoSuchBucket` are `FATAL`. A confirmed transient
rejection is `RETRYABLE`. A timeout, worker interruption or ambiguous response after storage
authorization must leave the file in `DELETING`. Only a fenced recovery may resume the immutable
address. A stale rollback must have no effect.

A rejection may reopen the trash only if it identifies the sole outstanding request and there was no
earlier uncertain storage outcome. Retrying an uncertain operation must preserve this protection
across ownership transfers.

#### SC-md17 — A stale rejection arrives after re-entry

A second worker resumes an authorized request with no recorded result. A late rejection of the
original request cannot release the file. Changing the start by one microsecond, the generation, the
attempt or the workflow also invalidates the old authorization.

#### SC-hd7q — Transient S3 error

The provider rejects the operation due to throttling. The File returns to `SOFT_DELETED` with
`RETRYABLE` and the error time. GC respects the cooldown.

#### SC-hd7r — S3 authorization error

The storage responds `AccessDenied`. The File stays in the trash with `FATAL`, and automatic retries
stop until a manual fix and `clearError`.

#### SC-hd7s — The state changed before rollback

After the error, the record no longer belongs to this `DELETING` transition. The conditional
rollback does not change the new state and does not erase the diagnostics of another execution.

### BR-hd8m — Cleanup is started only after the permanent deletion

After the canonical File is successfully deleted, the workflow must durably start
`media.fileDeleteCleanup` with `fileId`, the verified owner identity of the original asset group,
and the `organizationId` verified before the canonical File was deleted. The start must have stable
`stepId` and `callId`, so that a retry does not create a second cleanup. The hard delete result must
be `{ deleted: true }` only after a successful cleanup, meaning acceptance of `fileHardDeleted` by
the Events service; each preliminary skip returns `deleted: false` with a reason. A transient
cleanup error must be retried as an incomplete child call. An exhausted error must not recreate the
already permanently deleted File or turn into `{ deleted: true }`, but must end the parent with an
operator error with the diagnostics preserved.

#### SC-hd8n — Successful hard delete

The physical and local stages are completed. One cleanup gets the ID of the deleted File and the
owner context, after which the hard delete returns `deleted: true`.

#### SC-hd8p — Retry after cleanup was started

The workflow resumes at the child call. It joins the same cleanup by its stable identity and does
not publish a second hard delete event.

#### SC-hd8q — Cleanup exhausted its retries

The canonical File is already deleted, but Events did not accept the event after the configured
retries. The hard delete ends with an operator error, does not report `deleted: true`, and does not
restore the File; a manual resumption continues the same cleanup identity.

### BR-lg02 — Active organization logos prevent deletion

A delayed preparation fenced by an earlier explicit cancellation must not block file deletion. A
release for an unknown attachment without that intent must fail.

Media must preserve files while a prepared or committed logo attachment is active.

#### SC-lg02 — A pending attachment protects its file

An organization prepares a logo and IAM has not returned a decision. A deletion attempt leaves the
file and its physical reference intact.

#### SC-hd47 — An attachment wins the file lock

A logo attachment commits while permanent removal waits for the file lock. The reference check sees
the committed attachment and no storage removal is authorized.

### BR-md88 — A permanent deletion receipt survives removal

Receipt replay must neither release bytes again nor affect another owner.

Each finalization must commit the verified owner, organization, lifecycle generation, workflow
identity and pending event in the same transaction as the File deletion. Only acceptance by Events
may acknowledge the receipt. A retry must require a matching generation and organization.

#### SC-md88 — Response lost after local deletion

The worker stops after commit. A retry reads the receipt and resumes publication without repeating
the storage call. Once acknowledged, the same request returns success from the receipt.
