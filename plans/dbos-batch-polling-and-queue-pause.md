# Plan for batch polling, pausing and waking DBOS queues

Date: September 18, 2026.

Status: the specs and production code changes have been made. At the user's direct instruction,
tests, prototype measurements, EXPLAIN and acceptance checks were not performed. The 50 ms window is
used as a default not confirmed by measurements; the QPS, throughput and latency estimates below are
not run results. The normative contract is in `specs/canonical/shared/workflow-queue-control.md`.

## 1. Goal and scope

Reduce the number of PostgreSQL queries when there are many physical queues, and give the operator
the ability to fully exclude an individual queue from regular polling and from handing out new
tasks, and then wake it on all interested executor replicas.

The main implementation lives in `packages/dbos/sdk`, package `@dbos-inc/dbos-sdk`. The Zaytra
integration goes through `packages/workflow-runtime`, `packages/service-config` and bootstrap.

Proposed behaviour:

- Active queues are checked in batches for candidates; detailed dequeue runs only for queues where
  potential work was found.
- The pause is persisted in PostgreSQL and applies to all partitions and executors of the physical
  queue.
- A paused queue does not take part in readiness polling and does not get new claims.
- Waking removes the pause and requests an immediate out-of-schedule poll, regardless of the old
  polling interval and the accumulated contention backoff.
- Concurrency settings, rate limits, ordering, ownership and routing continue to be checked by the
  existing dequeue algorithms.

The project forbids backward compatibility and backfilling. Do not introduce a `batchSize: 0` mode,
the old dispatcher as an alternative contract, dual reads of the old/new schema or migration of
legacy states. Implement the schema change as a regular vendor SDK migration and verify it on a
clean system database.

## 2. Grounds in the current code

| Code area                                    | Current behaviour and relevance for the change                                                       |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| [WFQueueRunner][runner]                      | One scheduler per executor, separate `nextPollAt` and backoff per queue                              |
| [Scheduling and sleep][scheduler]            | Wake on poll completion; maintenance every 1000 ms                                                   |
| [Dequeue selection][poll-queue]              | Batch partition dequeue is available only for a limited set of configurations                        |
| [Regular dequeue][dequeue]                   | Separate transaction, version check, limits, SELECT of candidates, UPDATE of claims                  |
| [Batch partition dequeue][partition-dequeue] | One transaction for the heads of several partitions of one queue                                     |
| [Queue metadata][queue-storage]              | `queues` stores configuration; there is no separate persisted pause/wake state                       |
| [Recovery][recovery]                         | `COALESCE(queue_name, internal_queue)` keeps the queue of a queued workflow                          |
| [Resume workflow][resume-workflow]           | Without an explicit queue, moves the workflow to the internal queue; needs a separate decision below |
| `cancelWorkflows` and `deadLetterWorkflows`  | Set `queue_name` to null; the route must be kept in these transitions before resume is changed       |
| [Zaytra registration][registry]              | Re-registration with `always_update` must not reset an operator pause                                |
| [Settings propagation][bootstrap]            | Per-queue intervals are taken from `queue_polling_interval_ms`                                       |

The [PostgreSQL load][load-review] document describes an earlier SDK and is used only as load
context. Decisions are checked against the sources of the current vendor. Routing and admission
contracts are described in the [Registry documentation][registry-doc].

## 3. Exact meaning of pause and wake

A pause applies to handing out new tasks from a physical queue. A successful `pauseQueue()` means:
the pause is committed, and after that commit no new claim for this queue can commit until a
subsequent `wakeQueue()` command activates the queue again. The guarantee applies to a specific
identity (`queue_id`) and ends when that identity is deleted. Deleting and re-creating a queue is an
explicit administrative operation with the semantics described in section 4; it is not a regular
registration.

Claims committed before the pause are considered already accepted for execution. Their functions may
physically start running after `pauseQueue()` returns — there is a window between the claim and the
start of the JavaScript. Already running workflows, their sleeps, steps, retries and waits continue.
A pause does not cancel external effects and does not freeze the process. Waiting for a full drain
requires a separate contract and is not part of this implementation.

While paused:

- Enqueue is allowed; the backlog accumulates with the same deduplication and priority rules.
- Delayed workflow timers keep running. The shared `DELAYED → ENQUEUED` transition may update such
  rows, but dequeue does not take them. This is explicitly not a promise that there will be no DB
  writes at all for the queue.
- Automatic recovery keeps the original queue; the recovered workflow waits for the wake.
- Registration, restart and concurrency changes do not remove the pause.
- New-task messages do not remove a manual pause.
- Application queues registered by a Kafka receiver are subject to the pause even when excluded from
  the `listenQueues` filter. Exclusion from the listen filter is not an exclusion from the pause
  guard.
- Per-process internal `_dbos_*` queues have no persisted control state and are not managed by this
  API. An attempt to pause them returns an explicit error.

`wakeQueue()` moves a paused queue to the active state and requests an early poll. For an already
active queue it is an idempotent operation without a forced re-poll. The command does not bypass
worker/global concurrency, rate limits, version constraints or `listenQueues`.

"Fully paused" means no new claims and no periodic backlog checks for the queue after the state has
been applied by the scheduler. What remains is the shared metadata reconcile and any read-only batch
query already in progress; they are needed to detect the wake command.

## 4. Persisted state and API

Add to the `queues` table:

```text
paused  boolean NOT NULL DEFAULT false
```

Include the existing `queue_id` and the new `paused` field in `QueueRecord`, `QUEUE_COLUMNS` and the
record conversions. `queue_id` distinguishes a deleted queue from a new queue with the same name.

