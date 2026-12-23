---
id: "61qt"
type: feature
title: Workflow `appInstallationDelete`
service: apps
owners:
  - apps
parent: "[[specs/canonical/services/apps/index]]"
api:
  - Mutation.appInstallationDelete
implementation:
  - services/apps/src/workflows/app-installation-delete/AppInstallationDeleteWorkflow.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---
