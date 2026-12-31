---
id: "25r9"
type: feature
title: Workflow `dispatch`
service: events
owners:
  - events
parent: "[[specs/canonical/services/events/index]]"
implementation:
  - services/events/src/repositories/models/deadLetterQueue.ts
  - services/events/src/repositories/models/eventDeliveryOutcomes.ts
  - services/events/src/workflows/EventSnapshot.ts
  - services/events/src/workflows/EventDispatchPolicy.ts
  - services/events/src/workflows/EventDispatchCoordinator.ts
  - services/events/src/scripts/DispatchScripts.ts
  - packages/workflow-runtime/src/registry/WorkflowRegistry.ts
  - packages/workflow-runtime/src/core/executionContext.ts
  - services/events/src/workflows/EventDispatchWorkflow.ts
  - services/events/src/workflows/EventDispatchPageWorkflow.ts
  - services/events/src/workflows/EventDispatchFollowUpWorkflow.ts
  - services/events/src/workflows/EventSettlePageWorkflow.ts
  - services/events/src/workflows/EventDeliveryWorkflow.ts
  - services/events/src/repositories/Repository.ts
  - services/events/src/DispatchScheduler.ts
  - services/events/src/observability/EventDispatchMetrics.ts
  - packages/service-runtime/src/extensions/security-signals.ts
  - services/bootstrap/src/securitySignals.ts
  - packages/service-runtime/src/decorators/EventHandler.ts
  - packages/service-runtime/src/broker/EventHandlers.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
related:
  - "[[specs/canonical/services/audit/contract-security-history]]"
  - "[[specs/canonical/services/iam/contract-tenant-lifecycle]]"
  - "[[specs/canonical/services/events/contract-public-events]]"
---

## Requirements

### BR-k3v8 — Delivery is isolated by scope pair

A hold or deletion request must not suppress a previously admitted delivery or restart completed
subscriptions. A handler starting ordinary tenant work must still pass live admission.

The `events.dispatch` workflow must accept only `scopeType + scopeId` and pick up events only of
that scope pair. An event of another scope pair must not be selected, changed, or delivered, even if
its `eventId`, type, or subject match. Each batch handler call must contain events of one scope
pair.

#### SC-q7m2 — Picking up events of one's own scope pair

A scope pair has pending events. The coordinator of this scope pair claims them in pages and passes
to handlers only events with the same `scopeType + scopeId`.

#### SC-b5x8 — Events of another scope pair are not affected

Two scope pairs have pending events of the same type and subject with identical identifiers. The
coordinator of the first scope pair does not select, change, or deliver the events of the second;
its events are picked up by its own coordinator. A dispatch page with references for one scope and a
different page scope is rejected before enqueueing. Only delivery workflows take their scope from
the reference list.

### BR-d8n4 — A page is brought to its outcome by the workflow that claimed it

A page of events is claimed by a transactional step of the `events.dispatchPage` workflow: selecting
the rows, moving them from `pending` to `claimed` with the page identifier written to `locked_by`,
and the DBOS checkpoint are committed in one transaction. Page ownership is not transferred: the
outcome is settled by the child `events.settlePage` with an identity derived from the page identity.
Any gap between steps must be closed by continuing the same workflow: by retrying the step, by DBOS
recovery after a process crash, or by resumption after the number of recovery attempts is exceeded.
The claim, subscription snapshot, and group planning steps are replayed from checkpoints; enqueueing
deliveries, starting the outcome, and changing statuses are idempotent. Terminal events are not
claimed again.

#### SC-a2f6 — Resuming a claimed page

A page claimed events, after which the process restarted. The recovered page workflow gets the same
composition from the checkpoint, even though the events are already in `claimed`, and continues with
the same groups and delivery identities. No other workflow takes over the page.

#### SC-w9c1 — Terminal events are not picked up again

The scope's events are already in `dispatched` or `failed`. New coordinators do not select them and
do not call the handlers again.

#### SC-ssr1 — Recovering the start of the page outcome

After the deliveries are enqueued, the start of the page outcome is rejected before DBOS accepts it.
The error is stored as the attempt result; after the cause is fixed and the process recovers, the
page retries the start with the same outcome identity. If the start was accepted but the
acknowledgement was lost, the retry joins the already accepted outcome. Recovery does not skip the
start and does not create a second page outcome; rows move to `dispatching` only after the
acceptance is acknowledged, and a stored earlier outcome is not overwritten. Handlers are not called
again.

#### SC-j078 — Gaps inside a page cause no duplicates or losses

The process crashes after the page is claimed, after some of the deliveries are enqueued, or between
starting the outcome and moving the rows to `dispatching`. In each case, continuing the same
workflow enqueues the missing deliveries with the same identities, joins the already enqueued ones,
and does not call the handlers again. The outcome contains each event of the page exactly once.

### BR-r6p3 — The coordinator picks up accumulated events in pages

The scope pair coordinator must start pages sequentially as direct child workflows. A page must
select at most 500 `pending` rows of its scope pair in `dispatch_position` order, skipping rows
locked by other transactions. No cursor is used: the next page looks up rows by status, so a
late-committed row with a smaller position is not lost. The coordinator waits for the page result
for no longer than 60 seconds; the page returns its result after the deliveries are enqueued, not
after they complete. The coordinator moves to the next page if the current one claimed events, and
finishes on an empty selection, a full window, a running owner of an unfinished page, a wait
timeout, or after 100 pages. Continued pickup is ensured by the next coordinator.