Proposed public SDK contract:

```ts
type QueueControlState = {
  queueId: string;
  name: string;
  paused: boolean;
};

DBOS.pauseQueue(name): Promise<QueueControlState>;
DBOS.wakeQueue(name): Promise<QueueControlState>;
DBOSClient.pauseQueue(name): Promise<QueueControlState>;
DBOSClient.wakeQueue(name): Promise<QueueControlState>;
```

The `WorkflowQueue` object may expose delegating `pause()`, `wake()` and `getControlState()` through
the existing client-bound/global SystemDatabase selection.

Each command atomically sets `paused` and returns the row state. Concurrent commands are serialized
by locking a single row. The last committed command determines the state. If the value actually
changed, the command runs `UPDATE ... RETURNING` and sends a control notification in the same
transaction. Repeating `pause` leaves the queue paused; repeating `wake` leaves it active and does
not create a separate poll request. This is not an exactly-once contract for API commands.

The control fields are not part of `QueueParameters`, the regular `updateQueue()` or
`upsertQueue()`. Registration with `always_update` changes the configuration but keeps the control
state. Queue reads show the pause to the operator.

Deleting a queue keeps the existing SDK semantics: it is allowed even when there are unfinished
workflows, it deletes the `queues` row and its control state, but it does not delete the workflows
themselves. While the queue is absent, its backlog gets no claims. Re-creating it with the same name
creates a new `queue_id` and `paused = false`. Since workflows are addressed through `queue_name`,
the new queue may take the previous backlog, subject to ownership, version, admission and limits.
This is an intentional consequence of explicit delete/create, including the possibility of resuming
the previous backlog without `wakeQueue()`. The pause is not kept for the name after deletion. Do
not add a tombstone, transfer of control state or backfill. A regular `upsertQueue`, including
`always_update`, must not be implemented via delete/create and keeps the identity and the pause.
Describe this distinction in the public contract for deletion, registration and pause/wake.

Names of non-existent queues and internal queues return typed errors. Changing application ownership
via pause/wake is forbidden. In Zaytra, physical queue control is available only through the
internal typed API of the `@zaytra/workflow-runtime` infrastructure layer. Its caller is trusted
infrastructure code with access to the system database; tenant requests are not routed to this API.
An owned queue is available to the client of its application, a shared queue to a trusted
infrastructure client. Check the owner of an owned queue in the same atomic control-write; a foreign
owner gets a typed error without a state change. `application_name` restricts ownership but is not a
credential of the caller. HTTP/GraphQL endpoints, broker commands, Conductor pause/wake commands and
UI are not part of this stage.

## 5. Protection against the pause/dequeue race

A single cache flag and a reconcile once per second are not enough. Every transactional claim path
of a database-backed queue must check the pause in PostgreSQL.

At the start of the dequeue transaction, before reading shared budgets and locking workflows:

1. Read the queue row by name and expected `queue_id` with `FOR SHARE`.
2. Make sure the queue exists, is available to the current executor and `paused = false`.
3. If paused/missing, return a separate result without a claim; this is not contention.
4. Hold the shared row lock until commit/rollback of the entire dequeue transaction.

Updating `paused` conflicts with `FOR SHARE`, so `pauseQueue()` waits for claims that started
earlier. After the pause commits, a new dequeue sees `paused = true`. `FOR KEY SHARE` is not
suitable for this purpose: it does not block a regular update of the non-key `paused` column.

Concurrent dequeuers may hold `FOR SHARE`; shared budget protection remains in the existing
isolation levels and workflow row locks. Under REPEATABLE READ/SERIALIZABLE a concurrent row update
may cause a serialization failure — retry the transaction with a new snapshot; do not use the old
active state. Do not add an upgrade of this shared lock inside dequeue.

Apply the protection to the regular dequeue, the partition batch dequeue and each fallback sweep
transaction. If the fallback sweep gets paused, stop the remaining pass over partitions. Lock order
for all control/claim operations: queue row → workflow rows. A long-running dequeue may delay the
pause response; a pause error/timeout is not reported as a confirmed pause.

A readiness query result is not permission to claim: the queue may be paused between readiness and
dequeue. A future batch claim implementation must use the same barrier.

## 6. Batch readiness query

Add a read-only method `findQueuesWithEnqueuedWorkflows(requests, appVersion)`. Requests contain the
name, the `queue_id` for a persisted queue and the identifier of the local state generation. Return
the set of queue identities in which candidates were found.

A single SQL statement must:

1. Expand the array of input queues via `unnest`.
2. For persisted queues, check the identity and `paused = false` in `queues`.
3. Determine the latest application version once within this statement.
4. Via `LATERAL`/`EXISTS`, do an index lookup of the first matching `ENQUEUED` workflow for each
   name.
5. Return only the queues with a found candidate, without locking or modifying workflows.

Per-process internal queues are included in the same batch via a separate trusted flag from the
registry; a missing user queue row does not mean it may be treated as internal.

Replicate the current app/version filter semantics from `#latestApplicationVersionName` and dequeue:
latest version, no registered version, `application_version IS NULL`, nameless executor and
unclaimed ownership. Do not copy simplified SQL where a NULL comparison hides available candidates.
The final version check remains in the dequeue transaction.

Skip queues without a local queue-wide worker budget before SQL, putting them into waiting for
budget release per the rules of section 8. A limit on a partition only does not mean the budget of
the whole queue is exhausted. Do not reproduce the full calculation of global concurrency, rate
limits and partition heads in readiness. They are checked during dequeue. A positive readiness
result only means potential work: it may be blocked by limits or already taken by another worker. A
negative result refers to the query snapshot: an enqueue committed later is detected by the next
poll.

