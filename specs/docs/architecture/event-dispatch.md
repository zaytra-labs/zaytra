# Domain event delivery

Normative contract: `[[specs/canonical/services/events/workflow-dispatch]]` and
`[[specs/canonical/services/events/workflow-emit]]`. This document describes the design and records
decisions on how handlers tolerate delivery order.

## Event contracts

Normative contract: `[[specs/canonical/services/events/contract-public-events]]`. Event types and
their payloads are described in `packages/event-contracts/src/events.ts`. Each type belongs to one
of two maps:

- `PublicEventMap` — public events. Handlers outside the publishing service rely on them, including
  client services. `EventType` is the union of this map's keys.
- `InternalEventMap` — internal platform events. Their payload changes in any release without a
  changelog entry, and client code can neither subscribe to nor publish them.

`EventOf<T>` returns the event contract by type (the union of contracts for a union of types),
`EventPayloadOf<T>` returns its payload, and `ZaytraEvent` is the union of all public events.

The owner of each platform event is recorded in `PUBLIC_EVENT_OWNERS` and `INTERNAL_EVENT_OWNERS`;
`platformEventOwner(type)` returns the publishing service and an internal-event flag. The compiler
checks both tables for completeness against the maps.

### Client service events

A client service declares its own public event by extending `PublicEventMap`:

```ts
interface ReportGeneratedEvent extends DomainEvent<
  "reportGenerated",
  { reportId: string; rows: number }
> {}

declare module "@zaytra/event-contracts" {
  interface PublicEventMap {
    reportGenerated: ReportGeneratedEvent;
  }
}
```

After that, `emitEvent`, `@EventHandler("reportGenerated")`, and `contributions.auditedEvents`
accept the new type the same way as platform events. Until phase 2 the module is named
`@zaytra/event-contracts`; in the distribution it is `zaytra/events`. A client event type must not
coincide with a platform event type. The example is checked by the test
`packages/service-runtime/src/broker/__tests__/ServiceEvents.spec.ts`.

### Public events

Organization lifecycle events use instance scope. The cutoff and restore timestamps represent the
applied transition even when dispatch is late. Final `projectDeleted` uses the original organization
scope after Media drains. See [[specs/docs/architecture/tenant-lifecycle]].

| Type                             | Publisher  | Payload                                                                                            |
| -------------------------------- | ---------- | -------------------------------------------------------------------------------------------------- |
| `organization.activated`         | iam        | `organizationId`, `handle`, `ownerUserId`, `activatedAt`, `initialProfileCode`                     |
| `organization.ownerChanged`      | iam        | `organizationId`, `previousOwnerUserId`, `newOwnerUserId`, `changedAt`                             |
| `organization.holdChanged`       | iam        | `organizationId`, `source`, `active`, `effectiveSuspended`, `reason`, `generation`, `changedAt`    |
| `organization.deletionRequested` | iam        | `organizationId`, `requestId`, `ownerUserId`, `cutoffAt`, `purgeDeadlineAt`, `lifecycleGeneration` |
| `organization.restored`          | iam        | `organizationId`, `requestId`, `restoredAt`, `lifecycleGeneration`                                 |
| `organization.purged`            | iam        | `organizationId`, `requestId`, `purgedAt`, `lifecycleGeneration`                                   |
| `operations.entitlementsApplied` | operations | `organizationId`, `commandKey`, `profileCode`, `profileVersion`, `externalRef`, `effectiveAt`      |
| `projectCreated`                 | iam        | `projectId`, `organizationId`, `name`, `displayName`                                               |
| `projectUpdated`                 | iam        | `projectId`                                                                                        |
| `projectDeleted`                 | iam        | `projectId`, `organizationId`                                                                      |
| `organizationUpdated`            | iam        | `organizationId`, `affectedUserIds`                                                                |
| `applicationUserCreated`         | iam        | `applicationId`, `applicationUserId`                                                               |
| `applicationUserUpdated`         | iam        | `applicationId`, `applicationUserId`, `changedFields`, `updatedAt`                                 |
| `applicationUserStatusChanged`   | iam        | `applicationId`, `applicationUserId`, `previousStatus`, `status`, `changedAt`                      |
| `applicationUserDeleted`         | iam        | `applicationId`, `applicationUserId`, `deletedAt`                                                  |
| `fileCreated`                    | media      | `fileId`, `projectId`                                                                              |
| `fileUpdated`                    | media      | `fileId`, `projectId`, `changedOperationTypes`                                                     |
| `fileDeleted`                    | media      | `fileId`, `projectId`                                                                              |
| `fileHardDeleted`                | media      | `fileId`                                                                                           |
| `appInstallationCreated`         | apps       | `projectId`, `appInstallationId`                                                                   |
| `appInstallationUpdated`         | apps       | `projectId`, `appInstallationId`                                                                   |
| `appInstallationDeleted`         | apps       | `projectId`, `appInstallationId`                                                                   |