#### SC-h4e7 — Accumulated events are claimed in pages

A scope pair has accumulated 1201 pending events. The coordinator claims pages of 500, 500, and 201
events in `dispatch_position` order, then gets an empty selection and finishes. The caller does not
start individual pages.

#### SC-r8b2 — A slow page does not hold the coordinator

A page takes longer than 60 seconds to enqueue deliveries. The coordinator stops waiting and
finishes, releasing the `event_dispatch` slot; the page continues without a parent and brings its
events to an outcome.

#### SC-v2b9 — Pickup continues after the page limit

The coordinator has claimed 100 pages, and pending events still remain. It finishes, and the next
coordinator, enqueued by a publication, a page outcome, the follow-up of the finished coordinator,
or the scheduler, continues with the remaining events.

#### SC-m8b4 — Events stored while the coordinator is running

While the coordinator is claiming pages, new events are published. They are claimed by the same
coordinator before an empty selection, or by the next coordinator if the current one has already
gotten an empty selection.

### BR-g4p2 — A finished coordinator leaves no claimable events behind

An event stored after the last selection of a coordinator and before the end of its run must be
picked up by a next coordinator without waiting for the scheduler. A page outcome recorded in the
same interval must not lose its wake-up either.

As its last step, a coordinator that finishes without an error must start `events.dispatchFollowUp`
with an identity derived from its own. The follow-up must wait until the coordinator no longer runs
and only then read the event log. If the scope pair has `pending` rows, has no `claimed` rows, and
its window is not full, the follow-up must enqueue the next coordinator with the scope's
deduplication identifier; otherwise it must finish without enqueueing. The follow-up must not occupy
an `event_dispatch` slot and must not claim events itself. A repeat of any of its steps after a
crash must not create a second next coordinator. A coordinator that finished with an error does not
start a follow-up: its next attempt is made by the scheduler's coordinator.

#### SC-g4p1 — An event stored between the empty selection and the end of the coordinator

The coordinator has gotten an empty selection, and its run has not ended yet. A new event is
published, and its publication joins this coordinator. After the coordinator ends, its follow-up
finds the pending event and enqueues the next coordinator. The event is delivered within a few
seconds, before the next scheduler pass is needed.

#### SC-g4p3 — A window freed while the coordinator is ending

The coordinator has stopped on a full window, and its run has not ended yet. A page outcome frees
the window, and its enqueue joins this coordinator. After the coordinator ends, the follow-up
enqueues the next one, and it claims the remaining events.

#### SC-g4p4 — Nothing to claim after the coordinator

After the coordinator ends, the scope pair has no `pending` rows, or has `claimed` rows of an
unfinished page, or its window is full. The follow-up finishes without enqueueing a coordinator. A
page in the way enqueues the next coordinator through its own outcome.

#### SC-g4p5 — The process stops between the end of the coordinator and the next one

The process stops after the coordinator ends, before or after its follow-up enqueues the next
coordinator. DBOS recovers the follow-up, and it enqueues the next coordinator or joins the one
already enqueued with the same identity.

### BR-f2u9 — An empty selection finishes without side effects

If the scope pair has no pending events, the page must not claim rows, create deliveries, or call
handlers, and the coordinator must finish.

#### SC-n7g4 — No events to deliver

The coordinator is started for a scope pair without pending events. The page returns an empty
result, the coordinator finishes, and the event log does not change.

### BR-y5a2 — Subscriptions are declared with exact event types

A handler must declare one event type or a non-empty list of types. For each type, a separate action
is registered: `service.<eventType>` for a single handler and `service.<eventType>:batch` for a
batch handler. The type `*`, an empty type, a repeated type in one declaration, and two handlers of
the same kind for one type in a service must be rejected at registration, before the service starts.
For each page, Events must record a snapshot of the subscriptions of the configured services from
the manifest, only for the exact types of its events, together with the retry policy. An undeclared
type is not delivered to the service. Current runtime availability must not change the set of
subscriptions.

#### SC-zdl5 — Registering explicit subscriptions

A method is declared for two event types. The service registers two exact actions with one method.
Declaring `*`, an empty list, a repeated type, or a second single handler for the same type stops
service startup with a registration error.

#### SC-c3k8 — Only the subscribed service receives the event

An event type is declared by one service and not declared by another. The first service's handler
receives the event; the second service is not called.

#### SC-m9w6 — Event without subscribers

No service has declared a handler for the event type. The event gets `dispatched` without an
external call.

#### SC-uu5j — Recovery from the original subscription snapshot

A page recorded the subscription snapshot, after which one service added a handler for this type and
another removed its own. The resumed page delivers events according to the original snapshot and
with the original delivery identities: the added handler does not receive this page, the delivery to
the removed action completes according to the retry policy with a DLQ record, and there are no
repeated deliveries.

### BR-j7s1 — A batch handler always takes priority

If a service declared both a single and a batch handler for a type, events of that type must be
delivered only to the batch handler. If a service declared only a single handler, it must be called
separately for each event. A batch handler may receive an array of one event.

#### SC-e4v7 — Mixed subscribers

One service provides a single and a batch action for one type, and another only a single one. The
first service's batch action receives the events as a group, its single action is not called, and
the second service's single action is called for each event.