Do not use `DISTINCT queue_name` over the entire backlog. Index probes remain O(number of queues),
but are combined into one network round trip and one SQL statement. This is a reduction in
operations, not a promise of O(1) CPU/I/O regardless of the number of queues.

Start with the existing partial index `idx_workflow_status_in_flight_v2`. Check plans on a large
backlog, mixed application versions and ownership. Justify adding `application_version` to INCLUDE
or a new index with EXPLAIN and buffers, not just the number of SQL statements.

## 7. Batch collection and a corrected QPS estimate

The earlier estimate "1000 empty queues → 1 readiness query/s" holds only if all of them are due at
the same time. Independent jitter and different completion times quickly scatter `nextPollAt`.
Running a batch query on each such wake-up can again yield almost 1000 statements/s.

Introduce a shared collection period for due queues, `queuePollingCoalesceMs`, initially 50 ms, and
a size `queuePollingBatchSize`, initially 1000. The scheduler collects all elapsed deadlines into
the nearest shared slot. A poll never starts before its deadline; the added delay from coalescing is
up to 50 ms, not counting load and query latency. This is an explicit part of the new timing
contract.

Intervals shorter than the coalescing window remain allowed. The 50 ms value is a proposed default
and must pass the short and mixed interval criteria from section 13. Keeping `minPollingIntervalMs`
in the configuration does not by itself prove that throughput is preserved. If the default does not
pass these criteria, revise the window or the batch collection algorithm before accepting the
implementation and repeat all affected profiles, including the SQL budget for empty queues.

Check this risk before the full implementation: prepare a minimal executable prototype of batch
readiness and the scheduler with real dequeue and worker budget release. Counting the deadline from
poll completion and rounding up to a slot can systematically lengthen every cycle: without jitter,
completing at 5 ms with a 50 ms interval gives a 55 ms deadline and the next slot at 100 ms. The
check must cover the one-second empty profile and the short and mixed intervals of section 13 with
its SQL, throughput and latency thresholds. Save the baseline and the results before further
implementation. 50 ms remains a candidate until this check passes; on failure, change the window or
the algorithm and repeat the check. The prototype is then folded into the single new scheduler; no
separate runtime mode is created. Full acceptance runs are repeated after integration.

Do not run a query for an empty batch. Within one slot, split the due set into chunks of up to the
batch size. One readiness batch may be in flight per executor; queues are marked probing before the
await. Batches are processed in order of the oldest deadline, with the ability to serve
wake/shutdown between chunks. A slow readiness SQL must not synchronously hold up the whole
scheduler loop: completion updates the states and wakes the scheduler, and maintenance keeps its
cadence.

Formula for readiness statements per period:

```text
sum over slots of ceil(number of queues selected in the slot / batchSize)
```

With 1000 empty queues, a 1 s interval, batch size 1000 and 50 ms coalescing:

| State                              | Target estimate per executor                                             |
| ---------------------------------- | ------------------------------------------------------------------------ |
| Synchronized deadlines             | About 1 readiness + 2 maintenance statements/s                           |
| Scattered deadlines                | Up to about 20 readiness + 2 maintenance statements/s                    |
| All user queues paused             | 0 readiness for them; global maintenance and internal queues remain      |
| All queues constantly have backlog | Readiness overhead + the existing detailed dequeue for each active queue |

Account separately for boundary slots, startup, the internal queue, retries and control commands.
For empty regular queues, the baseline of about 4000 statements/s includes BEGIN/COMMIT and is not a
measurement. The target steady-state budget of the new solution is up to 25 queue-control
statements/s for the stated test profile without errors/commands. That is a reduction of roughly 160
times or more.

Each executor runs its own batch poll. For R replicas, multiply the estimate by R. There is no
cluster-wide leader and no promise of a single SQL stream for the whole cluster.

## 8. Runtime state and the scheduler

Extend the queue state with the following fields:

```text
queueId / internal identity
paused
generation
phase: idle | probing | ready | claiming
currentPollingMs
nextPollAt
forcePollPending
waitingForWorkerBudget
nextBudgetCheckAt
```

`generation` is a local counter that changes when a queue is deleted/replaced, when the applicable
configuration changes or when the pause state changes. Each async probe/claim gets a snapshot of the
generation. A late response from an old probe does not move a paused or re-created queue to ready.
Commit of an existing claim is handled separately: already accepted workflows must not be lost
because of an in-memory generation change.

Each operation gets a unique token and owns only its own reservation; for a claim, this also
includes the occupied dispatch lane. The registry of in-flight operations lives separately from the
replaceable runtime state and keeps the queue name occupied until the operation actually completes,
even if `queue_id` changes. A new identity with the same name does not start a second cycle until
the previous one has finished.

On any completion, including an error and a stale generation, release in `finally` only the
reservation/lane with the matching token, exactly once. The phase of the current state may be
changed only if it still belongs to this token. If the identity is unchanged but the generation
changed, release the old operation's occupancy and return the queue to idle, keeping the current
pause, deadline, backoff and `forcePollPending`. For a replaced identity, do not carry over the old
result or phase; after the reservation is released, the new state is scheduled according to its own
fields. A stale callback cannot remove the reservation of a new operation or leave the queue in
probing/claiming.

