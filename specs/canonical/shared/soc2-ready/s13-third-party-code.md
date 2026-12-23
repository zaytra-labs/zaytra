---
id: "sr13"
type: shared
title: S13 - Apps and third-party execution
owners:
  - apps
  - security
tags:
  - soc2-ready
  - product
  - p1
  - cc6-6
  - cc6-7
  - cc6-8
  - cc9-2
includes:
  - spec: "apd4"
    ref: "[[specs/canonical/services/apps/app-discovery]]"
  - spec: "cpc7"
    ref: "[[specs/canonical/services/apps/capability-contracts]]"
  - spec: "crd1"
    ref: "[[specs/canonical/services/apps/capability-readiness]]"
  - spec: "55um"
    ref: "[[specs/canonical/services/apps/workflow-app-installation-lifecycle]]"
  - spec: "axrt"
    ref: "[[specs/canonical/shared/admin-extensions-runtime]]"
  - spec: "zx00"
    ref: "[[specs/canonical/shared/platform-integration]]"
  - spec: "b4ad"
    ref: "[[specs/canonical/shared/integration-admission]]"
  - spec: "e4z7"
    ref: "[[specs/canonical/services/events/contract-remote-handler-delivery]]"
---

## Requirements

### BR-rc13 — Authorize executable code and integrations separately

The running inventory must identify every App, supplier, version, owner, authorized capability,
data scope, outbound destination, credentials, schedule and events. Trusted in-process code
must be reviewed as part of the service. Remote integrations must use scoped credentials and an
approved network boundary. Disablement must stop admission, schedules and new deliveries and
revoke obsolete secrets.

#### SC-s213 — Withdraw an integration

An installed provider is disabled with queued work. The runtime denies new calls and the owner
reconciles outstanding work and retained data. Evidence identifies who authorized the version
and revoked its credentials and what happened to work already admitted.