#### SC-z8d2 — Batch of one event

The page has one event of a type for which a service declared a batch handler. The batch action
receives an array of one event, and the single action of this service is not called.

### BR-r3k8 — The batch request size is limited

A batch call must pass the payload of each event once, inside the event itself; there is no separate
array of payloads. A batch must be closed if the next event would make the total size of the
canonical event snapshots greater than 512 KiB, so that the request does not exceed the broker body
limit of 1 MiB. An event larger than the limit is delivered in a separate batch.

#### SC-r3k9 — Large events split the batch

A page of 500 `fileUpdated` events from one source with an average snapshot of 1.4 KB exceeds the
limit. Events forms two batches in page order, each within 512 KiB; no call fails with "Broker
request is too large".

### BR-p4h6 — A delivery has a stable identity

A semantic delivery is defined by the combination of eventId and the full action name. The executing
DBOS workflow gets a stable identity of a single event or of the original batch group. A repeat of
the same workflow uses the stored attempt results and does not call completed handlers again. The
group composition and subscription metadata are recorded before the first attempt.

#### SC-u1r9 — Repeat after a stored attempt

The handler completed, DBOS stored the attempt result, and then the caller lost the response. A
repeat of the previous workflow returns the original result without a new handler call.

### BR-v6q3 — The handler policy is recorded in DBOS

The delivery workflow arguments record maxAttempts, intervalSeconds, and backoffRate from the action
metadata. Without metadata, three attempts, an interval of 1 second, and a factor of 2 are used. A
restart does not replace the policy of an already accepted delivery with the current service
settings.

#### SC-g8b5 — Default policy

A handler without its own policy returns transient errors. Up to three attempts are allowed, with
delays of 1 and 2 seconds between completed failed calls.

#### SC-l2n7 — Policy from metadata

The action declared its own maxAttempts, intervalSeconds, and backoffRate. The accepted delivery
uses these values, including after a process restart.

### BR-c9f4 — One scope pair coordinator is managed by DBOS queues

At most one `events.dispatch` coordinator must run per scope pair: it is enqueued into the
unpartitioned `event_dispatch` queue with the scope's deduplication identifier, and re-enqueueing
while the coordinator is waiting in the queue or running must return the same coordinator. The
coordinator is enqueued by an event publication with a delay of about one second to accumulate a
batch, by a page outcome after its result is recorded, by the follow-up of a finished coordinator
when claimable events remain, and, as a safeguard against a lost wake-up, by the Events scheduler
every 30 seconds for scope pairs with `claimed` rows or with `pending` rows when the window is not
full. While the scope pair has `claimed` rows, the next page is not claimed.

A page enqueues deliveries into the `event_delivery` queue with deterministic identities: deliveries
of one ordering key sequentially in page order, independent keys up to 16 at a time. Deliveries run
in the `event_delivery` queue, and handler retries in the `event_handler_attempts` queue; both are
partitioned by scope pair and ordering key. Each of the three queues has a global and a per-worker
limit of 32, and the concurrency of each delivery partition is one. The coordinator must not hold an
`event_dispatch` slot while waiting for the window to free up or for another page's work. Jobs,
leases, retry timers, and attempt counters in the service table are not allowed; `locked_by` is a
reference to a DBOS workflow, not a lease with an expiry.

Delivery must not block a nested publication of an event of the same scope pair: the handler waits
only for the nested event to be stored and then finishes without waiting for delivery.

#### SC-x5t8 — Two enqueues of the coordinator of one scope pair

A publication and the scheduler enqueue the coordinator of one scope pair at the same time. DBOS
returns the same workflow to both; each event is delivered once. Coordinators of different scope
pairs run in parallel and do not constrain each other's order.

#### SC-n3d1 — Scheduler without events

The log has no `pending` or `claimed` rows. The Events scheduler looks for scope pairs at most twice
a minute and does not enqueue coordinators. A file change publishes events, the publication itself
enqueues the coordinator, and the events move to `dispatched` without waiting for the next scheduler
pass.

#### SC-r3y1 — Process recovery

An executor stops. DBOS recovers the coordinator, the page, the page outcome, and the child
deliveries by their stored identities. Events does not wait for its own lease to expire and does not
create repeated jobs in the service table.

#### SC-ev02 — Nested publication of the same scope pair

All 32 delivery slots are taken by handlers. Each publishes a new event of its scope pair with the
same type and subject, waits for the event to be stored, and finishes. After the slots are freed,
the nested events are picked up and delivered. The queue limit and key serialization do not create a
mutual wait between parents and child events.

#### SC-j4c7 — Single events of different subjects run in parallel

Several events of one type relate to different files. Their single deliveries have different
ordering keys and may run in parallel. Two events of one type for one file and handler start
sequentially.

### BR-m7s3 — The unfinished delivery window is limited per scope pair

A scope pair must have at most 8000 events in the `claimed` and `dispatching` states at the same
time. The limit is checked against the log every time a page is claimed, so it applies across
coordinators: a new coordinator does not get a new window. A page claims no more events than remain
in the window; when the window is full, the coordinator finishes without occupying a queue slot, and
the next coordinator is enqueued by the page outcome that freed the window. The scheduler does not
enqueue the coordinator of a scope pair whose window is full and that has no `claimed` rows. Events
with an unknown delivery outcome do not occupy the window. Fair distribution of shared queue slots
between scope pairs is not guaranteed.