After a successful commit, every returned claim must be passed to the existing
`dispatchDequeuedWorkflows`, regardless of whether the generation is current or whether the queue is
paused or deleted. Keep the reservation/lane until this hand-off completes; on its failure use the
existing SDK error handling and recovery path; do not discard accepted workflows as a stale result.
Stop prevents new cycles from starting but waits for already committed claims to be processed and
their reservations released. Completion wakes the scheduler only while the runner is running.

The scheduling loop:

1. Based on deadlines, runs the shared reconcile and delayed transition with the existing 1000 ms
   period.
2. Applies current queue metadata and notifications.
3. Runs a readiness batch for active idle queues in shared slots.
4. For a successful empty readiness, decreases `currentPollingMs` using the existing
   `scalebackFactor = 0.9`, clamps it to the current minimum/maximum and schedules the next poll
   from the completion time with the existing jitter. Applies this only to the current generation.
5. Moves found queues to ready, keeping their old deadline for fairness.
6. Starts ready queues in free lanes in order of the oldest deadline.
7. After a claim, releases the lane, applies contention backoff and wakes the scheduler.

Backoff is adjusted once per completed queue cycle: on an empty readiness or after a detailed
dequeue. A positive readiness by itself does not decrease the interval, otherwise a cycle with a
claim would decrease it twice. A probe error and a skip due to lack of budget are not considered a
successful empty poll. On a generation change, a stale completion does not change the new
interval/deadline; in particular, it does not undo the backoff reset and `forcePollPending` from a
wake.

Ready queues waiting for a lane do not take part in another readiness query. Paused queues are not
part of the due set, the ready set or the `nextWakeAt` calculation; they have no timer. When a pause
is applied, clear ready, forcePollPending and the budget wait with its timer, and invalidate the old
probe.

If the queue-wide worker budget is exhausted, set `waitingForWorkerBudget`, keeping the idle/ready
phase and the original deadline for fairness. Exclude such a queue from probes, claim starts and the
sleep calculation based on `nextPollAt`; an overdue deadline does not cause `sleep(0)`. Re-check the
budget immediately before a probe and a claim. Do not interrupt an operation already in progress;
the final limit check remains in dequeue.

After a workflow is removed from the local running registry, send the scheduler a coalescible signal
to re-check the budget of the corresponding queue. This is a local hint that does not remove a
pause, does not reset backoff and does not create `forcePollPending`. The current state of the queue
is checked, so completion of a workflow of an old identity does not by itself activate a new queue.
A change in worker concurrency also requests a re-check. In case a signal is missed, set
`nextBudgetCheckAt` to 1000 ms after the previous check; the check uses only local counters, without
SQL and without a separate frequent per-queue timer. If the budget is available again, clear the
wait: an overdue idle queue goes into the nearest coalescing slot, a ready queue waits for a lane
with its saved deadline. A future deadline is not brought forward. If the budget is still exhausted,
postpone only `nextBudgetCheckAt` by another 1000 ms.

Wake resets backoff to the minimum and sets forcePollPending and the nearest deadline. If the queue
is waiting for budget, wake requests a local re-check of it; if no slots are available, the wait is
kept together with forcePollPending, without running SQL and without a busy loop. If a probe/claim
is already in progress, a second parallel cycle for the same queue is not started: the saved
forcePollPending is served when it completes. Completion of the old operation does not overwrite the
new deadline and does not erase a wake that arrived during the await.

Sleep accounts only for real future events: maintenance, the coalescing slot, probe retry,
`metadataRetryAt`, `nextBudgetCheckAt` and the deadline of an available queue. During metadata
backoff, an overdue reconcile is replaced with `metadataRetryAt` per section 9. Overdue ready
deadlines with busy lanes and deadlines of queues waiting for budget do not produce `sleep(0)`. Lift
the existing `wakePending` latch mechanism to the runner level, where notifications can reach it.

A readiness query error keeps the due states, clears probing and enables a shared retry backoff of
100 → 200 → 400 → 800 → 1000 ms with jitter. It does not turn the response into "the queue is empty"
and does not produce 1000 warnings. Control commands do not bypass this backoff when the database is
unavailable. At most one automatic pending wake per queue; repeated signals are coalesced.

On stop, forbid new probes/claims, wake the sleep, wait for in-flight operations and remove the
subscriptions, including budget release signals. After stop, a notify or a workflow completion does
not restart the loop.

## 9. Delivering pause/wake between processes

`queues.paused` is the source of truth. All executors read it with the single existing reconcile
query. This ensures the final state is restored after a missed notification or a restart, and that
everything works without LISTEN/NOTIFY. If a pause and a wake both complete between two reconciles
and the wake notification is lost, the final active state is preserved, but an early out-of-schedule
poll is not guaranteed: the queue continues on its regular schedule.

Add a separate control-notification channel using the SDK's existing listener connection. When the
pause state actually changes, perform the update and `pg_notify` in one transaction; PostgreSQL
delivers the signal after commit. The payload contains the schema namespace, `queue_id` and the
name, without workflow inputs. For a long name, use a compact identity and a subsequent reconcile,
respecting the payload limit.

Do not send control commands only through the current in-memory notifier: DBOSClient does not start
it, and a crash before flush would lose the accelerating signal. The client must be able to send a
NOTIFY on a control-write even if it does not listen on the channel itself. For environments without
NOTIFY support, use the periodic reconcile. Whether a pause succeeded is determined by the commit of
the state, not by the presence of an active listener.

A received signal is a reason to re-read the control state, not permission to remove a pause based
on the payload. Coalesce names into a bounded dirty set; read in batches. On overflow, replace the
set with a single full-reconcile flag. Do not issue a separate SELECT per notification.

