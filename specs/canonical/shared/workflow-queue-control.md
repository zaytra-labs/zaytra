---
id: "qpc1"
type: shared
title: Batch polling and pause control of physical queues
status: draft
owners:
  - service-runtime
related:
  - "[[specs/canonical/shared/durable-workflow]]"
  - "[[specs/canonical/services/workflow-control/control-storage]]"
---

## Requirements

### BR-qp01 — A pause prohibits new claims

A successful `pauseQueue` command must commit a pause of the physical queue across all partitions
and for all executors. After it is committed, new claims of this identity must not be committed
until a subsequent `wakeQueue`. Claims that were already accepted must be handed over for execution
even if their functions start running after the pause response. A pause does not cancel execution,
steps, retries, sleep, or external effects and does not promise a full drain.

#### SC-qp01 — Concurrent pause and claim

An executor started a claim at the same time as a pause. The claim either commits before the pause
and is handed over for execution, or does not accept the workflow. After a successful pause
response, a new claim is impossible in all partitions, including sequential traversal and batch
dispatch.

### BR-qp02 — A pause persists regardless of registration

A pause must persist across restart, re-registration, `always_update`, and configuration changes.
Enqueue must remain available with the same deduplication and priority. Deadlines of delayed
workflows keep running; the transition to ENQUEUED does not allow a claim from a paused queue.
Application Kafka queues must obey the pause, including outside the `listenQueues` filter.

#### SC-qp02 — Restarting a paused queue

An operator pauses a queue, work is added to it, and the deadline of a delayed workflow arrives.
After a restart and registration with changed concurrency, the queue remains paused, the accumulated
work is preserved, and no new claims occur. The same guarantee applies to a Kafka receiver queue.

### BR-qp03 — Wake-up is idempotent and does not bypass limits

`wakeQueue` must remove the pause and request the nearest poll with a reset of the contention
backoff. Repeating a wake of an active queue must not create a new forced poll. The commands must
return the `{ queueId, name, paused }` of their commit; concurrent commands are serialized, and the
last commit determines the state. A wake does not bypass ownership, version, the listen filter,
concurrency, rate limits, or ordering.

#### SC-qp03 — The pause, wake, pause sequence

The commands are committed sequentially, but the notifications are delivered in a different order.
The executor applies the current PostgreSQL state and leaves the queue paused. Repeating a wake of
an active queue returns the same state without an additional poll request.

### BR-qp04 — Deletion ends the identity and its pause

Deleting a queue must delete its identity and control state while preserving the workflows and their
route. While the queue is absent, its accumulated work is not claimed. Recreating the name must
create a new active identity that may process the previously accumulated work according to the
admission, ownership, version, and limits rules. Registering an existing queue must not replace the
identity.

#### SC-qp04 — Recreating a paused name

A paused queue with accumulated work is deleted. The work remains unexecuted until the queue is
recreated. The new queue gets a different queueId and the active state and may accept the previous
work. A late poll result of the old identity does not allow a claim from the new queue.

### BR-qp05 — Control is available only to infrastructure

Zaytra must provide `pauseQueue`, `wakeQueue`, and `getQueueControlState` only through the internal
typed API `@zaytra/workflow-runtime` to trusted infrastructure code. An owned queue is available to
a client of its own application, and a shared queue to a trusted infrastructure client. The owner
check must be atomic with the state write. `applicationName` does not authenticate the caller. A
missing queue, an internal `_dbos_*` queue, and another application's owned queue must return the
typed errors `QUEUE_NOT_FOUND`, `INTERNAL_QUEUE`, and `QUEUE_OWNER_MISMATCH`. Reading does not
change state. The tenant workflow API, broker, HTTP/GraphQL, Conductor, and UI must not provide
pause control.

#### SC-qp05 — Concurrent owner assignment

A shared queue gets an owner at the same time as a control write from a client of another
application. If the owner assignment commits first, the control write returns an owner error without
changing the pause. Reading another application's, a missing, or an internal queue returns the
corresponding typed error and does not change state.

### BR-qp06 — Batch polling preserves execution eligibility

