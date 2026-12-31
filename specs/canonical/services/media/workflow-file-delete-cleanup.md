---
id: "3uvn"
type: feature
title: "`fileDeleteCleanup` workflow"
status: verified
service: media
owners:
  - media
parent: "[[specs/canonical/services/media/index]]"
related:
  - "[[specs/canonical/services/media/known-issue-gc-starvation]]"
implementation:
  - services/media/src/workflows/file-delete-cleanup/FileDeleteCleanupWorkflow.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---

## Requirements

### BR-cl1a — Cleanup accepts only a verified context of a deleted File

`fileDeleteCleanup` must be started only as a child workflow after a successful permanent deletion
of a File. The input must contain the immutable `fileId`, `ownerType`, `ownerId`, and the verified
`organizationId`, stored before the canonical record was deleted. This identity is used only for the
event context and diagnostics; cleanup must not perform a global lookup of the already deleted File
or accept arbitrary data from a public client.

#### SC-cl1b — Start after a local hard delete

The parent stored the owner identity before deleting the File and passed it to cleanup. Cleanup does
not try to read the missing File again and proceeds to building the event.

#### SC-cl1c — Direct public call

A client tries to call cleanup outside the trusted parent. The call is rejected before the event is
published and is not usable as a way to create a false `fileHardDeleted`.

### BR-cl2v — The event organization is verified before the File is deleted

Before the local hard delete, the parent must determine the organization of the File and store it in
the cleanup input. `ownerId` may equal `organizationId` only when `ownerType: organization`; for
`project` and `user_profile` the parent must verify the link to the organization before deletion.
Cleanup must not re-resolve the already deleted owner via a global lookup. An empty or contradictory
owner identity must be rejected before the permanent deletion; a conflict detected on replay ends
the publication as requiring attention and does not substitute a project/user ID into the
organization field.

#### SC-cl2w — The File belonged to an organization

The owner has type `organization`, and its ID is verified. The event uses this ID as
`context.organizationId`.

#### SC-cl2x — The File belonged to a project

The owner has type `project`. The event uses the organization of the verified project, stored by the
parent before deletion, rather than `projectId`, and keeps the project identity only in the allowed
context or diagnostic fields.

#### SC-cl2y — The organization cannot be determined

The stored identity is empty or contradictory. Cleanup does not publish an event with a false
tenant, returns `success: false, needsAttention: true`, and leaves operator diagnostics.

### BR-cl3n — `fileHardDeleted` contains a minimal safe contract

Cleanup must durably publish exactly one `fileHardDeleted` event. The payload must contain only
`fileId`; the context the verified `organizationId`; the subject `{ type: file, id: fileId }`; the
actor `{ type: service }`; and `emitKey` must be `file:hardDeleted:<fileId>`. The owner type and ID
may be used in the structured log, but must not be added to the payload as unverified tenant data or
reveal deleted File metadata.

#### SC-cl3p — Publishing the hard delete event

The owner context is verified. Events stores one `fileHardDeleted` for the File subject with a
minimal payload, a service actor, and a stable emit key.

#### SC-cl3q — Publication retry

Cleanup resumes after an unclear response from Events. Each retry has a distinct durable attempt
and the same emit key. Events stores a single publication.

### BR-cl4e — Cleanup identity is deterministic per File

Cleanup must use the durable receipt keyed by File and verified against its deletion generation.
A new execution can resume pending publication after exhaustion of the previous child. Replaying
an acknowledged receipt must return its stored success. A different owner identity for an
already existing workflow ID must not change the stored tenant context or create an event for
another organization.

#### SC-cl4f — Two starts of the same cleanup

The parent repeats the child call with the same File. Both calls get one durable result, and Events
sees one public deletion event. For a project File, cleanup first publishes the private
`projectFilePurged` fact with the original project, application time and sequence from the
deletion receipt. A retry after either acknowledgement is lost preserves both publication
identities. The public event still contains only the File ID in its payload.

#### SC-cl4g — Conflicting retry of the owner context

A retry for the same File contains a different owner identity. The stored original input is not
replaced, the event is not moved between tenants, and the conflict becomes a diagnosable error.

### BR-cl5t — A cleanup failure does not restore the deleted File

A transient publication error must be retried by a separate side-effect step with bounded backoff
and the same event identity. After retries are exhausted, cleanup must record operator-visible
diagnostics with `fileId`, the workflow ID, and a safe message, return
`{ success: false, needsAttention: true }`, and not try to recreate the File, S3 object, or
lifecycle; the parent must not interpret such a result as a successful hard delete. Success must
return `{ success: true }` only after the event is accepted by `events.emit`; waiting for all its
subscribers to complete is not required. An unsuccessful result must not be masked as a successful
publication.

#### SC-cl5u — Events accepted the event

The event is stored and immediate delivery is started according to the Events contract. Cleanup
returns `success: true`, even if individual subscribers will be processed asynchronously later.

#### SC-cl5w — Events is unavailable

Publication temporarily fails and is retried with the same emit key. If the retry policy is
exhausted, cleanup returns `success: false, needsAttention: true`, the log allows finding the File
and the execution, the parent remains unsuccessful, and the permanently deleted File is not
restored.

### BR-de47 — Publication identity survives a lost acknowledgement

Every publication attempt for one receipt must use the same event command identity, including
attempts made by different cleanup workflows or by the collector.

#### SC-de47 — Cleanup restarts after acceptance

The event service accepts a deletion and the response is lost. A new cleanup workflow submits the
same command for the same file generation. Only one event is accepted.
