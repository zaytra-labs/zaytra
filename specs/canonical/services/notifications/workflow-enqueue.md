---
id: "69s2"
type: feature
title: Workflow `enqueue`
status: verified
service: notifications
owners:
  - notifications
parent: "[[specs/canonical/services/notifications/index]]"
related:
  - "[[specs/canonical/services/iam/contract-tenant-lifecycle]]"
implementation:
  - services/notifications/src/actions/NotificationBrokerActions.ts
  - services/notifications/src/infrastructure/templates/loadNotificationProject.ts
  - services/notifications/src/handlers/NotificationIngressService.ts
  - services/notifications/src/runtime-declaration.ts
  - services/notifications/src/workflows/MaterializationWorkflowBase.ts
  - services/notifications/src/scripts/deliveries/MaterializeNotificationScript.ts
  - services/notifications/migrations/domains/0700_commands/0700_commands__results.sql
  - services/notifications/src/repositories/Repository.ts
  - packages/workflow-runtime/src/registry/CommandResults.ts
  - services/notifications/src/workflows/NotificationEnqueueWorkflow.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---

## Requirements

### BR-neq1 — Enqueue resolves the project under its organization

The workflow must resolve an active project with both internal IDs before materialization. The
notification must carry only the project ID and display name as template data. The workflow must
preserve the supplied locale separately. A hold after admission must preserve materialization.
An independent project hold must preserve delivery for the active organization's configured
authentication sender. Ordinary new notifications must remain suspended.

#### SC-neq2 — A producer supplies an unrelated organization

A producer requests delivery from a real project with another organization's ID. The lookup returns
no active project, so no occurrence or delivery is created.

#### SC-nh41 — A sender project is held after admission

An active sender project accepts a notification and then receives an operator hold. The accepted
notification can still be materialized. An ordinary new enqueue is declined. The organization's
sign-in code still uses the configured active sender. Suspending the organization closes sign-in.

### BR-nec9 — Enqueue records materialization and delivery acknowledgements

A repeated enqueue command must reuse the materialization result, including the original delivery
IDs. The workflow must reject a missing command ID or request hash before materialization.
Each accepted delivery start has a separate acknowledgement.

#### SC-nec9 — Replay after a partial dispatch

The worker skips acknowledged deliveries and resumes the remaining delivery starts with their
original identities.

### BR-d9s2 — A protected reference belongs to one delivery

An authentication notification must bind its protected reference to its materialized delivery,
recipient, channel and project before dispatch. A retry must reuse this binding. An invalid or
expired binding must prevent dispatch.

#### SC-d9s2 — A reference is presented for a second delivery

The same reference is supplied with a different recipient or delivery ID. No provider receives the
message and the original binding cannot be reassigned.