The full reconcile and the dirty-set refresh run through a single sequential runtime-metadata update
channel: at most one such read is in flight per executor. The result is applied in full before the
next read starts, including removing absent queues. A partial refresh may remove only queues from
its own set of names; an SQL error is not an empty snapshot. Neither the response of a local control
command nor a notification updates runtime metadata directly: they request a read through the same
channel. The public API returns the result of its own commit without waiting for the scheduler to
apply the state.

When a read starts, separate the dirty set being processed from new signals. A notification that
arrives during the await is kept for the next read, even if its name is in the current query. If a
full reconcile is due, the next query takes a full snapshot; a continuous stream of dirty signals
does not crowd out periodic queue discovery. Each read uses a new DB snapshot. On stop, invalidate
the channel generation and wait for the in-flight read; its late response is not applied to a
stopped or restarted runner.

For the entire metadata channel, set a retry backoff separate from readiness: 100 → 200 → 400 → 800
→ 1000 ms with a jitter multiplier of 0.95–1.05. After an error, keep the current runtime metadata,
return the names of the failed partial read to the pending dirty set together with the signals that
arrived during the await; on overflow, set the full-reconcile flag. A failed full reconcile leaves
this flag set. Schedule `metadataRetryAt` from the time of the error. Until then, neither a
notification, nor a control-write response, nor an overdue maintenance deadline starts a metadata
read or resets the backoff; they only accumulate pending state. In the sleep calculation, use
`metadataRetryAt` instead of overdue metadata deadlines. The scheduler's other tasks, including the
delayed transition, keep following their own deadlines.

After the backoff expires, run one query through the same sequential channel; if a full reconcile is
already due or requested by the flag, it takes priority over a partial refresh. A successful read
resets the metadata backoff; a successful full reconcile also schedules the next periodic reconcile
1000 ms after completion. Signals received during a successful read stay pending for the next query.
Log one error per failed query, not per queue name. Stop cancels the pending retry and forbids late
completions from scheduling a new query.

For robustness against reordered pause/wake, always apply the latest PostgreSQL record. If the name
matches but the queue_id differs, create a new runtime state. Sequential reading and application of
snapshots prevents a late reconcile from bringing back an old identity; a late notification for a
deleted queue only requests a fresh read by name and is not applied to the new queue directly.

Expected wake latency without load:

- With a delivered notification — the nearest control/coalescing slot plus SQL latency.
- Without a notification, if the executor had previously applied the paused state — the nearest
  reconcile (up to about 1000 ms) plus coalescing and SQL latency.
- If the pause and wake happened between reconciles and the wake notification was lost, an
  out-of-schedule poll is not guaranteed; the regular deadline of the active queue is used.
- With busy lanes — additionally, waiting for a free lane; preserving fairness is more important
  than bypassing limits.

If a metadata read is already in progress, state delivery additionally waits for it to complete and
for the next read. When the worker budget is exhausted, wake-to-probe includes waiting for a free
slot; the no-load estimates above are not an upper bound for these cases. On metadata read errors,
the retry backoff and the database recovery time are added to the latency; after recovery, a pending
wake is detected without a new notification.

Notifications must not make the global delayed transition run more often than its interval.
Automatic enqueue-driven wake for every record is not part of this stage: it creates a different
load profile and requires separate coalescing. Enqueue into a paused queue never removes the pause.

## 10. Recovery, manual resume and the Zaytra integration

The automatic `reenqueueWorkflowsForRecovery` already keeps the `queue_name` of a queued workflow.
Confirm with a test that recovery after a restart leaves it in the paused queue and does not use the
internal queue as a way around the pause.

First, keep the route throughout the workflow lifecycle. Currently `cancelWorkflows` and
`deadLetterWorkflows` set `queue_name` to null, so replacing the fallback in resume alone is not
enough. Change both transitions: keep `queue_name`, `queue_partition_key` and `application_name`; a
terminal status means leaving execution, while the queue name remains as the stored route. Keep the
existing cleanup of deduplication and `started_at_epoch_ms` in these transitions. Do not add a
second legacy route field, history-based recovery or backfill.

Check all consumers of the stored `queue_name`: concurrency and partition budgets must account for
the corresponding active statuses, and the presence of a queue name on CANCELLED or
MAX_RECOVERY_ATTEMPTS_EXCEEDED must not hold a slot. Keeping the route must not change the existing
rate limit accounting after cancel/dead-letter; separately check the SQL of these counters, the
local running registry, queue readers and cleanup of terminal records. Reads must show the stored
queue together with the terminal status, without presenting the record as awaiting execution.

For `resumeWorkflows` without an explicit `queueName`, atomically use
`COALESCE(queue_name, INTERNAL_QUEUE_NAME)` from the row being updated. The internal fallback
applies only to workflows without a stored queue; the absence of the queue row in `queues` is not a
reason to move the workflow to the internal queue. Keep the partition key and application ownership.
This is a necessary change in observable semantics: the current method without an override moves the
record to the internal queue. Describe the new contract and check the DBOS, DBOSClient, Conductor
and Zaytra call sites, including whether the stored route still matches the admission proof after
resume. Explicitly moving a task to another queue remains a separate administrative operation with
an admission/route check; pausing the queue itself does not prevent an operator from deliberately
moving a task, but a regular retry/resume does not do this implicitly.