Active due queues must be collected into shared slots with a positive integer window
`queuePollingCoalesceMs` and batches of up to `queuePollingBatchSize`. The defaults are 50 ms and
1000 queues. Non-positive, fractional, and non-finite values are not allowed. A poll does not start
before the deadline; coalescing adds up to one window of delay, not counting load and SQL latency. A
positive readiness only means that a candidate exists: the claim reapplies all limits. Paused
queues, once the state is applied, do not take part in regular backlog polling.

#### SC-qp06 — Empty and loaded queues in one batch

The deadlines of several queues have arrived. The executor combines their polling and runs a
detailed dequeue only for the candidates found. A pause between the readiness check and the claim
prohibits dispatch. Candidates with an allowed application version, including the permitted NULL
version, keep their previous availability. An empty batch does not produce an SQL query.

### BR-qp07 — Execution is not lost when the state changes

For one queue name, only one check or claim cycle is allowed at a time, including across deletion
and recreation of the identity. A stale response must not change the current deadline, backoff, or
pending wake. Each committed claim must be handed over for execution regardless of metadata changes.
Stop must end new cycles and wait for the handover of already accepted claims.

#### SC-qp07 — Metadata change during a claim

The response of a committed claim is delayed, and the operator changes the configuration or
recreates the queue. A second cycle for the same name waits for the first one to complete. The
received workflows are handed over for execution, after which the name is released. The stale
response does not overwrite the state of the new identity. On stop, accepted work is likewise not
discarded, and a new cycle is not started.

### BR-qp08 — Waiting for the worker budget does not create a poll

A queue with an exhausted queue-wide worker budget must wait for a local slot to be released without
an SQL readiness check or claim. The limit of a single partition does not mean that the whole queue
is exhausted. Releasing a slot and changing concurrency must trigger a local recheck; if the signal
is missed, the recheck runs after 1000 ms. Waiting preserves the deadline for fairness and the
pending wake, does not reset the backoff, and does not create a busy loop.

#### SC-qp08 — Wake-up with a busy worker

All local slots are occupied. A wake removes the pause but does not run SQL until the budget is
released. After a workflow completes, a ready queue waits for a free dispatch lane by its original
deadline, and an idle queue goes into the nearest allowed poll slot.

### BR-qp09 — Notifications speed up reading the source of truth from PostgreSQL

Control notifications must be delivered after commit, including for DBOSClient commands without a
listener. They must be coalesced into a bounded set and request a state read rather than change the
pause directly. Full and partial metadata reads must run sequentially, with priority given to a due
full reconcile. Signals arriving during a read are kept for the next read. Without notifications,
the paused state and wake must be detected by a periodic reconcile with a period of 1000 ms. If a
pause/wake happened between reconciles and the signal was lost, an early poll is not guaranteed.

#### SC-qp09 — A lost signal and a metadata error

The executor applied a pause, then loses the wake-up notification. Reconcile detects the active
state and requests an early poll. On read errors, the current metadata is kept, pending signals are
not lost, and the retry runs with a backoff of 100, 200, 400, 800, 1000 ms and a jitter of
0.95–1.05. New signals do not bypass the backoff. After the database recovers, the state is applied
without a new signal. A readiness error uses a separate shared backoff with the same intervals and
does not mean an empty queue.

### BR-qp10 — Recovery and resume preserve the route

Cancel and dead-letter must preserve the queue name, partition key, and application ownership while
releasing deduplication and started-at. A terminal status does not occupy a concurrency slot and is
not presented as pending work. Recovery and resume without an override must preserve the queue; an
internal fallback is allowed only when there is no saved route. A missing queue row does not allow a
fallback. An explicit override is an administrative move and must pass the current route and
admission checks.

#### SC-qp10 — Resuming a cancelled workflow

A workflow was cancelled or exhausted recovery in a paused queue. Reading shows the terminal status
and the saved route without holding the budget. Resume without an override preserves the queue,
partition, and application; the workflow waits for a wake. After the wake, the previously signed
admission matches the saved route. If the queue was deleted, the workflow waits for it to be
recreated.
