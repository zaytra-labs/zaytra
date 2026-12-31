---
id: "dlvx"
type: contract
title: Policy delivery and observations
status: verified
service: operations
parent: "[[specs/canonical/services/operations/index]]"
owners:
  - operations
related:
  - "[[specs/canonical/services/audit/contract-security-history]]"
  - "[[specs/canonical/services/operations/contract-instance-settings]]"
api:
  - ops:Mutation.retrySnapshots
  - schedule:operations.tick
implementation:
  - services/operations/src/kernel/Kernel.ts
  - services/operations/src/kernel/Delivery.ts
  - services/operations/src/kernel/Schedule.ts
  - services/operations/migrations/domains/0000_foundation/0003_foundation__schedule.sql
  - services/operations/src/workflows/reconcile-global/ReconcileGlobalWorkflow.ts
  - services/operations/src/workflows/reconcile-global/deliverBatch.ts
  - services/operations/src/workflows/reconcile-global/dto/index.ts
  - services/operations/src/kernel/assignmentPublication.ts
  - services/iam/src/repositories/organization/capacity.ts
  - services/iam/src/repositories/project/ProjectRepository.ts
  - services/operations/migrations/domains/0000_foundation/0000_foundation__operations.sql
---

## Requirements

### BR-dlv1 — Independent installation

Instance settings and limit policy must advance separately. Failure to deliver either revision must
not invalidate the other owner's last confirmed observation.

Each service and target must advance independently. Repair must retry the latest desired revision
and expose lag and failure separately from confirmed values.

#### SC-dlv1 — One owner is offline

IAM installs a newer revision while another service is unavailable. Reconnection installs the latest
revision without regressing IAM.

#### SC-dlv4 — Reordered delivery

A bounded batch receives replies in reverse order. A resumed pass processes their outcomes in the
original order, records a conflicting report separately from a transport failure and never marks a
replacement revision failed for a previous attempt.

#### SC-dlv3 — Retired organization

IAM confirms deletion. Operations stops scheduling deliveries for that target. An unavailable status
lookup preserves the assignment and records the error separately from delivery. Reconnection clears
the error after a matching activation.

### BR-dlv2 — Observation freshness

Authenticated owner samples must advance independently of policy. Equal revisions must preserve
sample time and reject changed data. Unavailable, lagging or expired observations must be stale.

Only a newer complete report must retire absent targets. A partial response, a failed delivery or an
old report must preserve the last known samples.

#### SC-dlv5 — Membership disappears

An active member owning no organizations has a measured zero. After the last membership disappears a
newer complete IAM report removes that sample. Replaying a previous report cannot recreate it.

#### SC-dlv2 — Delayed report

A missing sample has null value and time. A delayed older sample cannot replace a newer total or
refresh its age.

### BR-s8dp — Installed transitions

An owner must install all future switches and expiry fallbacks with the current terms. A scheduled
change must affect subsequent admissions from its inclusive effective instant even during an
Operations outage. A temporary override must cease at its exclusive end. The effective fallback must
follow the then applicable profile and project default. Installation must not report an early
switch. Unavailable keys must be visible separately from delivery lag.

#### SC-s8dp — Switch and expiry offline

One owner confirms a future downgrade and a temporary project exception. With Operations offline the
owner switches on time and the exception expires into the lower bound. A delayed owner retains its
own installed version, reports lag and catches up on the latest revision. Neither transition changes
an existing gauge total.

#### SC-tm16 — Two transitions occur in the same millisecond

A profile switches at `.123456Z` and a temporary override expires at `.123457Z` of the same second.
The installed policy preserves both transitions. At the first instant the override still applies. At
the second instant the owner uses the new profile's fallback.