In Zaytra, pass the batch settings through to the SDK. Keep the existing per-queue intervals. Add
only an internal typed API in the `@zaytra/workflow-runtime` infrastructure layer, using the client
API: `pauseQueue(name)`, `wakeQueue(name)` and `getQueueControlState(name)` returning
`QueueControlState` from section 4. The read does not change state and returns a typed error for a
missing, internal or foreign owned queue. The SDK read can be implemented via the existing
`getQueue`/`retrieveQueue` with the new fields. Access and the owner check follow section 4. This
API is not exported as a tenant workflow or broker handler. No new HTTP/GraphQL endpoints, control
Conductor commands, permissions, audit events or UI for pause/wake are added. The pause state is
available through the typed API and SDK metadata; extending the external Workflow Control read is
also not part of this stage. The existing resume paths through Conductor and Workflow Control are
checked only for keeping the route and respecting the pause, without adding queue control to these
protocols.

Do not change concurrency in declarations for the sake of pausing and do not encode the pause as
`workerConcurrency = 0`: that does not keep a separate operator state and does not eliminate all
polling paths.

## 11. Settings

| Setting                            | Default                                  | Meaning                                                                 |
| ---------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------- |
| `queuePollingBatchSize`            | 1000                                     | Positive integer, maximum queues per readiness statement                |
| `queuePollingCoalesceMs`           | 50, a candidate until early measurements | Positive finite integer, window for collecting due queues               |
| `maxConcurrentQueueDispatches`     | Existing                                 | Number of concurrent detailed dequeue cycles                            |
| `minPollingIntervalMs`             | Existing                                 | Interval of a specific active queue                                     |
| `systemDatabasePollingConcurrency` | Existing                                 | Limit for wait/read polling; readiness and claim are not governed by it |

In Zaytra, use `queue_polling_batch_size` and `queue_polling_coalesce_ms`. Readiness has its own
limit: one query in flight per executor. Account for its connection together with dispatch lanes,
the wait/read limiter, maintenance and control-write in the pool budget. Validate NaN, infinity,
fractional and non-positive configuration values.

There are no separate per-queue `sleepMs`/`wakeupMs` settings: sleep is computed from deadlines and
the persisted pause, and wake is a command. Delayed wake via `pausedUntil` is out of scope.

## 12. Implementation order

1. **Contracts and scenarios.** Write the observable pause/wake, timing and resume behaviour into
   the appropriate canonical specs per `specs/AGENTS.md`, linking accepted rules to scenarios.
   Record that a pause applies to claims and does not stop already accepted execution, and that
   deleting and re-creating a queue ends the previous pause and allows the backlog to be processed
   by name.
2. **Early performance check.** Build the minimal prototype from section 7 and run the empty
   one-second, short and mixed profiles of section 13. Do not proceed to the full implementation
   until the thresholds are met; record the chosen window/algorithm, the baseline and the results.
3. **Queue state and the transactional barrier.** Add the migration, types, control state reads, the
   pause/wake API and the shared row lock in all dequeue paths. Verify that the pause survives
   upsert.
4. **Batch readiness.** Finish the single SQL, app/version semantics, internal/persisted identity,
   query plans and tests with 1000 names.
5. **Scheduler.** Introduce phases, generations, coalescing, the wake latch, bounded readiness,
   ready fairness, waiting for worker budget with a local signal and a fallback check, a single
   backoff adjustment, token-based reservations, handling of stale completions, errors and shutdown.
   Apply the pause even without push notifications, via reconcile.
6. **Notifications and recovery.** Add delivery of control hints after commit, batched refresh, the
   sequential metadata refresh/reconcile channel and protection against reordered events and
   identity changes, metadata retry with preservation of pending signals. Keep the route on
   cancel/dead-letter, check budgets and readers, then close the implicit bypass through resume,
   including the Zaytra admission check.
7. **Zaytra.** Pass through the settings and the internal typed pause/wake/read API with the owner
   check. Do not reset the pause during bootstrap. Keep the API boundaries from section 10.
8. **Verification.** Run the new tests, the build and re-measure all profiles from the next section
   on the full implementation, including the overhead of the transactional pause guard.

Main SDK files: `src/wfqueue.ts`, `src/system_database.ts`, `src/dbos.ts`, `src/client.ts`,
`src/dbos-executor.ts`, `src/config.ts`, `src/index.ts`, SQL types and
`src/sysdb_migrations/internal/migrations.ts`. The Conductor protocol is not extended. Tests:
`tests/wfqueue.test.ts`, `tests/client.test.ts`, `tests/config.test.ts`,
`tests/sysdb_migrations.test.ts`, `tests/workflow_management.test.ts`.

Zaytra files: `packages/workflow-runtime/src/core/types.ts`,
`packages/workflow-runtime/src/module/WorkflowModule.ts`,
`packages/workflow-runtime/src/registry/WorkflowRegistry.ts`,
`packages/service-config/src/schema.ts`, `services/bootstrap/src/main.ts` and `config.yml`. Check
the existing Workflow Control readers for correct handling of the stored route of terminal
workflows; do not add the pause field to their external contract.

## 13. Verification and acceptance criteria

### Scheduling and load

- 1000 empty regular queues with a 1000 ms interval; synchronized and uniformly scattered deadlines,
  with and without jitter. After startup, readiness + queue maintenance average at most 25
  statements/s over a long steady-state window with settings 1000/50, without commands or errors.
- Separately check the chunk size: with batch size 250, no query gets more than 250 names. Do not
  carry over the 25 statements/s estimate to an arbitrary batch size.
- Count readiness statements by actual `client.query/pool.query` calls, including internal queues;
  measure detailed dequeue, claims, BEGIN/COMMIT and workflow execution separately.
- An empty batch does not trigger SQL. 1000 paused user queues do not get a backlog probe, partition
  enumeration or claim. Reconcile stays one query, not a thousand getter calls.
