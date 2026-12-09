---
id: "4l3d"
type: feature
title: Workflow `appInstallationCreate`
status: draft
service: apps
owners:
  - apps
parent: "[[specs/canonical/services/apps/index]]"
implementation:
  - services/apps/src/workflows/app-installation-create/AppInstallationCreateWorkflow.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---
