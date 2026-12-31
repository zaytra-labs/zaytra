---
distribution: public
tags:
  - architecture
  - iam
  - operations
---

# Tenant lifecycle

IAM owns organization and project state. Operations owns the settings that IAM installs and exposes
the latest confirmed revision separately from the desired one. Clients can start from the current
state and follow changes through public instance events.

## Organization integration

Bind one trusted service name to `services.iam.billingService`. Omission disables the integration.
This binding is independent of permission to assign a technical profile. Code running as that
service can use the typed contracts from `zaytra/broker`. Supply internal organization UUIDs. The
broker identifies the service. Neither command accepts a caller-selected `source`.

```ts
import type { IAM } from "zaytra/broker";

const result = await broker.call<IAM.HoldResult, IAM.SetHoldParams>("iam.setHold", {
  organizationId,
  commandKey: decisionId,
  reason: "Payment overdue",
  externalRef: obligationId,
});
const page = await broker.call<IAM.ListOrganizationStatesResult, IAM.ListOrganizationStatesParams>(
  "iam.listOrganizationStates",
  { organizationId, limit: 50 },
);
```

`iam.clearHold` takes `organizationId`, `reason` and `commandKey`. Keep a key stable across retries
of one decision. Use a fresh key for a later independent decision. A changed input under the same
scoped key results in `IDEMPOTENCY_CONFLICT`. Keep reasons short and free of personal details. They
are included in lifecycle events. IAM records the billing service's changes under `BILLING`.
Operators manage `OPERATOR` through the Ops API. An independent project hold is available only to operators.
The organization and project must both permit ordinary access.

Start durable event intake before the first scan. For a full scan omit `organizationId`, request 1
to 100 items at a time and pass `nextCursor` as `cursor` until it is null. A page reports current
state and can include terminal organizations. The open deletion request appears only while pending.
Retain the newest generation per hold source separately from the lifecycle generation. A hold clear
does not cancel deletion. Deduplicate deliveries by event ID. A scan alone cannot recover a deletion
and restore that occurred between pages.

| Instance event                   | Consumer action                                                                                                                          |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `organization.holdChanged`       | Apply the newer `generation` of the named `source`. Use `changedAt` for effective time.                                                  |
| `organization.deletionRequested` | Record `requestId`, `ownerUserId`, `cutoffAt`, `purgeDeadlineAt` and `lifecycleGeneration`. Stop ordinary tenant activity at the cutoff. |
| `organization.restored`          | Match the request and apply `restoredAt` and the higher lifecycle generation. Recheck all applicable holds.                              |
| `organization.purged`            | Record `purgedAt` and the final generation. Keep independent retention obligations separate.                                             |

See [[specs/docs/architecture/limits-and-billing|Limits and customer billing]] for contact access,
payment recovery during a billing hold, integration admission and the limits API.

## Access and scheduling

A hold or deletion request closes ordinary tenant Admin access, new workflows and application
authentication for the affected organization. Existing Application Realm tokens require live IAM
validation. Revocation, sign-out, authorized recovery and already admitted effects remain available.
A project hold is local to that project and preserves its active or inactive status. The platform
account remains available without the closed selection. On `TENANT_SUSPENDED` discard that selection
and allow the user to choose another accessible tenant.

Apps records skipped occurrences separately from accepted runs that lose their outcome. A delayed
tick from a suspension stays skipped after access reopens. A retry of an accepted launch can
reattach to the existing run. It cannot create a second occurrence.

## Request, restore and purge

A verified tenant owner confirms the exact organization handle. Project requests require
`org.projects:admin`. An instance Owner can request either through the Ops API. Tenant mutations take typed
global IDs and a client-generated `commandKey`. Keep that key until the outcome is known. A lost
response can be recovered by the original signed-in account after leaving the affected selection. A
repeat with a new key is a new request.

The response identifies the target and reports `PENDING_DELETION`. The cutoff is the effective UTC
instant of the transition. The deadline is exactly 720 hours later. Until then an instance Owner or
Admin can restore the matching request, with the original grants, project status, holds and Media.
Restore the parent before a pending child. At the deadline restoration closes even if the scheduler
is offline.

IAM claims the current request once and drains Media before final removal. Child and parent claims
cannot release the same project twice. The organization handle stays reserved. Rely on
`projectDeleted` for final project cleanup. A project included in its parent's purge remains
`PURGING` until publication finishes. IAM then exposes `PURGED` together with the compacted
receipts. The original signed-in account can retry a project deletion without selecting a tenant.

Operations permanently stops policy delivery when it observes irreversible purge. Earlier activation
responses and assignment approvals cannot reopen delivery. Once IAM reports `PURGED`, the Operations
scheduler finishes outstanding assignment publications and removes the organization's policy
snapshots and observations. Failed publications can restart under the original event identity within
the configured workflow retry budget. After this reconciliation, retrying an assignment through
`operations.applyEntitlements` returns `{ state: "PURGED" }`. Reusing the key with other input still
raises `IDEMPOTENCY_CONFLICT`. Published profile versions remain available to other tenants.

## Operating the instance

Owners can set organization registration to `OPEN`, `INVITE_ONLY` or `CLOSED`. The second mode
accepts only valid owner invitations. The third blocks both paths. Wait for the IAM-confirmed
revision before treating an edit as effective. Maintenance closes ordinary tenant use and
registration and displays a banner. The independent Ops API remains available for recovery.
Clearing maintenance preserves existing tenant restrictions.

Schedule notices with a UTC instant or an explicit offset. IAM fixes the audience of verified,
active platform accounts when it accepts the due notice. The acceptance count measures queued
recipients. Mail delivery uses the platform transport and its retry policy.

The Ops API exposes topology, executor observations, dependency status and retained runs. Payload
inspection requires an Owner or Admin, a reason, a durable Audit acknowledgement and fresh
authority. Only a bounded projection of recognized fields is returned. Expired history cannot start
a replacement run. DBOS recovers pending work on executor restart. There is no operator resume or cancel
command.
