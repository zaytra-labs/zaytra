---
id: "k9p4"
type: feature
title: Change history event ingestion
status: draft
service: audit
owners:
  - audit
parent: "[[specs/canonical/services/audit/index]]"
related_adrs:
  - "[[specs/docs/adrs/decisions#ADR-006]]"
api:
  - audit batch event subscription to AUDITED_EVENT_TYPES
implementation:
  - services/audit/src/handlers/AuditEventHandlers.ts
  - services/audit/src/domain/AuditEvent.ts
  - packages/event-contracts/src/audit.ts
  - packages/event-contracts/src/audit-schema.ts
  - packages/service-framework/src/registries.ts
  - services/audit/src/repositories/AuditEntryRepository.ts
  - services/audit/src/repositories/global-id-where-mappers.ts
  - services/audit/src/resolvers/admin/AuditEntryMapper.ts
  - services/audit/migrations/domains/0000_foundation/0000_foundation__schema.sql
tags:
  - audit
  - events
  - ingestion
  - idempotency
---

## Requirements

### BR-g2c7 — Audit subscribes to an explicit list of events with an audit envelope

Audit must declare a batch handler only for the types from the shared list `AUDITED_EVENT_TYPES` and
must not subscribe to all events. The audit envelope must be built by a shared typed builder that
accepts only a type from this list, so an envelope for an unlisted type, including a computed name,
is not created. The builder must validate the envelope against the same rules Audit applies on
delivery and throw on a violation, so the step that publishes the event fails and the event is not
published. The builder does not undo a mutation committed by an earlier step of the command: a
producer that must keep the mutation and the envelope atomic builds the envelope inside the step
that writes the mutation. A new event type with an audit envelope requires extending the list.
Events of other types are not delivered to Audit. History records are ordered by the event time and
sequence, not by processing time, so reordered delivery of different types of the same aggregate
does not change the history.

#### SC-h7n2 — Delivery of listed types only

A producer publishes an event of a listed type with an audit envelope and an event of an unlisted
type. Audit receives the first one in a batch call and creates an entry; the second one is not
delivered to it.

#### SC-a7n4 — Invalid envelope fails the producer

A producer builds an audit envelope for a listed event type, but the envelope repeats an operation
position. The builder throws an error that names the event type and the invalid field. The workflow
step that publishes the event fails, so the command reports an error instead of success, and no
event with this envelope is published. A mutation that an earlier step of the command already
committed is not rolled back.

#### SC-p3d8 — Different types of one aggregate processed out of order

For one aggregate, `fileUpdated` is processed before `fileCreated`. Both records are stored, and the
history returns them in the order of the events' publication time.

### BR-q2m7 — Only events with an audit envelope are projected

Audit creates an entry only for an event whose `payload.audit` is an object. An event without an
audit envelope is acknowledged without creating audit state.

#### SC-p4c8 — Event without an audit envelope

Events delivers a domain event without a `payload.audit` object. Audit acknowledges the delivery as
successful without creating an audit entry, operations, or targets.

#### SC-a9w5 — Valid aggregate mutation event

Events delivers a valid event with `payload.audit.kind = aggregate-mutation`. Audit creates exactly
one audit entry for the event ID and stores all declared operations and the targets available for
the timeline.

### BR-b8k4 — Only trusted event delivery is accepted

An event with an audit envelope is accepted only from an event caller with a non-empty delivery
idempotency key. Any other caller, or a delivery without a key, is rejected with the code
`AUDIT_EVENT_REJECTED` without retry.

#### SC-t6m3 — Untrusted write source

If the caller is not event delivery, or the delivery does not contain an idempotency key, the event
with an audit envelope it passes is rejected with `AUDIT_EVENT_REJECTED`. The error is marked as
non-retryable, and no audit state is created.

### BR-n5v9 — The envelope is consistent with the event identity

