---
id: "5320"
type: feature
title: "`fileGarbageCollector` workflow"
service: media
owners:
  - media
parent: "[[specs/canonical/services/media/index]]"
related:
  - "[[specs/canonical/services/media/known-issue-gc-starvation]]"
  - "[[specs/canonical/services/media/known-issue-delete-deadline]]"
implementation:
  - services/media/migrations/domains/9100_deletion/9100_deletion__recovery.sql
  - services/media/src/repositories/CollectionRepository.ts
  - services/media/src/repositories/models/deletionScan.ts
  - services/media/src/lifecycle/deletionOwner.ts
  - services/media/src/lifecycle/ProfileCollection.ts
  - services/media/src/lifecycle/retention.ts
  - services/media/src/workflows/file-garbage-collector/FileGarbageCollectorWorkflow.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---

## Requirements

### BR-gc1a — The collector runs as an internal scheduled workflow

`fileGarbageCollector` must be started by the internal scheduler once an hour without user input and
without a public GraphQL entry point. If the media kernel is not initialized yet, the scheduler must
skip the run without reading or changing the lifecycle. Each actual scheduled execution must have a
separate diagnosable workflow identity; a retry of the same execution must not duplicate already
stored child calls.

#### SC-gc1b — Hourly run after initialization

The kernel is ready, and the scheduled interval arrives. The scheduler starts one workflow, which
runs both GC phases and returns their counters; the scheduler does not wait for the result.

#### SC-gc1c — The kernel is not ready

The interval arrives before media is initialized. The scheduler logs a warning and does not reset
`DELETING`, does not select Files, and does not start a hard delete.

### BR-gc0h — The scheduled interval has a single UTC identity and an overlap policy

Each hourly slot must be defined by a truncated UTC timestamp. Before starting, the scheduler must
claim the scheduled task slot per BR-q4m0 (task `media.fileGarbageCollectorGlobal`, scope `global`,
bucket the start of the UTC hour); only the one whose attempt to claim the slot succeeded may start.
A slot already held by an active lease or completed must not be started again, neither by a repeated
tick nor by another scheduler instance, including after the DBOS history has been deleted; the start
decision and further scheduler work must not rely on DBOS status, history, or result. The workflow
identity is derived from the slot and attempt number, and the slot with the attempt is passed in the
workflow input. As its last step, the workflow must mark the slot of its attempt as completed. The
slot lease must be shorter than an hour and longer than one pass.

Only one GC coordinator may run at a time: the runs of all slots share one global queue partition
with a concurrency of one, so a run whose previous slot is still running must wait in the queue
without reading or changing the lifecycle, and then evaluate the remaining work. A slot missed
during downtime must not be started retroactively with a new cutoff time.

#### SC-gc0j — Two scheduler ticks of the same slot

Two scheduler instances start the same UTC slot. Only one of them claims the slot and starts the
workflow; the second starts nothing, and the phases and child calls run in a single instance.

#### SC-gc0m — The DBOS history is already deleted

The GC of the 10:00 slot completed, marked the slot as completed, and its DBOS history record was
deleted. A repeated tick of the same slot after a process restart finds the slot completed and does
not start GC.

#### SC-gc0k — The previous GC is still running

The next slot arrives while a coordinator is active. The new run waits in the queue until the active
one ends, does not reset the lock, and does not create a concurrent traversal of candidates.

### BR-gc2v — One run uses a consistent time snapshot

The actual start time must be obtained inside the durable boundary and used as a stable basis for
all cutoffs of one execution: six hours for a stale lock, thirty days for retention, and six hours
for the cooldown of a retryable error. Resuming the same workflow must not shift the cutoffs and
include newer Files just because of replay. The comparison must be strict: a record becomes eligible
after the corresponding interval has fully elapsed.

#### SC-gc2w — Resuming several hours later

GC started running and was stopped, then the same workflow resumed later. It uses the original time
snapshot and does not capture a File that crossed the 30-day boundary only during the pause.

#### SC-gc2x — Retention boundary time

The File's `deletedAt` exactly equals the thirty-day cutoff. In the current run the File is not yet
selected; it becomes a candidate after retention is strictly exceeded.

### BR-gc3n — Recover expired claims only after the owner has stopped

