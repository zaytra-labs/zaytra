---
id: "48lu"
type: feature
title: "App `smtp` workflow: `uninstall`"
status: draft
service: apps
owners:
  - apps
parent: "[[specs/canonical/services/apps/index]]"
implementation:
  - apps/zaytra-smtp/src/SmtpApp.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - app-sdk
---