Audit accepts an envelope of version `1` in which `payload.projectId` matches `audit.projectId`, and
the type and ID of the event subject match `audit.aggregate`. The event sequence is positive, and a
user actor contains an ID. Identity types in the envelope are Global ID types of any owner: a
platform service, a built-in App, or a project service that declares them in
`contributions.globalIdTypes`; a type that is not registered in the Audit runtime is rejected,
because its history could not return a Global ID for it. A type has one owner: two services that
declare the same type fail runtime startup, and an invalid or taken code fails it with the name of
the service. An entry stored earlier stays readable when its type is no longer registered, for
example after its service is removed from the configuration: the history returns the type name and
the stored ID as it is instead of a Global ID. A violation of any of these conditions returns
`AUDIT_EVENT_REJECTED` without a partial write.

#### SC-a7n5 — Aggregate of an App or project type

A service of a customer project declares the Global ID type `Monitor` in
`contributions.globalIdTypes` and publishes an event whose subject and audit aggregate have the type
`Monitor`. Audit accepts the event and stores the entry: the aggregate type, operation target types
and application subject types may be any Global ID type name, not only a type of a platform service.

#### SC-a7n7 — Audit runs in another runtime than the owner of the type

A project service declares the Global ID type `Monitor` in `contributions.globalIdTypes` and runs in
another runtime than Audit. Audit stores its events, and the history returns their aggregates and
targets with `Monitor` Global IDs, because every runtime registers the types declared by all
configured services.

#### SC-a7n8 — An unregistered identity type

A producer builds an envelope whose aggregate type is `Monitro`, a misspelling of the registered
`Monitor`. The builder throws an error that names `aggregate.type`; an event with such an envelope
that still reaches Audit is rejected with a non-retryable `AUDIT_EVENT_REJECTED`, and no audit state
is created.

#### SC-a7p1 — A Global ID type declared by two services

Two configured services declare the Global ID type `Monitor` in `contributions.globalIdTypes`. The
runtime does not start, and the error names both services and the type. A service that declares a
code below 1000 or a code of another type fails startup with an error that names the service.

#### SC-a7p2 — History of a type that is no longer registered

Audit stored entries of the type `Monitor`, and the service that declares `Monitor` is then removed
from the configuration. The history still returns these entries: their aggregate, operation targets
and application subjects have the type `Monitor` and the stored ID instead of a Global ID, and the
other entries of the page are returned as before.

#### SC-f2y7 — Inconsistent aggregate identity

If the project, type, or ID of the aggregate in the audit envelope does not match the event
envelope, Audit rejects the event with `AUDIT_EVENT_REJECTED` without creating an entry, operations,
or targets.

#### SC-n8r4 — User actor without an identifier

Audit rejects with `AUDIT_EVENT_REJECTED` an event in which the event actor has type `user` but has
no ID. No audit state is created.

#### SC-u4p6 — Unsupported kind or schema version

The event contains a `payload.audit` object, but its `kind` differs from `aggregate-mutation` or its
`schemaVersion` differs from `1`. Audit returns a non-retryable `AUDIT_EVENT_REJECTED` and does not
create audit state; the presence of the object does not allow an incompatible envelope to be
silently skipped.

#### SC-b7v2 — Event has no subject of the change

A trusted delivery passes a valid event without `actor`. Audit stores a subject of type `SYSTEM`
with no ID and does not try to obtain it from the payload, the aggregate, or the delivery metadata.

### BR-h3k7 — The event tenant is verified as a single organization and project pair

Audit must bind `context.organizationId` and `payload.audit.projectId` into a single tenant identity
and, before storing, verify that the specified project belongs to this organization. A project
identifier from an arbitrary payload field, the aggregate identity, the subject, the source, or the
delivery metadata must not override this pair. A nonexistent project and a project of another
organization are rejected identically with `AUDIT_EVENT_REJECTED`, without disclosing information
about the project and without a partial write.

#### SC-v5m2 — Event contains a consistent tenant identity

A trusted delivery passes a valid event whose organization from `context.organizationId` owns the
project from `payload.projectId` and `payload.audit.projectId`. Audit stores the organization and
project as an inseparable scope of the record, operations, and targets.