- Check profiles with 0%, 1%, 10% and 100% non-empty queues, a large backlog and full budgets. Do
  not promise an SQL reduction for 100% active queues: this stage adds readiness overhead.
- Preserve the lane limit, fairness, one cycle per queue and no busy loop with busy lanes.
- With a full worker budget and free dispatch lanes, there are no probes/claims for that queue and
  no busy loop. After a slot is released, the local signal returns the due queue to scheduling; if
  the signal is lost, the fallback check does this no later than 1000 ms plus coalescing and
  scheduler delay. Also check a limit increase, pause/wake while waiting for budget and the absence
  of a premature poll with a future deadline.
- After contention and draining the queue, successful empty probes decrease backoff by a factor of
  0.9 down to the minimum; a positive probe followed by a claim adjusts it only once. A new task is
  detected without a manual wake at the restored interval. A probe error and waiting for budget do
  not decrease backoff; an old response after a wake does not restore the previous interval.
- Measure p50/p95/p99 enqueue-to-claim, wake-to-probe, SQL time, buffers, pool wait and batch size.
  Run EXPLAIN for empty data, busy data and data mostly belonging to other applications/versions.

### Acceptable regression on active queues

The thresholds below are proposed criteria of this plan, not measurement results. The 50 ms in the
profiles below is the initial window candidate. If the early check changes the default or the
algorithm, update the profile parameters and the QPS calculation in this document before making a
decision; keep the previous results for comparison. Do not automatically relax the throughput,
latency and empty SQL profile thresholds. The baseline is the current vendor SDK before the changes;
the comparison is done in separate runs, without adding the old dispatcher as a runtime mode. Record
the baseline commit, hardware, PostgreSQL version, pool sizes, number of replicas/lanes, queue
settings, workload and jitter seed. For both versions use the same profile and clean equivalent
databases; perform at least three paired runs, each with one minute of warm-up and five minutes of
measurement.

- For 1000 queues with a 1000 ms interval, batch size 1000 and 50 ms coalescing, check profiles with
  1%, 10% and 100% active queues separately for regular, partition batch and fallback dequeue.
- Additionally check homogeneous sets of 100 queues with 50 ms and 100 ms intervals, as well as a
  mixed set of 1000 queues: 100 with a 50 ms interval, 100 with a 100 ms interval and 800 with a
  1000 ms interval. In each set check 10% and 100% active queues; in the mixed set, keep the
  activity share within each interval group. Use the same batch size 1000 and 50 ms coalescing,
  synchronized and scattered deadlines with the same jitter seeds for the compared versions.
- For short and mixed intervals, use short workflows without external services with fixed work of up
  to 10 ms and queue-wide worker concurrency of 1 and 4 in separate runs. Check regular, partition
  batch and fallback dequeue; record the number of partitions and their load. Measure the full cycle
  of worker budget release and the next claim. These profiles are mandatory and are not excluded as
  scenarios of intentional budget limiting.
- With a constant backlog, the median claims/s throughput across runs must be at least 90% of the
  baseline for each profile, including short intervals; in the mixed set the threshold applies both
  to the whole set and to each interval group separately. This test measures throughput;
  enqueue-to-claim under an unboundedly growing backlog is not used as a latency criterion.
- For latency, feed the same fixed stream of tasks, not exceeding 70% of the lower measured
  throughput of the two versions. The medians across runs of p95 and p99 enqueue-to-claim must each
  be no higher than `1.10 × the corresponding baseline percentile + 50 ms`. The backlog must not
  grow during the measurement window. For the mixed set, limit the load to 70% of the lower
  throughput separately for each group, measured in a combined run; latency thresholds are also
  checked separately per group. Measure other scenarios of intentional budget limiting separately.
  The 25 statements/s SQL threshold applies only to the original empty one-second profile and is not
  carried over to short intervals.
- Additional SQL statements for active queues are allowed but do not cancel the throughput/latency
  thresholds. Exceeding any threshold blocks acceptance: the implementation must be fixed or the
  criterion explicitly revised with justification before the change is accepted. A result on empty
  queues alone is not considered sufficient confirmation of performance.

### Pause and concurrency

- Two executors dequeue concurrently, and the operator calls pause. Using barriers in the test,
  prove that a previously acquired shared lock delays the pause, and that there are no new claims
  after the pause commits.
- Repeat for a regular queue, the batch partition path and the fallback partition sweep with shared
  limits.
- A pause between readiness and claim prevents the claim; a pause during a probe does not return the
  queue to ready.
- Already committed claims are allowed to execute; the test does not assert an instant stop of
  functions.
- Enqueue into a paused queue keeps the tasks; wake runs them with the same priority/partition
  ordering.
- The pause survives shutdown/startup, re-registration with `always_update` and configuration
  changes.
- Check `enqueue(Q) → pause(Q) → delete(Q) → register(Q)`: while the queue is absent there are no
  claims; after creation the new identity is active and may run the previous backlog without a wake,
  respecting ownership, version, admission and limits. Repeat for DELAYED and for
  CANCELLED/MAX_RECOVERY_ATTEMPTS_EXCEEDED followed by resume without an override. A regular
  registration of an existing queue, including `always_update`, does not change the identity and
  does not remove the pause.
- Recovery and default resume keep the queue; neither removes the pause or moves the task to the
  internal queue. Separately check a direct workflow without an original queue.
