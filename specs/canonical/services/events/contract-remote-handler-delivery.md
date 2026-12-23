---
id: "e4z7"
type: feature
title: Remote delivery to event handlers
status: verified
service: events
owners:
  - events
parent: "[[specs/canonical/services/events/index]]"
includes:
  - spec: "j4u8"
    ref: "[[specs/canonical/shared/broker-action-invocation]]"
depends_on:
  - "[[specs/canonical/services/events/workflow-dispatch]]"
tags:
  - events
  - delivery
  - broker
  - http
---

## Requirements

### BR-g6p2 — Subscribers are determined by the manifest regardless of availability

The Events service must determine exact single and batch subscriptions from the versioned manifests
of the configured services. A health check or process availability must not add or remove a
subscriber from the accepted delivery snapshot.

#### SC-r3n8 — Remote subscriber unavailable when the job is created

The manifest declares a matching handler, but its process is temporarily unavailable. Events creates
and stores the job for this handler with its metadata instead of completing the event as having no
subscribers.

### BR-d8x5 — A network failure keeps the delivery unfinished

A transient connection error to the handler process must be classified as a retryable delivery error
and handled by the existing durable workflow. It must not turn into a missing handler, a successful
delivery, or a separate Events transport queue.

#### SC-k2m9 — Handler process recovers

The first attempt does not reach the remote process. The job remains unfinished, DBOS applies the
stored retry policy, and the next attempt after recovery calls the same handler with the same event
identifier and idempotency key.

### BR-v7c4 — Only Events creates a remote event identity

The handler delivery endpoint must accept event calls only from an authenticated process that owns
the Events service. A regular action call or a process of another service must not get the right to
create `caller.kind: event` through envelope fields. Remote delivery must use
`POST /internal/broker/v1/events/dispatch`.

#### SC-p5h2 — Media impersonates Events delivery

The Media process sends a well-formed event delivery request and specifies Events as the caller. The
recipient rejects the request before the handler and does not create a trusted event context.

### BR-n4q6 — The producer is restored from the stored event

Events must pass the producer from the stored `event.source` to the remote handler, and the
recipient must create from the verified envelope the same `BrokerCallContext` as with a local
`callEvent`. A producer from the payload or from arbitrary transport metadata must be ignored.

#### SC-a9w3 — Payload contains a spoofed source

The stored event was created by Media, and its payload contains the field `source: iam`. The remote
handler receives `caller.service: media`; the payload value does not affect authorization or batch
grouping.

### BR-y3m8 — HTTP acknowledgement reflects completion of the handler attempt

Events must consider a call attempt complete only after receiving a typed handler result or a proven
error before execution started. Accepting an HTTP request without a result must not be considered a
successful delivery, and asynchronous delivery without acknowledgement is not allowed.

#### SC-f6d1 — Connection lost during the handler

The remote process accepted the call, after which the connection was lost before the result. The
delivery is not considered successful. It is retried after the delay of the handler policy with the
same `jobId` and `idempotencyKey`, by which the handler recognizes an effect that it has already
applied. Without a retry, a restart of the subscriber would lose the delivery.
