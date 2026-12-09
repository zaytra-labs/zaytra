---
id: "69s2"
type: feature
title: Workflow `enqueue`
status: draft
service: notifications
owners:
  - notifications
parent: "[[specs/canonical/services/notifications/index]]"
implementation:
  - services/notifications/src/workflows/NotificationEnqueueWorkflow.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---