Audit facts use a separate private channel through Events.

| Internal type                                    | Owner       | Consumer                |
| ------------------------------------------------ | ----------- | ----------------------- |
| `auditFactRecorded`                              | events      | Audit                   |
| `installationSecretRevoked`, `projectFilePurged` | apps, media | Private fact generation |

| `roleCreated`, `roleUpdated`, `roleDeleted` | iam | Internal subscribers | |
`applicationRegistrationCompleted` | iam | none | | `bucketCreated` | media | Internal subscribers |
| `cdnConfigurationCreated`, `cdnConfigurationUpdated`, `cdnConfigurationDeleted` | media | Internal
subscribers | | `app.installation.secrets_changed` | apps | none |

An event becomes internal when it describes platform configuration (roles, buckets, CDN) or a
service step (registration confirmation, installation secret rotation) that a client has no reason
to rely on. Turning an internal event into a public one is a changelog addition; the reverse is a
breaking change under the rule below.

### Changing the public contract

A public event is part of the API of the `zaytra` package (ADR
`[[specs/docs/adrs/framework-distribution]]`).

- Adding a public event or an optional payload field is a changelog entry.
- Removing an event or field, renaming, changing a field's type or meaning, or turning a public
  event into an internal one is a breaking change: a changelog entry and a codemod for
  `zaytra upgrade` that migrates client handlers to the new contract or explicitly marks places that
  require manual edits.
- An internal event's payload changes without a changelog entry.

## Publishing

A service publishes an event only through typed functions
(`packages/service-runtime/src/broker/emitEvent.ts`):

- `emitEvent(broker, event, idempotency, options)` from `@zaytra/service-runtime` accepts only
  `EventType`. The input is a union with one variant per type, so the payload is checked against the
  contract of its `eventType`, including when the type is chosen by an expression: an event without
  a contract or with the payload of another type fails typecheck;
- `emitPlatformEvent(...)` from `@zaytra/service-runtime/platform` additionally accepts internal
  types and is intended only for platform services.

Both functions call `runWorkflow("events.emit", …)`. A direct `runWorkflow("events.emit")` call in
`services/` and `apps/` is forbidden by the `no-restricted-syntax` rule in `eslint.config.js`.
`yarn zaytra build` runs ESLint over the `.ts` and `.graphql` files of every service and App, so the
rule is checked in CI. The rule catches only a string literal; it does not detect a call through a
constant.

Apps publish events through the `events.emit` contract of the App broker facade
(`services/apps/src/runtime/AppBrokerFacadeFactory.ts`). The facade rejects publishing with an empty
type and with any platform event type, public or internal: a platform event is published only by its
owning service. There is no typed contract for App events; the App itself validates their payload.

## Subscriptions

A handler declares exact event types with the `@EventHandler(types)` and `@BatchEventHandler(types)`
decorators (`packages/service-runtime/src/decorators/EventHandler.ts`). The decorators accept only
`EventType` and constrain the method signature: `@EventHandler("projectUpdated")` requires a handler
accepting `EventHandlerParams<ProjectUpdatedEvent>` or a supertype, so a handler with another
event's payload and a subscription to an internal event do not compile. A batch handler receives
`BatchEventHandlerParams<EventOf<T>>`.

Notifications subscribes to types that become known at startup from the services' `contributions`,
so they use the platform `@PlatformBatchEventHandler(types)` and `@PlatformEventHandler(types)` with
a payload that has no static shape. These decorators and `emitPlatformEvent` are exported only from
`@zaytra/service-runtime/platform` and are not part of the public `zaytra` API.

An internal event may be referenced in `contributions` (`auditedEvents`, a notification definition's
`triggerEventType`) only by its owning service. The field type is `PlatformEventType`, and
`validateServiceDeclarations` stops startup if another service references someone else's internal
event. This way a client cannot bind a notification to `roleCreated` and start depending on its
payload.

Platform publishers list instance-scoped types in `contributions.instanceEvents`. Startup matches
the publisher with the event owner and the scope with any audit contract. A private-only publication
returns the identity of the private fact. An ownership transfer can publish its public instance
event and include its audit position in the organization update group. Both publications reuse their
original identities if the group acknowledgement is lost.