#### SC-g12m — Slow delivery and several coordinators

A handler holds deliveries while publications continue. Coordinators successively finish on the page
limit or on a full window and are enqueued again. The scope's number of events in `claimed` and
`dispatching` does not exceed 8000; when the window is full, the scope pair has no coordinator in
`event_dispatch`; new pages are claimed as outcomes arrive, through the coordinator enqueued by the
page outcome.

#### SC-p2h6 — Full windows of some scope pairs do not stop others

33 scope pairs have their windows filled by slow deliveries. The 34th scope pair publishes events,
its coordinator gets an `event_dispatch` slot and claims pages.

### BR-e1px — A subject's events start being delivered to one action in order

The `dispatch_position` must be assigned when the event is stored, after its subject is locked, so
it is monotonic together with `eventSequence`: if a page sees an event with sequence k+1, event k is
already stored and has a smaller position. The ordering key of a single delivery consists of the
event type, the action, and the subject type and identifier; the ordering key of a batch delivery
consists of the action, which already includes the type. Within a key, deliveries start strictly
sequentially, in page and position order, including attempt retries. Events delivered to one action
must start in the subject's `eventSequence` order. The order between different actions and types is
not guaranteed, so a handler of several types must tolerate their reordering for one subject.

#### SC-ai68 — Concurrent publications of one subject

The transaction of the event with `eventSequence` k+1 started earlier than the transaction of event
k, but waited for the subject lock. The positions preserve the order k, k+1, and delivery to one
action starts in this order at any page boundary.

#### SC-o3xs — Different types of one subject do not wait for each other

`fileCreated` and `fileUpdated` are published for one file, and a handler is declared for both
types. They are delivered through different actions and keys and may be processed in any order
relative to each other; the handler converges to the current state.

#### SC-c91e — A deletion before an update does not restore the projection

A projection handler processes a subject's `fileHardDeleted` before its `fileUpdated` with a smaller
`eventSequence`. The file does not return to the projection: the outdated update is ignored, and a
file missing in Media is removed from the projection.

### BR-a7m5 — A single handler receives the event and delivery data

A single action must receive the full stored event snapshot and a delivery object with `jobId`, the
current attempt number, the maximum number of attempts, and a stable `idempotencyKey` composed of
`eventId` and the action name. The source of the broker call must match the event's `source`.

#### SC-k6p4 — Single call contract

A job is received for the second attempt. The handler receives the unchanged event, `attempt: 2`,
the declared `maxAttempts`, and the same `idempotencyKey` that was passed in the first attempt.

### BR-s8e2 — A batch contains events of one scope pair, type, and source

A batch call must contain at most 500 events of one scope pair, one `eventType`, and one `source`
for one handler action. The handler must receive position-aligned arrays of full events, their
payloads, and delivery objects. Events from different sources must be delivered in separate batch
calls of the same action in page order. A source change among the events of one action must start a
new batch; returning to a previous source must not merge events across an intermediate batch of
another source. Events of other actions must not break the compatible sequence of this action.

#### SC-d4j9 — Splitting incompatible batches

A page contains events of different types and sources. The workflow does not mix them in one call
and passes aligned arrays for each compatible group.

#### SC-bs01 — Alternating sources preserve the subject order

For one subject and event type, k, k+1, k+2 are stored in `eventSequence` order with sources A, B,
A. One batch handler receives three sequential batches: A(k), B(k+1), A(k+2). Event k+2 is not
merged with k across event k+1. The order is preserved when events are split between pages and when
deliveries are re-enqueued with the same identities.

### BR-n1w7 — Independent deliveries may run in parallel

Deliveries with different ordering keys must be allowed to run in parallel within queue limits.
Deliveries of one key must start sequentially, the next one after the previous one completes
together with its retries. A rejected or unacknowledged delivery enqueue must be retried with the
same identity and join an already accepted delivery, without creating a second one.

#### SC-f6c2 — One slow single subscriber

Several single deliveries for different handlers are enqueued at the same time. A slow call to one
handler does not prevent starting calls of the other independent deliveries, but the next delivery
of the same key waits for the previous one.

#### SC-epc1 — Concurrent enqueueing of independent deliveries

A page contains deliveries with different ordering keys and several deliveries of one key. The page
enqueues up to 16 independent keys at a time, and for one key sends the next enqueue after the
previous one is acknowledged. An enqueue failure retries the step with the same identities: already
accepted deliveries are not duplicated, and the order of one key is preserved.

### BR-b3q8 — A successful response completes the job

A handler response with `success: true` must move the corresponding single job, or all jobs of the
batch call, to `succeeded`, release the lease, and clear the last error. A completed job must not be
called again.

#### SC-w2h5 — Successful delivery

The handler returns `success: true`. The job becomes terminally successful, and a repeated execution
of the workflow does not call this handler for the same event.

### BR-g5d1 — A batch error may be partial

When a batch handler responds with `success: false` and a non-empty `failedEventIds`, only the jobs
of the specified events from the current batch must be considered failed, and the rest successful.
Duplicates and unknown identifiers must be ignored. If the list is missing, empty, or contains no
event of the current batch, the whole batch must be considered failed.

#### SC-t9a4 — Partial batch failure

The handler returns two known `failedEventIds` for a batch of five events. The other three jobs
complete successfully, and the error policy is applied only to the two specified.

