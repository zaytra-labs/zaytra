---
id: "fz53"
type: feature
title: Workflow `emit`
service: events
owners:
  - events
parent: "[[specs/canonical/services/events/index]]"
implementation:
  - services/events/migrations/domains/0100_events/0103_events__publication_inventory.sql
  - packages/event-contracts/src/audit-receipt.ts
  - services/events/src/kernel/Kernel.ts
  - services/events/src/workflows/AuditPublication.ts
  - services/events/src/repositories/Repository.ts
  - services/events/src/repositories/models/publications.ts
  - services/events/src/repositories/models/domainEvents.ts
  - packages/event-contracts/src/types.ts
  - packages/event-contracts/src/platform.ts
  - packages/service-config/src/declaration.ts
  - services/events/src/runtime-declaration.ts
  - packages/event-contracts/src/idempotency.ts
  - services/events/src/workflows/EventEmitWorkflow.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
related:
  - "[[specs/canonical/services/audit/contract-security-history]]"
  - "[[specs/canonical/services/iam/contract-deletion-recovery]]"
  - "[[specs/canonical/services/events/contract-public-events]]"
  - "[[specs/canonical/shared/broker-workflow-invocation]]"
---

## Requirements

### BR-e3m7 — An event is published only with a durable identity

A tenant hold or pending deletion must allow publication of committed effects, including lifecycle
events. The publisher must preserve the admitted identity and the original scope.

The `events.emit` workflow must accept an event as a child call of another workflow or as a start
with a stable idempotency key, which an App uses outside its own workflow. For such a start the
command identifier of the publication takes the place of the parent workflow identifier in all rules
of this specification, and it is the same for every repeat of the request. The input must contain
non-empty `eventType`, `emitKey`, `context.organizationId` or `context.instanceId`, `subject.type`,
`subject.id`, a payload, and the trusted identifier of the source service. A call without a command
identity or with an empty `emitKey` must fail with an error before the event is stored.

#### SC-k8p2 — Publishing from a parent workflow

A parent workflow calls `events.emit` with a full context and a non-empty `emitKey`. The service
accepts the event and binds it to the parent workflow identifier.

#### SC-v5n1 — Call without a durable identity

A client calls `events.emit` without a command identity or passes an empty `emitKey`. The call fails
with an error, and neither the event record nor the delivery start happens.

#### SC-ecp1 — Publishing with the parent's administrative identity

An administrative workflow publishes an event through another service instance. Publication and
delivery preserve the original scope pair, project, and user. The parent receives the publication
result; a request for the result from another user, project, scope pair, or service is rejected.
Publishing an event to a scope pair other than the parent's scope pair is rejected.

#### SC-ecp2 — Background publication without an administrative user

A background workflow publishes an event with an explicit scope pair. The source service receives
the publication result and continues delivery when the API and the executors are deployed
separately. The service scope does not grant administrative permissions and does not allow reading
the result of an administrative call, or of a call from another scope pair or another service.

### BR-q4d9 — The event identity is deterministic

The publication identity must deterministically depend on the parent workflow identifier,
`eventType`, and `emitKey`, and `eventId` additionally on `scopeType + scopeId`. A repeat of the
same call must reference the same event and must not create a second record. The same `emitKey` in
another parent workflow or for another event type must form a different identity. Reusing the same
logical publication with a different scope must fail even after transport cleanup.

#### SC-y2f6 — Repeating one publication

One parent workflow publishes an event again with the same `scopeType + scopeId`, `eventType`, and
`emitKey`. Both executions get the same `eventId`, and the log contains one event record.

#### SC-a9r4 — Separating semantically different publications

The parent workflow, the event type, or `emitKey` changes. The new publication gets a different
`eventId` and is not merged with the previous one.

### BR-t7c3 — The stored event contains a full delivery snapshot

Before delivery starts, the service must store `eventId`, `eventType`, `source`, the payload,
`emitKey`, the parent workflow identifier, the context of the scope pair, user, correlation, and
causation, the subject, and the actor. A passed actor must be stored unchanged; when it is missing,
the source service with type `service` must become the actor.

The snapshot record and the checkpoint of the DBOS transactional step must be committed in one
PostgreSQL transaction. A repeat after commit returns the stored publication time and
`eventSequence`; an error inside the step does not leave a partially published event.

#### SC-h6w9 — Preserving the passed context

The publication contains a user, `correlationId`, `causationId`, and a system actor. The event
received by the handler contains the same values and the same payload snapshot.

#### SC-b1s5 — Default actor

The publication contains no actor. The stored event specifies an actor of type `service` with an
identifier equal to the trusted source service.

#### SC-ep01 — Repeat after the publication is committed

The transactional step stored the event, but the caller lost the result. A repeat with the same
identity returns the original publication time and sequence number. The log contains one record, and
the checkpoint corresponds to its successful commit.

#### SC-ep02 — Error after the insert inside the transactional step

After the event is inserted, an error occurs before the transactional step commits. Neither the
event record nor a successful checkpoint exists. The next successful publication for the same
subject gets the sequence number it would have gotten without the rolled-back attempt.

### BR-m8j2 — Correlation is preserved or created deterministically

A passed `context.correlationId` must be stored unchanged. If no correlation is passed, the service
must deterministically derive it from the parent workflow identifier, so that a repeated execution
returns the same value.

#### SC-d3x7 — Inheriting the correlation

The parent publishes an event with `correlationId`. The stored event and the subsequent delivery use
this value.

#### SC-p4k8 — Creating a correlation on a repeat

The parent does not pass `correlationId`, and the publication resumes after a failure. The first and
the repeated executions get the same automatically created correlation identifier.