For each type, an action `service.<eventType>` or `service.<eventType>:batch` is registered. There
is no subscription to all events: `*`, an empty type, a repeated type, and two handlers of the same
kind for one type stop the service from starting. If a service declares both single and batch for a
type, Events calls only batch.

Audit has one mandatory batch route. Services declare `auditContracts` in their runtime
declarations. The platform binds each declaration to its owner. An audited publication supplies
`audit: aggregateMutationAudit(eventType, input)` next to `payload`. Events accepts the public
snapshot and private group snapshots in a single transaction. A declaration with `privateOnly`
creates only private group snapshots. A handler sees no other service's private facts.

Notifications subscribes only to the `EVENT` trigger types from the notification definitions
provided by configured services; without such definitions it subscribes to nothing.

## Event path

1. `events.emit` stores the event as `pending` with a `dispatch_position` from a sequence taken
   after the subject's advisory lock, and enqueues the scope coordinator with a 1 s delay.
2. `events.dispatch` is the single scope coordinator: the non-partitioned `event_dispatch` queue,
   `deduplicationID = events:dispatch:<scopeType>:<scopeId>`, the `return-existing` policy. The
   coordinator starts pages `<id>:page:<n>` and waits for each one for no more than 60 s.
3. `events.dispatchPage` (direct) claims up to 500 rows into `claimed` with `locked_by = <page id>`,
   records a snapshot of subscriptions and the group plan, enqueues deliveries in `event_delivery`,
   starts `events.settlePage`, and moves the rows to `dispatching` (with no subscribers, straight to
   `dispatched`).
4. `events.settlePage` (direct) waits for all deliveries of the page, reads their outcomes from
   `event_delivery_outcomes`, and in a single transaction writes `dispatched` or `failed` + DLQ,
   deleting the read outcomes, then enqueues the next scope coordinator.
5. `events.dispatchFollowUp` (direct), the last step of a coordinator that ended without an error,
   waits for the end of its run and enqueues the next coordinator if the scope still has events to
   claim.
6. `DispatchScheduler`, every 30 s (as a safety net: the coordinator is woken by `emit`,
   `settlePage` and `dispatchFollowUp`), enqueues the coordinator for scopes with `claimed` rows, or
   with `pending` rows when the 8000-event window is not full.

### Why a coordinator has a follow-up

DBOS releases the deduplication ID of a coordinator only when its run ends. The coordinator polls
the result of its last page once a second, so for up to about a second it selects nothing more but
still absorbs every start of its scope. Without the follow-up, an event stored in this gap waits for
the scheduler.

A start joins a coordinator only while that coordinator has not ended, and the event is committed
before the start. The follow-up reads the log after the end, so it sees every event whose start was
absorbed. If its own start joins a newer coordinator, the follow-up of that one makes the same
check. With `claimed` rows or a full window the follow-up starts nothing: the page in the way wakes
the scope through `settlePage`, so the two cannot restart each other in a loop.

The price is one short workflow per coordinator run. The alternatives were rejected:

- Releasing the deduplication ID when the coordinator leaves the delay
  (`releaseDeduplicationOnStart`), with a queue partition per scope. A start would join only a
  delayed coordinator, so a scope with steady publications could enqueue coordinators faster than
  they finish.
- Releasing it on dequeue. This keeps one waiting coordinator, but needs a new column and changes in
  both dequeue queries of the DBOS copy.
- A generation counter per scope in the Events database. Every publication would lock its row, and
  two coordinators of one scope could overlap.
- One more check inside the coordinator, or a shorter scheduler interval. Both only make the gap
  smaller.

Page and settlement steps are retried indefinitely (`EventMechanismRetry.ts`), so these workflows do
not go to `ERROR` because of a step failure. Delivery enqueueing is done in a single checkpoint
step: a retry attaches to already accepted deliveries by deterministic identities.

Starting `settlePage` is a separate checkpoint step that includes broker and registry checks. To
start a direct workflow from a step, the registry enqueues it via the DBOS client into the internal
queue `_dbos_internal_queue` of the API runtime named in the signed admission. This is the standard
execution path for direct workflows during recovery, without a slot in `event_dispatch`. The ID
remains `<pageId>:settle`. An error before acceptance is stored in the attempt's checkpoint; losing
the acknowledgement after acceptance leads to attaching by the same ID. Replay reproduces attempt
results and pauses without nested child checkpoints, so the registry check cannot take the place of
a stored pause.