#### SC-c1v6 — Invalid failure list

The handler reports an error without `failedEventIds`, with an empty list, or only with unknown
identifiers. The error policy is applied to all jobs of the called batch.

### BR-h7k3 — A retryable error continues the workflow

A response with retryable: true allows the next attempt if maxAttempts is not exhausted. An
unexpected handler exception is retried within maxAttempts: handlers are idempotent at the delivery
level, and the broker passes any unknown exception as `BROKER_INTERNAL_ERROR` without a retryability
flag. An error that declares its own verdict (domain, validation, authorization, or protocol) keeps
it. DBOS stores the result of the completed attempt and durably waits for a delay of intervalSeconds
× backoffRate^(attempt - 1), capped at one day. The next batch attempt includes only the remaining
failed events.

#### SC-m4s8 — Retry after a transient error

With an interval of 2 seconds and a factor of 3, the first transient error leads to a delay of 2
seconds, and the second to 6 seconds. Successful batch events are not included in the next call.

#### SC-y9e5 — Handler exception

The handler throws an exception. A retryable network error allows continuing according to the
policy; a final error returns the stored failed result without a new call.

#### SC-h7k4 — Unknown exception of a remote handler

A handler in another runtime throws an unexpected exception, and the broker returns
`BROKER_INTERNAL_ERROR`. Events retries the delivery according to the handler policy until
maxAttempts is exhausted; the event goes to the DLQ only after the last failed attempt, with an
attempt count greater than one.

### BR-a2r4 — The first attempt runs as a delivery step

The first handler call attempt must run as a DBOS step inside `events.deliver` and must not create a
child workflow. Each retry runs as a separate child workflow `events.deliverAttempt` in the
`event_handler_attempts` queue. The result of the first attempt is stored in the history of the
delivery itself, so a repeated delivery after the history of completed workflows is deleted uses it
rather than waiting for a child workflow result. The attempt number, `maxAttempts`,
`idempotencyKey`, delays, error classification, and writing the outcome to the outcome log do not
depend on whether the attempt runs as a step or as a child workflow. The first attempt call occupies
the `event_delivery` slot of its delivery and is therefore bound by the same global, per-worker, and
partition limits as a retry.

#### SC-a3c5 — Successful first attempt

The handler returns `success: true` immediately. One `events.deliver` workflow is created for
delivering the event to a single subscriber, and `events.deliverAttempt` is not created. The
delivery outcome is recorded with an attempt count of 1.

#### SC-a4k6 — Retry after the first attempt

The first attempt of a batch returns a retryable error for one of two events. After the policy
delay, a child `events.deliverAttempt` is created with `attempt: 2` and only the failed event; the
handler receives the same `idempotencyKey` as in the first attempt.

#### SC-a5d7 — Process failure during the first attempt

The process stops after calling the handler but before the step result is stored. On recovery, the
delivery calls the handler again with `attempt: 1` and the same `jobId` and `idempotencyKey`; the
handler's idempotency prevents a repeated effect. After the step result is stored, the handler is no
longer called for the first attempt.

#### SC-a6f8 — Nested workflow start from a first-attempt handler

A handler running in the same runtime as the delivery starts or awaits its own workflow during the
first attempt. The start is accepted through a DBOS queue and is not rejected because it runs inside
a step; waiting for event delivery is still rejected with `EVENT_DELIVERY_WAIT_FORBIDDEN`.

### BR-e2r6 — A wait timeout does not prove that the handler has finished

Events must not consider a call finished because of a JavaScript timeout, release its admission, or
start a new attempt while the previous call may still be running. Continuing requires a received
result or a quiescence proven by the owner. An unknown outcome does not turn into a final failure
and does not allow the effect to be written again. A lost connection to a remote handler is a
retryable network error (BR-h7k3): the retry carries the same `idempotencyKey`, so the handler does
not write the effect again.

#### SC-p7u3 — Slow handler

The handler stays active longer than the usual wait time. Events keeps waiting; a parallel retry is
not started, and the event is not declared finally completed.

### BR-z4c9 — A final error is stored as the result

A non-retryable error or the last allowed failed attempt completes the delivery workflow with a
durable negative result. A regular replay does not restart the delivery. After all deliveries of the
page complete, `events.settlePage` stores a diagnostic DLQ record for each finally failed
eventId/action pair. This record does not schedule a delivery or retries. The DLQ contains the scope
pair, the correlation, the handler, the code, the message, and the attempt count; recording the same
pair again does not create a duplicate. Diagnostics are kept for 30 days from the first failure.

#### SC-a6n2 — Non-retryable business error

The first attempt returns retryable: false. The delivery returns a negative result, a repeat with
the same workflow ID does not call the handler, and the page outcome stores the message and the
code.

#### SC-j8f4 — Attempts exhausted

The last attempt returns a transient error. No new attempt is created; the result and the DLQ record
the original number of completed attempts.

### BR-z4d1 — An unknown delivery outcome is visible to the operator

Every five minutes, the Events scheduler must read the number of DLQ records with the code
`EVENT_DELIVERY_OUTCOME_UNKNOWN` into the delivery metrics snapshot and log an error, with the
current number and the increase, when this number has grown since the previous measurement. A number
unchanged since the previous measurement is not logged again. The scheduler must take the first
snapshot at startup, so a restart does not look like a lost snapshot.

