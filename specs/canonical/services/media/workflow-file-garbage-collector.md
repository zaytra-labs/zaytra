---
id: "5320"
type: feature
title: "`fileGarbageCollector` workflow"
status: draft
service: media
owners:
  - media
parent: "[[specs/canonical/services/media/index]]"
implementation:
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

Only one GC coordinator may run at a time: if the previous slot is still running, the new slot must
record a diagnosable `overlap_skipped` without reading or changing the lifecycle; the next hourly
slot evaluates the remaining work again. A slot missed during downtime must not be started
retroactively with a new cutoff time.

#### SC-gc0j — Two scheduler ticks of the same slot

Two scheduler instances start the same UTC slot. Only one of them claims the slot and starts the
workflow; the second starts nothing, and the phases and child calls run in a single instance.

#### SC-gc0m — The DBOS history is already deleted

The GC of the 10:00 slot completed, marked the slot as completed, and its DBOS history record was
deleted. A repeated tick of the same slot after a process restart finds the slot completed and does
not start GC.

#### SC-gc0k — The previous GC is still running

The next slot arrives while a coordinator is active. The new run records `overlap_skipped`, does not
reset the lock, and does not create a concurrent traversal of candidates.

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

### BR-gc3n — Stale `DELETING` locks are returned to a retryable state

The first phase must select Files in `DELETING` with a non-empty `deletingStartedAt` older than six
hours, ordered by timestamp and `fileId`. Each selected lifecycle must atomically move to
`SOFT_DELETED`, clear `deletingStartedAt`, and get `deletionErrorCode: RETRYABLE`, the actual
`failedAt`, and the safe reason `stuck deleting timeout`. The phase must process at most ten batches
of 100 records, stopping earlier after an empty batch. A newer lock, another state, or a row without
a timestamp must not be changed.

The reset must be conditional on the exact `fileId`, the `DELETING` state, the read
`deletingStartedAt`, and the durable workflow ID of the attempt; a change of any component before
commit makes the position a skip. Before the reset, GC must confirm via DBOS status that the
associated hard-delete workflow is not running and cannot resume an active external step with this
lease. A `RUNNING` status, a pending retry, or unavailable/ambiguous DBOS status must leave the
lifecycle unchanged. This operation revokes the right of the old attempt to any subsequent external
and local delete; the hard delete must re-check the same fence after the external step.

#### SC-gc3p — Resetting a stuck deletion

A File stays in `DELETING` for more than six hours. GC returns it to the trash with retryable
diagnostics; an immediate hard delete is not started until the new cooldown expires.

#### SC-gc3q — An active lock is not reset

A hard delete has been running for less than six hours. GC does not change the state or timestamp
and does not hand the File over to another execution.

#### SC-gc3s — The status of the old attempt is unknown

The lease is older than six hours, but DBOS status is unavailable or does not allow ruling out an
active external step. GC skips the File, records diagnostics, and does not create an opportunity for
restoration during an unconfirmed S3 delete.

#### SC-gc3r — Limit of stuck records

More than 1000 lifecycle records qualify. One run resets at most 1000 in deterministic order and
leaves the rest to the next hourly run.

### BR-gc4e — Only Files past retention and cooldown are selected for hard delete

The second phase must select only Files with state `SOFT_DELETED` and `deletedAt` older than thirty
days. A File without a deletion error, or with `RETRYABLE`, a non-empty `failedAt`, and an error
older than six hours, is eligible. A File with `FATAL`, a fresh retryable error, a missing
`failedAt`, another lifecycle, or unexpired retention must be excluded. Candidates must be ordered
by `deletedAt`, then `fileId`, and passed to `media.fileHardDelete`; GC itself must not delete the
S3 object or the local File directly.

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

GC must read candidates in batches of at most 100, process at most ten child hard deletes
concurrently within one batch, and perform at most 50 non-empty batches per run. An empty batch must
immediately end the phase. A start or execution error of one File must be logged with its ID and
must not stop the other elements of the batch; a common `stopOnError` is not allowed. A reached
limit must be diagnosable, and the remaining work must pass to the next scheduled run.

#### SC-gc5u — Error of one candidate

One hard delete fails, and the other candidates are available. GC continues processing them with
bounded concurrency and does not report that the failed File was deleted.

#### SC-gc5w — The hard delete limit is reached

After 50 non-empty batches there are still candidates. The current run stops selecting, logs limit
diagnostics, and does not lose the remaining lifecycle records for the next hour.

#### SC-gc5x — More candidates than the concurrency limit

A batch contains 100 Files. At most ten child workflows run concurrently, but each element of the
batch gets an attempt regardless of a neighbor's error.

### BR-gc6r — The result and diagnostics reflect the batches actually processed

A successful result must contain `stuckReset`, the exact number of lifecycle records reset by the
first phase; `batchesProcessed`, the number of non-empty candidate batches; `attempted`, the number
of started child workflows; and `deleted`, `skipped`, and `failed`, their mutually exclusive
outcomes. `attempted = deleted + skipped + failed` must hold. The batch counter must not be
presented as the number of deleted Files. A run with no work must return zeros in all counters. Logs
must allow distinguishing reset locks, errors of a specific File, and reaching the limit, without
revealing object keys or CDN/S3 secrets.

#### SC-gc6s — No work

There are no stuck locks and no candidates past retention. The workflow returns zeros for
`stuckReset`, `batchesProcessed`, `attempted`, `deleted`, `skipped`, and `failed` and does not start
child deletions.

#### SC-gc6t — A batch contains a skip

GC passed a non-empty batch, but one File changed its lifecycle before the hard delete acquired it.
The batch is counted in `batchesProcessed`, the child result increments `attempted` and `skipped`,
and `deleted` does not claim the deletion of this File.