### BR-u6e4 — Time and sequence are assigned at storage

The service must assign the actual storage time and a positive, monotonically increasing
`eventSequence` within the combination of `scopeType + scopeId`, `subject.type`, and `subject.id`.
Assigning a sequence for one subject must be concurrency-safe. A repeat of an already stored
publication must return the original time and sequence.

Private facts and integration events share one sequence per subject. Public subscribers can see
gaps. For a private-only publication the acknowledgement must return the ID, type and sequence of
the same first persisted fact.

The returned publication time must match the stored event at microsecond precision, including when a
duplicate is acknowledged after dispatch. The source's application time remains separate from
publication time.

#### SC-f9t2 — Sequence of a subject's events

Two different events are stored sequentially or concurrently for one subject of one scope pair. They
get different increasing `eventSequence` values without a gap caused by the concurrent write.

#### SC-c7q1 — Independent sequences

Events belong to another scope pair, subject type, or subject identifier. Their sequences are
assigned independently.

#### SC-n2v6 — Repeat after storage

A stored publication is executed again. The service returns the original `timestamp` and
`eventSequence` without assigning new values.

### BR-z5g8 — A payload is required for storage

The payload must allow a canonical representation and the computation of a stable fingerprint. A
missing or unsupported payload must fail the publication with an error before the event record and
delivery are created.

#### SC-r3b9 — Unsupported payload

The publication contains a value for which a stable fingerprint cannot be computed. The service
rejects the publication, the event does not appear in the log, and handlers are not called.

### BR-w1h6 — Publication stores the event and enqueues the scope pair coordinator

Publication must only store the event with the status `pending` and enqueue the delivery coordinator
of its scope pair with a delay of about one second to accumulate a batch. Enqueueing is
deduplicated: if the scope pair coordinator is already waiting in the queue or running, the
publication joins it. Publication must not wait for delivery or for handlers to complete and does
not accept delivery mode parameters. A subsequent delivery error must not change the successful
publication result.

#### SC-e8m4 — Publishing without waiting for handlers

The parent publishes an event. After storing it, the publication enqueues the scope pair coordinator
and returns the result, even if the handler has not been called yet. A subsequent handler failure is
handled by the delivery mechanism and does not turn the publication into an error.

#### SC-j6a3 — Failure between storage and coordinator enqueueing

The event is stored, but execution is interrupted before the coordinator is enqueued. After
resumption, the storage is not duplicated, and the enqueueing joins the existing scope pair
coordinator or enqueues a new one. If the enqueueing never happens, the event is picked up by a
coordinator enqueued by the scheduler.

### BR-p6y2 — The publication result does not promise delivery

A successful result must contain `eventId`, `eventType`, `eventSequence`, `publishedAt`, and the
status `pending`. The result must not contain a delivery mode or a delivery workflow identifier. A
repeat of a publication with the same identity must return the previously stored event.

A restartable publication must keep its original event identifier, correlation identifier, sequence
and audit facts across attempts, including a failure after persistence.

An operator must be able to see delayed delivery from the age of the oldest event that has not
finished, without reading the publication results.

#### SC-egr1 — A retained publication failed after storage

An assignment event and its audit fact commit before dispatch enqueueing fails. The failed execution
remains in history. A retry starts a new attempt, reuses the event and audit fact and returns the
original publication receipt. A changed input under the same key conflicts.

#### SC-v8k5 — Publication result

The event is stored. The result reports its identity, sequence, publication time, and `pending`,
without claiming that delivery has started or finished.

#### SC-m3r7 — Repeating a publication with the same identity

The parent publishes the event again with the same scope pair, type, and `emitKey`. The result
contains the previous `eventId`, `eventSequence`, and `publishedAt`, and no new record is created.

Publishers and Events derive the same publication identity from the accepted child workflow ID,
event type, emit key and scope pair. A different event type or ID cannot acknowledge delivery.
Reusing the same logical publication key in another scope fails as a conflicting publication. No
sequence number in that scope is consumed.

### BR-v9a2 — Publication receipts outlive transport snapshots

Events must persist each publication identity, fingerprint and assigned sequence independently of
transport retention. Audited publications and their private group snapshots commit together. A
private fact requires the Audit batch action, even when there are no public subscribers. A fact
published by a workflow is recorded under the command ID of that workflow. A fact published with any
other request identity is recorded under the ID of the publication itself.

#### SC-u8a6 — Audited publication outside a workflow

An action publishes an audited event with a content identity and no command ID. Events accepts the
publication and records its fact under the ID of the publication. A retry of the same request
returns the same fact.

#### SC-u8a4 — Publication after cleanup

After acknowledged events are removed, replay returns the original receipt. A changed payload under
that identity conflicts. A new publication advances the subject sequence.

### BR-s9q1 — Publication ownership and scope

Events must bind every receipt, sequence and immutable snapshot to the scope type and nonempty ID.
Instance producers must own the declared contract and use the deployment ID. The subject must come
from the committed transition. A replay changing scope must fail.

#### SC-s9q1 — Equal identifiers

A tenant and the deployment share an ID and a subject. Independent publications both start at
sequence one. Reusing the first receipt in the other scope fails without advancing either counter.

### BR-h8pu — Preserve the original audit publication receipt

A published audit fact must retain its instance, event identity, source, application and publication
times, original sequence and semantic digest with the publication receipt. Reads for independent
reconciliation must not expose transport payloads or depend on a live delivery.

#### SC-h8pu — Dispatch storage expires

The source inventory still identifies an applied fact after cleanup of its transport snapshot.
Replaying the original publication leaves its original receipt and sequence intact. A different fact
with that identity is rejected.
