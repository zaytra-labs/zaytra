---
id: "35be"
type: feature
title: "App `test-twilio` workflow: `uninstall`"
service: apps
owners:
  - apps
parent: "[[specs/canonical/services/apps/index]]"
related:
  - "[[specs/canonical/apps/test-twilio/index]]"
implementation:
  - apps/test-twilio/src/TestTwilioApp.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - app-sdk
---
