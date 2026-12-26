---
id: "234o"
type: feature
title: Workflow `deliver`
status: verified
service: notifications
owners:
  - notifications
parent: "[[specs/canonical/services/notifications/index]]"
implementation:
  - services/notifications/src/workflows/NotificationDeliveryWorkflow.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
related:
  - "[[specs/canonical/shared/broker-workflow-invocation]]"
---

## Requirements

### BR-d9s3 — Protected deliveries finish without retaining the proof

A protected dispatch must use the active project routes and pass a reference to the selected
installation. Every terminal outcome of a bound dispatch must release only its own protected
content. A retry must preserve the original reference and cannot extend its validity. A binding
refusal must leave the reference untouched. A lost binding response permits cleanup only for the
exact delivery. After an interrupted provider call the proof must remain usable.

#### SC-d9s3 — The delivery expires during retry

A provider reports a temporary error. The proof expires before the next attempt. No additional send
occurs and the expired content is removed.

#### SC-d9s9 — Delivery stops around the binding step

A terminal rendering failure before binding cancels only the unbound reference. A refused binding
cannot finalize another delivery or an unclaimed reference. An interrupted
delivery that was bound but never dispatched cancels its own proof. An interruption after dispatch
records an unknown outcome and preserves the proof.