#### SC-c7q4 — Project does not belong to the event's organization

The event contains identical `payload.projectId` and `payload.audit.projectId`, but the project does
not exist or belongs to an organization other than `context.organizationId`. Audit returns the same
non-retryable `AUDIT_EVENT_REJECTED` and does not create audit state.

### BR-x3c6 — Operations have an unambiguous order

The audit envelope may contain no operations; such an entry records only the action on the
aggregate. Each operation has a unique non-negative `position`; the stored and returned sequence of
operations is ordered by `position`. A repeated position is rejected with `AUDIT_EVENT_REJECTED`.

#### SC-a7n6 — Envelope without operations

A producer publishes a `CREATE` envelope with `operations: []`. Audit stores the entry with the
aggregate as its only target and returns it with an empty list of operations.

#### SC-x5d9 — Operations delivered out of order

If a valid envelope contains operations with unique positions that are not ascending, Audit stores
all operations. When read, they are returned in ascending `position` order.

#### SC-b3k6 — Repeated operation position

Audit rejects with `AUDIT_EVENT_REJECTED` an event in which two operations of the same envelope have
the same `position`. No audit state is created.

### BR-f7r2 — The audit value state determines whether a value is present

An audit value with state `VISIBLE` contains a JSON-compatible `value`, including an allowed `null`.
An audit value with state `MASKED` or `OMITTED` contains no `value`. An invalid combination, or a
value that does not allow a canonical representation of the event payload, is rejected before the
event is stored.

#### SC-q7h2 — Value already sanitised by the producer

If a change contains a `VISIBLE` value with data and `MASKED` or `OMITTED` values without data,
Audit stores the states and the allowed visible data unchanged. Hidden data does not appear in the
audit entry.

#### SC-j4v8 — Value does not match the state

Audit rejects with `AUDIT_EVENT_REJECTED` an event in which a `VISIBLE` value contains no data or a
hidden value contains data. No audit state is created.

#### SC-m5c1 — Visible value does not allow a canonical representation

A change contains a `VISIBLE` value that is not a valid JSON value or does not allow a canonical
representation. The event is rejected before writing; `null` remains a valid visible value and is
stored as `null`. The producer rejects a `VISIBLE` value of `undefined` when building the envelope,
before JSON serialization can drop the field.

### BR-d4t6 — Changes preserve the semantics declared by the producer

The `changes` list of each operation must preserve the original order. An empty list is allowed for
an operation whose meaning is fully expressed by its type, action, and target. `before` and `after`
are independent nullable audit facts: both values may be absent when the producer intentionally
records only the semantic path and the kind of change. A repeated path is allowed and is not
deduplicated. Audit must not fill in missing values from the event payload, the current aggregate
state, or other operations, and must not silently truncate operations, changes, or allowed visible
values. The event is stored as a whole or does not create a projection.

#### SC-g9v2 — Operation contains no detailed changes

A valid synthetic create or delete operation contains `changes: []`. Audit stores the operation and
returns an empty list, without rejecting the event and without creating artificial changes.

#### SC-r2w8 — Changes repeat a path and contain no values

An operation contains several changes in a specific order, including a repeated path and a change
without `before` and `after`. Audit stores and returns each change in the original order without
deduplicating, reordering, or reconstructing values.

### BR-m2z5 — The projection keeps the full event payload

Audit must store the full JSON representation of the trusted event's `payload` without removing,
adding, or changing values, and return it through the Admin API; the order of array elements must be
preserved. The stored payload is part of the fingerprint of the immutable record. The producer must
remove secrets and other forbidden data before `events.emit`; Audit must not heuristically mask or
transform an already accepted event.

#### SC-q8c6 — Payload contains data outside the audit envelope

A trusted event contains arbitrary JSON payload fields next to `payload.audit`. Audit stores and
returns all these fields together with the audit envelope in the same history event.

#### SC-v7n1 — A repeat differs only in the payload

After the event is stored, a redelivery uses the same event ID and audit envelope but changes
another `payload` field. Audit rejects the repeat as an immutable record conflict and keeps the
original payload.