#### SC-z4d2 — A record with an unknown outcome appeared

A delivery completed without a recorded outcome, and the page outcome stored a DLQ record with
`EVENT_DELIVERY_OUTCOME_UNKNOWN`. At the next measurement, the metrics snapshot shows the new
number, and the log contains an error with an increase of one record; subsequent measurements
without new records do not repeat the error.

#### SC-z4d3 — The scheduler starts

A process with the scheduler role starts. The snapshot metrics appear at once and not after the
first five minutes, and the alert about a missing snapshot does not fire.

#### SC-edq1 — Mass final failure

Several handlers finally reject the page's events. The terminal statuses and the diagnostics of all
failed pairs are committed in one transaction. A diagnostics write error rolls back both the
statuses and the new diagnostic records. Recording again updates the error and the attempt count of
each pair without duplicates and without extending the retention period from the first failure.

### BR-ze9h — The delay of delivery is published

With each measurement of the event log the scheduler must publish the age of the oldest unfinished
event and of the oldest unfinished Audit fact, the numbers of stale events, full scopes, failed
Audit facts and unknown outcomes, and the time of the measurement. The values must contain no
organization, subject or event identifiers. The time must make an old measurement distinguishable
from a healthy log.

#### SC-ze9h — Subscribers fall behind

A subscriber stops answering, and an Audit fact waits for twenty minutes. The published ages grow
with each measurement and the alert fires. When the scheduler stops too, the time of the last
measurement gets old and a separate alert reports that the delay is unknown.

### BR-u9x5 — The event status reflects the page outcome

An event goes through the statuses `pending`, `claimed`, `dispatching`, and one of the final
`dispatched` or `failed`. `claimed` means that a page has claimed the event but not all of its
deliveries are guaranteed to be enqueued; `dispatching` means that all deliveries are enqueued and
the outcome is awaited. An event without subscribers gets `dispatched` when the page is transitioned
after the deliveries are enqueued; the page outcome does not affect it. `events.settlePage` must
wait for the results of all deliveries of the page and, in one transaction, record the outcome only
of the events of this page: `dispatched` for fully successful ones and `failed` with a DLQ record
for events with a final failure of at least one handler. Transitioning the page to `dispatching`
must not overwrite an outcome already recorded by `events.settlePage`. If a delivery workflow failed
with an error, the outcome for its events is unknown: they get `failed` and a DLQ record with the
code `EVENT_DELIVERY_OUTCOME_UNKNOWN`, and the other events of the page get their own outcome;
Events does not repeat the effect itself. The log states are a representation of the result, not a
retry queue of their own.

As its last step, a delivery workflow must record its outcome (the successful and failed events, the
attempt count, and the error) in the Events delivery outcome log. `events.settlePage` must take the
delivery outcome only from this log and must not read the delivery result from the DBOS history,
which may be deleted right after it completes. The DBOS status is used only to answer whether the
delivery is running now; a missing record means that the delivery is not running. A delivery that is
not running and has not recorded an outcome has an unknown outcome. Each wait for a running delivery
is limited to at most 60 seconds, after which the outcome is read from the log again, so deleting
the history does not extend the wait beyond one period. Recording the page outcome deletes the
outcomes of its deliveries in the same transaction; outcomes left without a page outcome are deleted
by the event log cleanup.

#### SC-q2b7 — All subscribers succeed

All deliveries of the event return successful results. The event gets `dispatched` and the delivery
completion time.

#### SC-v3g8 — One subscriber failed finally

One handler failed, and another is still running. The page outcome waits for the second; only after
its final result does the event get `failed`.

#### SC-l5d9 — Delivery workflow error

The workflow of one delivery failed with an error because of an invalid group. Its events get
`failed` and a DLQ record with `EVENT_DELIVERY_OUTCOME_UNKNOWN`, the other events of the page get
their own outcome, and the page outcome completes successfully.

#### SC-erx1 — Exhausted delivery recovery frees the window

The workflow of one delivery of the page has exhausted its recovery attempts and is in the
`MAX_RECOVERY_ATTEMPTS_EXCEEDED` state. Its events get `failed` and DLQ records with the code
`EVENT_DELIVERY_OUTCOME_UNKNOWN`; successful deliveries of the other events keep their outcome. The
page outcome completes, the events free the scope's window, and the coordinator can claim the next
page. Events does not resume the delivery that exhausted recovery and does not call its handler
again.

#### SC-hg01 — Delivery outcome after its history is deleted

A delivery recorded a successful outcome and completed, and its DBOS history was deleted before the
page outcome reached it. The page outcome takes the outcome from the delivery outcome log, and the
events get `dispatched`. A delivery whose DBOS record disappeared without a recorded outcome gives
its events `failed` and a DLQ record with `EVENT_DELIVERY_OUTCOME_UNKNOWN`.

#### SC-hg02 — The wait outlives the delivery record

The page outcome is waiting for a running delivery, and the DBOS record of the delivery is deleted
right after it completes. The wait ends at its deadline, the page outcome reads the outcome from the
log and continues without waiting for the deleted record to appear.

#### SC-hg05 — Cleanup does not touch the outcome of an unfinished page

