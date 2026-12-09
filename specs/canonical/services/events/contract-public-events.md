---
id: "p7e2"
type: contract
title: Public and internal platform events
status: draft
service: events
owners:
  - events
parent: "[[specs/canonical/services/events/index]]"
implementation:
  - packages/event-contracts/src/events.ts
  - packages/service-runtime/src/broker/emitEvent.ts
  - packages/service-runtime/src/decorators/EventHandler.ts
depends_on:
  - "[[specs/canonical/services/events/workflow-emit]]"
related_adrs:
  - "[[specs/docs/adrs/framework-distribution]]"
tags:
  - events
  - contracts
---

## Requirements

### BR-u4v8 — An event is published only through the contract

A platform or client service must publish an event only through the typed publication, which accepts
an event type with a described contract and a payload that matches this contract. Publishing a type
without a contract, a payload of another type, or a payload with a missing required field must be
rejected by type checking before the service starts. Starting the `events.emit` workflow directly
from service code must be rejected by a source code check.

#### SC-w3j7 — Publishing according to the contract

A project workflow publishes `projectUpdated` with the project identifier and an audit envelope.
Type checking passes, and the event is stored the same way as when `events.emit` is called.

#### SC-n6d1 — Publishing without a contract

A service tries to publish an event type that is not among the contracts, or `projectUpdated`
without an audit envelope. Type checking fails, and the service does not build.

#### SC-q2r8 — Publishing a client's own event

A client service declares the contract of its event `reportGenerated` as an extension of the public
event map. The service publishes this event, and another service declares a typed handler for it;
type checking passes. Publishing `reportGenerated` with the payload of another event is rejected.

#### SC-b6h4 — The event type is chosen by an expression

A service publishes an event whose type is chosen by a condition between `fileCreated` and
`projectUpdated`, with a `projectUpdated` payload. Type checking fails because the payload does not
match the `fileCreated` variant.

### BR-k2x6 — A handler receives a typed event

A handler subscribed to a public event type must receive an event with the payload from the contract
of that type, and when subscribed to several types, one of the events of those types. Declaring a
handler that expects the payload of another type must be rejected by type checking.

#### SC-c8q4 — Project change handler

A client service declares a `projectUpdated` handler. The handler receives an event with the fields
of the `projectUpdated` contract, and declaring the same handler with a `fileDeleted` payload fails
type checking.

### BR-h9m3 — Internal events are not available to the client

Each platform event type must be either public or internal and have one owner service. A public
subscription and a public publication must not accept an internal type. Internal events must be
published and handled only by platform services through platform facilities that are not part of the
public API of the distribution. A service that does not own an internal event must not list it in
its `contributions` as an audited event or a notification trigger; such a declaration must stop
startup.

#### SC-f2t9 — Client subscription to an internal event

A client service declares a `roleCreated` handler. Type checking fails, and Audit keeps receiving
`roleCreated` through the platform subscription.

#### SC-t9k3 — Binding a notification to another service's internal event

A client service declares a notification definition with the trigger `roleCreated`. Startup stops
with an error that names the service, the event, and its owner `iam`. The `iam` service may list
`roleCreated` in its `auditedEvents`.

### BR-a3p6 — An App does not publish platform events

An App must publish only events of its own types. An App publication with an empty event type or
with the type of a public or internal platform event must be rejected before the event is stored, so
that a platform event is published only by its owner service.

#### SC-e5x7 — App publishes a project event

An App calls `events.emit` with the type `projectUpdated`. The call is rejected with an App outgoing
call authorization error, and the event is not stored. Publishing an event of its own type by the
same App succeeds.

### BR-m5r1 — A public contract change comes with a migration

Removing a public event or one of its fields, renaming, changing the type or meaning of a field, and
moving a public event to internal must be released only together with a changelog entry and a
codemod for updating the client. Adding a public event or an optional field must come with a
changelog entry. Changing an internal event must require neither.

#### SC-z1y6 — Removing a field of a public event

A release removes a field from the `fileUpdated` payload. The release contains a changelog entry and
a codemod that migrates the client's handlers to the new contract or marks places for manual
editing.