Batches are formed from consecutive events of one action with the same `source`. When the source
changes, a new batch begins: A(k), B(k+1), A(k+2) produce three batches so that k+2 does not
overtake k+1. Events of another action do not break a compatible sequence. All batches of one action
keep a shared ordering key; re-planning the same pages yields the same delivery identifiers. A batch
is closed when the next event would push the sum of canonical snapshots over 512 KiB
(`MAX_BATCH_SNAPSHOT_BYTES`): the broker rejects a body larger than 1 MiB as a final protocol error.
An event larger than the limit is delivered as a separate batch. The payload is transmitted once,
inside `events`.

## Delivery and outcome

`events.deliver` performs the first handler attempt as the `events.deliver.firstAttempt` step in its
own `event_delivery` slot. A child `events.deliverAttempt` in the `event_handler_attempts` queue is
created only for retries, so a delivery that succeeds the first time costs one workflow. A handler
in the same runtime runs inside the step; workflows it starts are enqueued by the registry rather
than linked to the delivery as children.

Retries are governed by the handler policy (`maxAttempts`, `intervalSeconds`, `backoffRate`, a pause
of no more than one day). A retry receives only the events that failed. An exception without a
verdict and `BROKER_INTERNAL_ERROR` are retried; `ValidationError`, `AuthorizationError`, and errors
with a `retryable` field keep their verdict (`isRetryableHandlerException`).

As its last step, `events.deliver` writes the outcome to `event_delivery_outcomes`; the write is
retried as a mechanism step. `events.settlePage` reads outcomes only from this table, because the
DBOS history of a finished delivery may already have been deleted. The DBOS status answers only the
question "is the delivery running right now": while it is running, settlement waits for it in
bounded intervals of 1 to 60 s and re-reads the table after each. A delivery that is not running and
has not written an outcome goes to the DLQ with `EVENT_DELIVERY_OUTCOME_UNKNOWN`; Events does not
repeat its effect. The coordinator likewise decides the fate of a page owner from the `claimed` rows
in the log, not from DBOS history. Outcomes left over after a page is settled are removed by log
cleanup, except outcomes whose events are still `claimed` or `dispatching`.

## Observability

The `events.dispatchMetrics` action returns process counters and the latest snapshot, which the
scheduler collects at startup and then every five minutes:

- `health.oldestUnfinishedSeconds` — age of the oldest event without an outcome;
- `health.staleClaimed` — `claimed` rows older than 5 minutes; a value above zero logs an error;
- `health.staleDispatching` — `dispatching` rows older than 15 minutes;
- `health.scopesWithFullWindow` — scopes with `pending` rows while the window is full;
- `health.outcomeUnknownDeadLetters` — DLQ entries with `EVENT_DELIVERY_OUTCOME_UNKNOWN`; growth
  since the previous snapshot is logged as an error with the increment;
- `mechanismStepRetries` — retries of the
  `events.dispatchPage`/`events.settlePage`/`events.dispatchFollowUp` steps and of the
  `events.deliver` outcome write, by error code;
- `coordinatorPageFailures` — coordinator completions with `EVENT_DISPATCH_PAGE_FAILED`.

The snapshot is also exported as the `zaytra_events_*` metrics. Alert rules are in
`deploy/observability/security-alerts.yml`.

Organization labels in metrics are forbidden by the observability contract, so the snapshot contains
only aggregates.

## Ordering across types

The delivery key contains the action, and therefore the event type, so events of different types for
the same subject do not wait for each other. Decisions per handler:

| Handler                               | Decision | Mechanism or risk                                                                                               |
| ------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------- |
| Audit batch on `auditFactRecorded`    | tolerant | History uses application time, falling back to publication time for unstamped events. The event ID breaks ties. |
| `fileDeleted`/`fileHardDeleted` (iam) | tolerant | Idempotent commutative cleanup of references.                                                                   |

## Recovering an unconfirmed audit fact

The scheduler reports failed private facts and the age of the oldest pending fact. Inspect the scope
type, scope ID and event ID in `domain_events` and the error code in `dead_letter_queue` without
exporting payloads. Repair the underlying failure first. Using an authorized database operator, call
`SELECT public.redeliver_audit_fact($1,$2,$3,$4)` with the scope type, scope ID, event ID and
incident reference. An empty result means no failed fact matched. The function records the operator
and reason, and changes only the transport generation. The scheduler picks up the pending row.
Confirm the matching event ID in Audit and its dispatched status in Events. A conflicting immutable
digest requires investigation before another attempt. Restore confirmed history from Audit backups.