The page outcome is delayed longer than the event retention period, and the outcome of one of its
deliveries is already recorded. Cleanup keeps this outcome while the delivery's events are in
`claimed` or `dispatching`. The page outcome reads the outcome from the log, and the events get
`dispatched`, not `failed` with `EVENT_DELIVERY_OUTCOME_UNKNOWN`. An outcome whose events have
already gotten an outcome is deleted by cleanup based on age.

#### SC-w1jt — A fast outcome before the page transition

All deliveries of the page completed, and `events.settlePage` recorded the outcome before the page
moved the rows to `dispatching`. The page transition does not change the already recorded
`dispatched` and `failed`.

#### SC-r597 — Page with events without subscribers

Some events of the page have no subscribers. They get `dispatched` when the page is transitioned,
and `events.settlePage` records the outcome only for the events that have deliveries.

### BR-m6t1 — A final failure does not block subsequent events

A final handler failure must not block the scope's subsequent pages and subsequent events of the
same subject: the event goes to `failed` and the DLQ, and the key queue continues working.
Publication does not acknowledge delivery, and no publishing party waits for handlers to complete. A
delivery error must not change the already committed result of the command that published the event.

#### SC-s7k4 — A failure of one event does not stop the others

A handler finally rejects an event. It gets `failed` and a DLQ record, and subsequent events of the
same subject and subsequent pages of the scope pair are delivered.

#### SC-ev03 — Repeated enqueue with the same identity

A delivery enqueue was accepted, but the acknowledgement was lost. A repeated enqueue with the same
identity joins the existing delivery: the handler is called once.

### BR-pe6a — A mechanism step failure is retried without moving to ERROR

Steps of the `events.dispatchPage`, `events.settlePage` and `events.dispatchFollowUp` workflows, as
well as the outcome recording step of `events.deliver`, must be retried on error without limit, with
a durable pause from 25 ms to 30 seconds. Such a failure is an infrastructure failure or an Events
defect, not a handler failure: the event must not go to the DLQ, and the workflow must not move to
`ERROR`. A retry of a mechanism step must not call the handler again. A transient error passes
without operator intervention; a code or data defect is retried until it is fixed, and after the fix
the scope pair continues working without intervention. `claimed` rows older than 5 minutes, the
number of step retries by error code, DLQ records with `EVENT_DELIVERY_OUTCOME_UNKNOWN`, and
coordinator completions with `EVENT_DISPATCH_PAGE_FAILED` must be observable.

#### SC-i7ph — Defect in a page step

Page group planning throws an exception. The page remains `PENDING` and retries the step, the
coordinator finishes when the wait times out, the next coordinators see a running owner and finish
immediately, the rows remain `claimed`, and the alert for `claimed` rows older than 5 minutes fires.
After the code is fixed, the next retry passes, the page completes, and the scope pair continues
working.

#### SC-x4qq — Events database temporarily unavailable

The Events database is unavailable during the subscription snapshot, the transition of the page to
`dispatching`, and the outcome recording. The steps are retried; after recovery, the page and the
outcome complete without `ERROR`, handlers are not called again, and events with a final failure go
to the DLQ exactly once.

### BR-j613 — The coordinator recovers the owner of an unfinished page

If, when claiming a page, the scope pair has `claimed` rows of another page, the coordinator must
read the owner's status. The DBOS status answers only whether the owner is running now; a missing
record means that it is not running. Whether the owner has finished the page is determined by the
coordinator from the event log: a page leaves `claimed` before it completes, so an owner without
`claimed` rows has finished its work even if its history is already deleted. A running owner brings
the page to completion itself, and the coordinator finishes without waiting. An owner that is not
running and holds no `claimed` rows is not in the way: the coordinator continues pickup. The
coordinator resumes an owner that exceeded the number of recovery attempts and waits for it with the
same 60-second limit; if no result is obtained within this time, the coordinator continues pickup
when the owner no longer holds `claimed` rows, and finishes on the wait timeout if it does. A
repeated failure of the resumed owner finishes the coordinator with the error
`EVENT_DISPATCH_PAGE_FAILED`, and the next attempt is made by the scheduler's coordinator. An owner
in `ERROR`, as well as an owner without a DBOS record that still holds `claimed` rows, finishes the
coordinator with the error `EVENT_DISPATCH_PAGE_FAILED` without resumption. An owner cancelled by an
operator is not resumed automatically: the scope pair is stalled until it is resumed in DBOS. A
resumed page uses its stored composition, subscription snapshot, and delivery identities.

#### SC-nq7p — Recovery without new events

After claiming, a page exceeded the number of recovery attempts, and there are no new events. The
scheduler finds the scope pair by its `claimed` rows, the coordinator resumes the original page, and
the deliveries pass without duplicates.

#### SC-k155 — A cancelled page is not resumed

An operator cancelled a page with claimed events. The rows remain `claimed`, the coordinators finish
without resumption, and the scope pair is stalled until the page is resumed in DBOS.

#### SC-t2ed — Page in ERROR

A page failed with an engine error outside the steps. The coordinator finishes with
`EVENT_DISPATCH_PAGE_FAILED` without trying to resume it; the rows remain `claimed`.

#### SC-hg03 — The owner finished, and its history is deleted

A new page ran into `claimed` rows of another page, but by the time the status is read, that page
has already moved the rows to `dispatching`, completed, and its DBOS record has been deleted. The
coordinator finds no `claimed` rows of the owner in the log and continues pickup without the error
`EVENT_DISPATCH_PAGE_FAILED`. If, however, the owner's record is deleted while its rows remain
`claimed`, the coordinator finishes with `EVENT_DISPATCH_PAGE_FAILED`, the rows remain `claimed`,
and they trigger the alert for `claimed` rows older than 5 minutes.

