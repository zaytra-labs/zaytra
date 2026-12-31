---
id: "18xc"
type: feature
title: Workflow `ingestEvent`
status: verified
service: notifications
owners:
  - notifications
parent: "[[specs/canonical/services/notifications/index]]"
implementation:
  - services/notifications/src/workflows/NotificationIngestEventWorkflow.ts
  - services/notifications/src/handlers/NotificationEventHandlers.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---

## Requirements

### BR-n4t8 — Notifications subscribes to the types from the trigger registry

Notifications must declare a handler only for the event types from the `triggerEventType` of the
definitions declared by configured services. Subscribing to all events is not allowed. If no
definition specifies an event type, Notifications must not subscribe to events. An event of an
unlisted type is not delivered to Notifications; a new trigger type requires a definition to be
declared by the owner service.

#### SC-n5r2 — The subscription set matches the registry

Two services declare definitions with the trigger types `alphaEntityCreated` and `betaReportReady`,
and one definition has no trigger. Notifications registers exactly two handlers for these types,
without an action for all events and without batch actions.

#### SC-n6q1 — An event outside the registry is not delivered

An event is published with a type that is not among the trigger types of the declared definitions.
Events does not call the Notifications handler for this event.

### BR-nig1 — Event materialization uses the current project identity

For a matching event, Notifications must load an active project by the snapshot project ID
and the event's organization. It must take the optional language from the event snapshot.

#### SC-nig2 — A stale snapshot cannot reopen a project

An event names a project that was closed after publication. Notifications cannot materialize
a new delivery from the old snapshot, even after the slug is reused.
