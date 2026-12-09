---
title: Uploading images by URL as a standalone Media command
status: accepted
related:
  - specs/docs/patterns/admin-aggregate-mutations
  - specs/docs/packages/workflow-runtime/transactional-steps
---

# Uploading images by URL as a standalone Media command

## Command and aggregate boundaries

`File` is the root of a media resource. Its sources and deletion state belong to it; changes to an
existing file go through `fileUpdate`, deletion through `fileDelete`. An asset group defines the
library owner and the search scope, but does not turn all files of a project into a single root with
a shared change queue.

`fileUploadFromUrl` is a standalone batch command for fetching images from external sources. It
creates new Files or returns the active File for the source URL without changing its fields, sources
or lifecycle. The upload job stores the command's admission, items and results. Attaching a file to
a domain entity remains an operation of that entity's root.

A separate mutation name is a justified exception to
[[specs/docs/patterns/admin-aggregate-mutations]]: before the image is fetched there is no
identifier of the new File, and reuse does not perform an update. The command does not use the bulk
update, fencing and supersession contract: different batches do not replace edits of existing roots.

## Admission, queue and idempotency

The accepted contract `specs/canonical/services/media/file-upload-from-url.md` requires a persistent
`requestKey`: a lost response must be recoverable regardless of the five-second window. Therefore
the command uses the durable identity `(organizationId, projectId, requestKey)` rather than the
standard `time-window` of root create/update/delete. Repeating the list returns the existing job; a
different list is rejected. A new key denotes a new command but does not cancel File reuse.

The admission workflow has a separate transport identity with normalized URLs, requestKey and
actorId. The broker binds the request hash to the trusted authorization subject, so a request from
another staff member gets a separate admission workflow. The actor is not part of the job identity.
A transactional script atomically creates the job and its items and returns whether it owns the
admission. Only the workflow that created the job starts the children; the others wait for the
stored `admitted` flag. This flag is recorded after all children have been durably accepted, before
the mutation response.

Admission runs directly in the API runtime; items run in `background_operations`. The
`aggregate_mutations` queue is intended for update/delete of existing roots. Concurrent creation for
the same URL is serialized by a local content-identity lock at commit and does not change the active
File. `activity_revision` is used only for notifications and is not a CAS precondition for writes.

## Implementation ownership and events

The coordinator, the item handler and ingest live in separate folders with their own immutable DTOs
and scripts. The workflow controls the sequence, scripts access repositories; writes are performed
inside `@TransactionalStep()`. Scripts are not used by other workflows. Shared retry mechanisms
without business contracts live in `@zaytra/workflow-runtime`.

Ingest owns File creation and publishes `fileCreated` via `events.emit` after commit. The audit
describes the File that was actually created and is built from the transactional script result.
Reuse does not publish an event. A subscription to job progress does not replace the domain event
and audit. The contract also applies to CSV import, which uses the same ingest workflow.

## Errors and recovery

Only explicitly classified source failures — a forbidden address, an HTTP error, a timeout, source
unavailability, an unsupported type, size or an invalid redirect — move an item to `FAILED` with a
safe code. They use the shared `KernelError` and the serializable `OperationError`.

Transient internal database and S3 errors are retried in ingest at fresh durable boundaries;
transport and event delivery errors are retried with the same child identity. An unclassified
infrastructure error exits the workflow and keeps the item in `PROCESSING` for diagnostics and
recovery; it is not declared a failed download.

The created File is kept if event publication fails. Replay returns the stored commit result, so
ingest repeats the publication of the same event without creating a second File and without losing
the audit. Signed URLs, access parameters and the object key do not end up in the audit.