Collection must consider a deletion claim only when its start is strictly more than six hours before
the stable run time. A successful lookup in the owning workflow database must show a completed owner
or no retained record. Active, queued, delayed, cancelled, exhausted and unknown executions must
retain their claims. A failed lookup must leave the file unchanged and produce a diagnostic.

A reset must match the observed file, lifecycle generation, `DELETING` state, workflow ID, attempt
ID and exact start instant. It must recheck the age and absence of a pending storage request in the
same mutation. A successful reset must revoke the attempt, set `SOFT_DELETED` and `RETRYABLE`, clear
the start time and record `stuck deleting timeout` and the actual failure time. The new six-hour
cooldown applies from this failure. Only successful resets count toward `stuckReset`.

An authorized storage operation with no confirmed outcome must remain irreversible. Recovery must
recheck the owner, age and exact claim before transferring it to a new attempt on the same address.
Missing workflow history must never count as confirmation of storage success.

#### SC-md11 — History expires before the deletion claim

A completed owner's history disappears after one minute. At six hours the claim remains unchanged.
One microsecond later a successful lookup finds no record and the unissued claim returns to the
trash. A failed lookup, cancellation or exhausted execution leaves the same claim in place.

#### SC-gc3p — Resetting a stuck deletion

A worker stopped before storage authorization more than six hours ago. GC returns the File to the
trash with retryable diagnostics; an immediate hard delete is not started until the new cooldown
expires.

#### SC-gc3q — An active lock is not reset

A hard delete has been running for less than six hours. GC does not change the state or timestamp
and does not hand the File over to another execution.

#### SC-gc3s — The status of the old attempt is unknown

The lease is older than six hours, but DBOS status is unavailable or does not allow ruling out an
active external step. GC skips the File, records diagnostics, and does not create an opportunity for
restoration during an unconfirmed S3 delete.

### BR-md13 — A bounded recovery scan advances past skipped claims

The collector must examine at most ten pages of 100 expired claims per run in ascending order of
exact start time and file ID. Each completed page must advance the durable position through all
examined claims, including skipped owners. The position must survive a restart at the page limit and
clear at exhaustion. A delayed collector must not overwrite newer progress. A restart before the
page is recorded must allow safe reprocessing.

#### SC-md13 — More than a thousand owners remain active

The first thousand claims share one start time and have active owners. The next run resumes after
the last examined ID and reaches a stopped owner. A stale progress write fails and the next
traversal can return to the beginning.

#### SC-gc3r — Limit of stuck records

More than 1000 lifecycle records qualify. One run resets at most 1000 in deterministic order and
leaves the rest to the next hourly run.

### BR-gc4e — Only Files past retention and cooldown are selected for hard delete

For ordinary library trash the second phase must select only Files with state `SOFT_DELETED` and
`deletedAt` older than thirty days. A File without a deletion error, or with `RETRYABLE`, a
non-empty `failedAt`, and an error older than six hours, is eligible. A File with `FATAL`, a fresh
retryable error, a missing `failedAt`, another lifecycle, or unexpired retention must be excluded.
Candidates must be ordered by `deletedAt`, then `fileId`, and passed to `media.fileHardDelete`; GC
itself must not delete the S3 object or the local File directly.

The hard delete must recheck the generation, retention and failure cooldown under the file lock
using the original run time. A previous selection must not override a restore or a new failure.

#### SC-md16 — A file changes between selection and acquisition

After selection the user restores the file and moves it to the trash again. The old selection cannot
claim the new lifecycle. In a separate run, a new retryable failure in the same lifecycle also
prevents the old selection from deleting the file.

#### SC-gc4f — Clean File after retention

The File was soft-deleted more than thirty days ago and has no deletion error. GC selects it and
starts a hard delete.

#### SC-gc4g — Retryable after cooldown

The previous transient error happened more than six hours ago. The File is selected again, and the
hard delete gets an opportunity to acquire a new lock.

#### SC-gc4h — FATAL requires an administrator

The File has `FATAL`. Hourly runs do not select it until an administrator fixes the cause and runs
the `clearError` lifecycle operation.

#### SC-gc4i — Fresh retryable error

Less than six hours have passed since a transient failure. The File stays in the trash and does not
cause frequent repeated storage requests.

### BR-gc5t — Processing is bounded and isolates the error of one File

An unresolved or mismatched project owner must defer disposal and release. A repeated collection
after confirmed disposal must not free additional capacity.