### BR-o62i — Waiting for delivery is available only to an external party

The `events.awaitDelivery` action must accept a scope pair, a list of events, and a wait limit, and
return the current status of each event and a flag indicating that all of them have reached
`dispatched` or `failed`. A call from an event handler or from an action nested in it, including in
another runtime, must be rejected with `EVENT_DELIVERY_WAIT_FORBIDDEN` before waiting. Synchronously
starting a delivery workflow and requesting its result through the broker from a handler are also
rejected.

#### SC-v8q2 — A handler cannot wait for delivery

A single or batch handler calls `events.awaitDelivery` or tries to synchronously start a delivery
workflow. The call is rejected with `EVENT_DELIVERY_WAIT_FORBIDDEN` before waiting; the same applies
in a nested action. Publishing through `events.emit` is allowed.

#### SC-e5e0 — External wait for delivery

An external caller waits for two published events. The action returns their final statuses and the
completion flag; when the limit expires, it returns the current statuses without the completion
flag.

### BR-ev01 — Handler calls preserve the trusted source

The internal `events.dispatchPage`, `events.settlePage`, and `events.deliver` allow only the trusted
Events caller. The broker fills in the caller's service itself; a passed callerService field does
not grant the right to spoof the source. Batch events must belong to one scope pair and producer,
and their identifiers must not repeat.

#### SC-ev01 — Spoofing the internal source

Media calls events.deliver, passing callerService: events. The broker keeps the real caller, Media;
the workflow is rejected before the handler is called.

### BR-esr1 — Delivery restores an immutable snapshot by a verifiable reference

The claimed page and the delivery and attempt arguments must store references to events with the
scope pair, routing metadata, and fingerprints of the payload and of the full snapshot. The full
snapshot is stored in the event log. Before calling the handler, the service must read the snapshots
within the scope pair, restore the order of the references, and verify both fingerprints and the
metadata. The mutable delivery status, position, and page owner are not part of the snapshot
fingerprint. An unavailable, missing, or modified snapshot must abort the attempt before the handler
is called.

The subscription set and the retry policy must be recorded separately from the snapshots. Rereading
a snapshot must not create a checkpoint with the full payload. Log cleanup must not delete pending
events and events in `claimed` or `dispatching`. After the results of all attempts are stored, a
repeat of a completed delivery uses the DBOS results without reading the snapshot.

The event time in the snapshot must be normalized to six-digit UTC before measuring its encoded size
or computing its fingerprint.

#### SC-tm20 — Retry preserves the snapshot timestamp and encoded size

Dispatch reads a publication and later reads it again after a duplicate acknowledgement. The
original event time, encoded byte count and fingerprint are identical. An equivalent offset produces
the same fingerprint. A one-microsecond change fails verification before a subscriber runs.

#### SC-esr1 — Retry with the original context and order

A batch contains several events with a user, an actor, a sequence, and a causation. The read returns
the rows in a different order. The handler receives the full original snapshots in reference order.
A partial retry reads only the failed events and preserves their original context.

#### SC-esr2 — Corrupted or missing snapshot

After the page is claimed, the payload or context of an event is modified, or the row is missing.
The attempt is rejected before the handler is called, the delivery workflow fails with an error, and
the page outcome records `failed` for the event with the code `EVENT_DELIVERY_OUTCOME_UNKNOWN`
without repeating the effect.

#### SC-esr3 — Cleanup while waiting for a retry

An event older than the retention period is in dispatching, and the handler is waiting for the next
attempt. Cleanup keeps the event available. After the results of all handlers and the terminal
status are stored, cleanup may delete the snapshot; a repeat of the completed workflow returns the
stored result.

#### SC-esr4 — An arbitrary handler result is not stored by the infrastructure

The handler returns a successful response with a large data field. The attempt stores only the
success flag, the delivery stores the identifiers and the attempt count, and the page outcome stores
the event statuses. The data field does not appear in their stored results.

### BR-v9a3 — Private delivery has per-event outcomes

Events must route `auditFactRecorded` exclusively to the required Audit batch action and retain
failed snapshots for recovery. Track the number of failed facts and the oldest pending age. Record
terminal error codes and attempt counts per event. A complete success or an identical replay
acknowledges the fact.

Requeuing a failed audit fact must mark its dead letter retried in the same transaction. Only the
current page can mark it resolved on success or failed again on failure. The unknown-outcome count
includes retained diagnostics even after recovery. The failed fact count reflects current failures.

#### SC-q8h1 — Mixed permanent and transient outcomes

A batch contains a successful fact, a rejected fact and a transient failure. Only the transient
failure is retried. The rejected fact keeps its original outcome and attempt count.

### BR-s9q2 — Recovery preserves scope

The scheduler, claims, ordering keys, retries, outcomes, diagnostics and recovery must use both
scope fields. Redelivery must match the failed private fact before advancing its generation.

#### SC-s9q2 — Parallel recovery

Two scopes with equal IDs receive independent pages. Retrying one leaves the other page and window
unchanged. An incorrect type cannot requeue the failed fact. Cleanup preserves it until Audit
acknowledges persistence.