### BR-w4p8 — A repeated event ID is idempotent and immutable

A repeat of an event with the same event ID and identical normalized content is acknowledged without
creating a duplicate. The same event ID with different content is rejected with
`AUDIT_EVENT_REJECTED` as an immutable record conflict.

#### SC-e9s5 — Identical redelivery

If an audit entry for the event ID is already stored, a redelivery of the same event is acknowledged
as successful. No new entry, operation, or target is created.

#### SC-w6g3 — Conflicting redelivery

If an audit entry for the event ID is already stored, an event with the same event ID and different
immutable content is rejected with `AUDIT_EVENT_REJECTED`. The existing record remains unchanged.

### BR-p6r1 — The subject sequence uniquely determines the event's place in the history

Within the combination of `organizationId`, the event subject type, and the subject ID, each
positive `eventSequence` value may belong to only one event ID. Events may be delivered out of order
and with gaps in the sequence; Audit stores them without waiting for previous values. A different
event ID with an already taken subject sequence is rejected with `AUDIT_EVENT_REJECTED` as an
immutable history conflict, and the existing record is not changed.

#### SC-y8n3 — Another event ID repeats the subject sequence

After an event is stored, a valid event arrives with the same organization and subject identity and
the same `eventSequence`, but a different event ID. Audit returns a non-retryable
`AUDIT_EVENT_REJECTED`, does not change the existing record, and does not create a new projection.

#### SC-n4d8 — Events delivered with a gap and out of order

Audit receives events of one subject first with a larger and then with a smaller, not yet taken
`eventSequence`, with a gap between the values. Both records are stored independently; Audit does
not create the missing records and does not delay acknowledging the delivery.

### BR-j9d5 — Writing the entry, operations, and targets is atomic

Creating an entry, its operations, and the set of targets is atomic. Targets include the aggregate
root and each unique operation target. On a storage error, no partial audit projection remains.

#### SC-c2u7 — Error after storing has started

If storing a valid event fails on the entry, an operation, or a target, the transaction does not
commit any part of that event's audit projection. The infrastructure error is returned as a
retryable `AUDIT_EVENT_INGEST_FAILED`.

#### SC-f3k9 — One target repeats in several operations

The aggregate root is also specified as an operation target, and another target identity repeats in
several operations. Audit stores all operations but creates exactly one target record for each
unique type and ID pair; the timeline returns the entry without duplicates.

### BR-l6s3 — The stored history is append-only

Stored entries, operations, and targets are not updated or deleted.

#### SC-m8z4 — Attempt to change a historical record

An attempt to update or delete a stored audit entry or its child data is rejected. The entry,
operations, and targets remain unchanged.

### BR-k7f4 — History is kept indefinitely until a separate retention contract is adopted

Audit must not assign a deletion date to a record and must not automatically delete history based on
time, project age, or deletion of the aggregate or project. An unused internal retention field does
not change the append-only semantics and must not be available through the Admin API. Any future
physical deletion requires a separate accepted canonical feature with rules for authorization,
tenant isolation, and observability.

#### SC-z3m6 — History outlives deletion of the original state

An aggregate or project is deleted after an audit entry is stored, and an arbitrary period of time
passes. The entry, operations, and targets remain unchanged; the Audit automatic cleanup does not
delete them, and the Admin API does not expose the internal retention field.

### BR-ap01 — The application order is preserved regardless of delivery

For atomic command groups, Audit must store the appliedAt, applicationSequence, original positions,
subject, and group identity passed by the owner. These facts must not be replaced by the publication
time or the event number. The original author is preserved even if unfinished effects were recovered
by another authorized administrator. The history API must return the application facts separately
from occurredAt and recordedAt.

#### SC-ap01 — Late publication of an earlier command

Command A was applied before B, but its event was delivered after recovery, later than the event of
B. The history keeps the smaller applicationSequence and the original appliedAt for A, while
eventSequence reflects the actual publication order. The author of A remains the same. Pagination by
delivery is not renumbered.