GC must read candidates in batches of at most 100, process at most ten child hard deletes
concurrently within one batch, and perform at most 50 non-empty candidate batches per run. Profile
disposal, pending receipts, trash and expired files must share this limit. Recovery of stale claims
has the separate scan limit in BR-md13. An empty batch must immediately end the phase. A start or
execution error of one File must be logged with its ID and must not stop other elements of the batch.
A reached limit must be diagnosable, and the remaining work must pass to the next scheduled run.

Before starting a project file deletion, Media must resolve the original organization through IAM,
even for a closed project. A missing binding must skip that file and record a `RETRYABLE` deletion
error on it, so that the cooldown excludes it from the following batches and it cannot hold back
later candidates. Child workflow calls must preserve input order on replay regardless of lookup
latency.

#### SC-gc5u — Error of one candidate

One hard delete fails, and the other candidates are available. GC continues processing them with
bounded concurrency and does not report that the failed File was deleted.

#### SC-gc5y — The organization of a candidate cannot be resolved

IAM returns no organization for the project of the oldest candidates. GC starts no hard delete for
them and records a retryable error. The next batch of the same run selects the candidates after
them, and the skipped Files become eligible again after the cooldown.

#### SC-gc5w — The hard delete limit is reached

After 50 non-empty batches there are still candidates. The current run stops selecting, logs limit
diagnostics, and does not lose the remaining lifecycle records for the next hour.

#### SC-gc5x — More candidates than the concurrency limit

A batch contains 100 Files. At most ten child workflows run concurrently, but each element of the
batch gets an attempt regardless of a neighbor's error.

#### SC-m4gc — Interrupted removal

An interrupted delete leaves storage charged. A collector unable to confirm ownership defers it. A
later confirmed removal releases the original organization's bytes once. Retrying collection leaves
the other organization's equal-sized object charged.

### BR-gc6r — The result and diagnostics reflect the batches actually processed

A successful result must contain `stuckReset`, the exact number of lifecycle records reset by the
first phase; `batchesProcessed`, the number of non-empty candidate batches; `attempted`, the number
of started child workflows and platform profile removals; and `deleted`, `skipped`, and `failed`,
their mutually exclusive outcomes. `attempted = deleted + skipped + failed` must hold. The batch
counter must not be presented as the number of deleted Files. A run with no work must return zeros
in all counters. Logs must allow distinguishing reset locks, errors of a specific File, and reaching
the limit, without revealing object keys or CDN/S3 secrets.

#### SC-gc6s — No work

There are no stuck locks and no candidates past retention. The workflow returns zeros for
`stuckReset`, `batchesProcessed`, `attempted`, `deleted`, `skipped`, and `failed` and does not start
child deletions.

#### SC-gc6t — A batch contains a skip

GC passed a non-empty batch, but one File changed its lifecycle before the hard delete acquired it.
The batch is counted in `batchesProcessed`, the child result increments `attempted` and `skipped`,
and `deleted` does not claim the deletion of this File.

### BR-mgc8 — Private retention is independent of library trash

Expired private documents must immediately stop granting reads. Collection must recheck references
under the file lock, retain attached documents, and collect detached expired documents and unclaimed
evidence older than 24 hours independently of public trash retention. A deletion with an uncertain
storage result must remain protected until its storage operation is reconciled.

#### SC-mgc8 — Protected expired document

An attached document expires. A new read is refused and collection retains the object. After
release, the next eligible collection removes it using the ordinary permanent deletion protocol.

#### SC-mgc9 — Interrupted storage operation

A worker stops after sending a removal. Restore is refused. Recovery resumes deletion against the
same immutable address and records event acceptance once.

### BR-pc47 — Select disposable objects before consuming the batch budget

Personal profile collection must never modify an organization storage total.

Active references, logos, previews and sources must protect their targets during selection and again
under the deletion lock. A platform profile without an organization may be collected only after
explicit closure, expiry or 30 days in trash. Its storage operation must keep a durable claim
through uncertain outcomes and record completion locally without a tenant event.

#### SC-pc47 — Protected files precede a detached file

More than 5,000 protected candidates precede one detached candidate. The first collection run can
select the detached file and leaves every protected file intact.

#### SC-pc48 — Interrupted platform avatar cleanup

IAM closes a profile. Only the matching IAM avatar link is released. Other links block removal.
After a storage timeout, restore remains blocked. A retry removes the same object and records a
single profile receipt without assigning an organization to the profile.
