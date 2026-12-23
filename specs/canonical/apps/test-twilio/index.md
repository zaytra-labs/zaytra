---
id: "ap7t"
type: library
title: Test Twilio App specification
status: verified
owners:
  - apps
implementation:
  - apps/test-twilio/src/TestTwilioApp.ts
  - apps/test-twilio/app.manifest.ts
includes:
  - spec: "x29o"
    ref: "[[specs/canonical/services/apps/workflow-app-test-twilio-install]]"
  - spec: "1qj1"
    ref: "[[specs/canonical/services/apps/workflow-app-test-twilio-update]]"
  - spec: "35be"
    ref: "[[specs/canonical/services/apps/workflow-app-test-twilio-uninstall]]"
tags:
  - app-sdk
---

## Requirements

### BR-d9s6 — The test SMS outbox hides live authentication codes

The test installation must retain ordinary sample messages for assertions. It must replace a
protected login message with a delivery marker that distinguishes a substituted six-digit code from
an unresolved reference, without exposing either value.

#### SC-d9s6 — A sign-in message reaches the test installation

The test client reads the outbox after a protected SMS send. It can identify a successful
substitution and the intended delivery. It cannot retrieve the one-time code.
