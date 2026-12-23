---
id: "4tih"
type: feature
title: "`applicationUserStatusChangedEvent` workflow"
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
implementation:
  - services/iam/src/workflows/ApplicationUserCreatedEventWorkflow.ts
  - services/iam/src/services/ApplicationUserLifecyclePort.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---

## Requirements

### BR-as01 — Only an actual status transition is published

The workflow must start after an application user transition between `active` and `blocked` has been
atomically committed. The input `previousStatus` and `status` must differ, and `changedAt` must
match the committed transition. Setting the current status again or rolling back the operation must
not publish `applicationUserStatusChanged`.

#### SC-as11 — User blocked

IAM commits the application user transition from `active` to `blocked` together with the mandatory
revocation of its active credentials. After the commit, the workflow starts with both statuses and
the moment of the change.

#### SC-as12 — Setting the current status again

An administrator sets `blocked` on an already blocked application user. No new transition occurs,
and no status change event is published.

#### SC-e7hs — Invalid transition rejected

The input contains identical statuses, a value outside `active` and `blocked`, a missing
`changedAt`, or an inconsistent application and organization. The workflow ends with an explicit
error before `events.emit` and does not canonicalize the corrupted input into a valid transition.

### BR-as02 — The status event contains the exact transition and tenant scope

The workflow must pass to `events.emit` an `applicationUserStatusChanged` event with
`applicationId`, `applicationUserId`, `previousStatus`, `status` and `changedAt`. The context must
contain the target `organizationId`, the subject must be the application user, and the source and
default actor must be `iam`. The event must not contain PII, credentials or a list of revoked
sessions.

#### SC-as13 — Publishing a transition to blocked

A stored `active` → `blocked` transition creates an event with the same statuses and `changedAt` for
the correct application user. The payload does not expose email, phone, tokens or session IDs.

### BR-as03 — Retries and consecutive transitions are semantically distinct

Retrying the same transition with the same `changedAt` must result in one event. A subsequent
reverse transition must have a separate execution and the next sequence value for the same subject.
A failed publication must remain visible as a workflow error and resume with the same event
identity.

#### SC-as14 — Retrying a transition after a failure

The workflow stops after the event is stored but before the Events result is received. The retry
returns the stored result and does not create a second event.

#### SC-as15 — Blocking and subsequent unblocking

The application user first transitions to `blocked`, then to `active`. Two separate events are
published with the corresponding status pairs and an increasing sequence.

#### SC-k2rp — Concurrent transitions are serialized per subject

Two post-commit facts for the same application user arrive at the same time. Events orders them by
the committed transition order and assigns distinct consecutive sequence values; retrying one fact
does not take an extra value and does not change the order of the other.