- Check the chains `enqueue(Q) → cancel → pause(Q) → resume without override` and
  `enqueue(Q) → recovery attempts exhausted → pause(Q) → resume without override`, including with a
  restart between the terminal transition and resume. After resume, the queue, partition key and
  application ownership are preserved, there are no claims before the wake; after the wake,
  execution passes the Zaytra admission check. Cover the SDK, DBOSClient and Conductor/Workflow
  Control.
- CANCELLED and MAX_RECOVERY_ATTEMPTS_EXCEEDED with a stored route do not hold global, worker and
  partition concurrency; rate limits and deduplication release keep their existing semantics. Queue
  readers show the terminal status, not backlog; cleanup of such records keeps working. A direct
  workflow without a queue uses the internal fallback after cancel/dead-letter, while a workflow
  with the stored name of a deleted queue does not end up in the internal queue.

### Wake and errors

- Waking a paused queue with a 30 s interval and accumulated backoff requests the nearest poll.
  Waking an already active queue does not change its deadline and backoff.
- A wake during probing/claiming is not lost and does not start a second parallel claim.
- Use barriers to delay a probe and a claim, then change the configuration, apply pause/wake or
  delete/create a queue with the same name. Check that there is no second cycle for that name until
  the old operation completes; the stale completion releases only its own reservation and lane, does
  not change the new deadline/backoff/forcePollPending and does not leave probing/claiming. After
  release, a new operation starts according to the current state; the old token cannot release its
  reservation. Repeat with an SQL error and rollback.
- Delay the hand-off of the result of an already committed claim, change the configuration or
  identity, then allow completion. All received workflows are passed on for execution regardless of
  the generation, and the lane is released exactly once. Repeat with pause and stop: stop waits for
  accepted claims to be processed, and a late callback does not start a new cycle. A dispatch error
  remains observable and does not exclude the workflow from the existing recovery path.
- Pause/wake/pause with reordered notifications ends up paused according to the latest DB record.
- A missed NOTIFY, disabled LISTEN/NOTIFY and a restart detect the persisted pause through
  reconcile.
- DBOSClient without a listener sends the control-write correctly; the executor receives the
  notification.
- Deleting/creating a queue with the same name does not apply an old probe or control notification.
- Delay a full reconcile with a test barrier, delete/create a queue with the same name and send a
  dirty signal: the partial refresh does not start until the current snapshot is applied, the signal
  is not lost, the next read establishes the new identity, and the old response cannot be applied
  after it. Repeat with the reverse order of queries and with a snapshot in which the queue was
  absent.
- Check at most one metadata read in flight, preservation of a dirty signal for the same name during
  the await, no starvation of the full reconcile and no mass deletion of states on a read error. A
  concurrency change is applied regardless of the pause state.
- For the partial refresh and the full reconcile, separately inject a sequence of SQL errors. Check
  the metadata retry intervals with a fixed jitter seed, preservation of the dirty set/full flag and
  the absence of queries before `metadataRetryAt`, including under a stream of notifications and an
  overdue reconcile. No busy loop, no per-queue warning and no parallel metadata reads. After the
  database recovers, the pending pause/wake state is applied without a new signal, a due full
  reconcile takes priority, and a successful read resets the backoff. Check dirty-set overflow
  during an error, signals during a retry query and stop with a pending retry.
- An SQL batch error does not mark queues as empty, does not create a busy loop and does not produce
  N warnings.
- A rollback of a control transaction does not change state and does not deliver a committed wake.
- After shutdown there are no new probes, claims or callbacks resuming the stopped runner.
- The internal Zaytra typed API returns the control state for pause/wake/read; the read does not
  change state. A foreign application is rejected for an owned queue without a state change,
  including a race between owner assignment and control-write; a shared queue is available to
  trusted infrastructure code. Missing and internal queues return typed errors. Pause/wake are not
  registered in the tenant workflow API, broker handlers, HTTP/GraphQL or the Conductor protocol.

Run via `yarn zaytra`. New tests in the diff must be run; a new version of the code must be checked
with a build. Do not run tsc, start/dev server or a browser. Documenting the plan does not require a
build or running tests.

## 14. Next separate stage: multi-queue claim

If measurements show a predominance of constantly active physical queues, readiness is not enough.
The next stage is claiming from several queues in one transaction and fetching statuses in batches.

Start with queues without shared concurrency/rate/partition budgets. Limit claims per queue and per
batch. Lock control rows in a stable order and re-check paused; skipping a locked queue must not
stop the whole batch or break its ordering. Complex budgets require a dedicated algorithm and a
proof of concurrent correctness.

This stage is not a prerequisite for batch readiness + pause/wake being ready. Its QPS and latency
are assessed separately; the reduction in empty-polling operations is not presented as a speed-up of
all loaded dequeue variants.

[runner]: ../packages/dbos/sdk/src/wfqueue.ts
[scheduler]: ../packages/dbos/sdk/src/wfqueue.ts#L707
[poll-queue]: ../packages/dbos/sdk/src/wfqueue.ts#L832
[dequeue]: ../packages/dbos/sdk/src/system_database.ts#L3621
[partition-dequeue]: ../packages/dbos/sdk/src/system_database.ts#L3825
[queue-storage]: ../packages/dbos/sdk/src/system_database.ts#L5303
[recovery]: ../packages/dbos/sdk/src/system_database.ts#L1596
[resume-workflow]: ../packages/dbos/sdk/src/system_database.ts#L1886
[registry]: ../packages/workflow-runtime/src/registry/WorkflowRegistry.ts
[bootstrap]: ../services/bootstrap/src/main.ts
[load-review]: ../specs/docs/architecture/dbos-postgres-load-review.md
[registry-doc]: ../specs/docs/packages/workflow-runtime/registry.md
