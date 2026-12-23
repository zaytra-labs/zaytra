---
id: "sr11"
type: shared
title: S11 - Monitoring and escalation
owners:
  - on-call
  - audit
  - security
tags:
  - soc2-ready
  - operations
  - p1
  - cc4
  - cc7-2
  - cc7-3
  - cc7-4
  - cc7-5
includes:
  - spec: "25r9"
    ref: "[[specs/canonical/services/events/workflow-dispatch]]"
  - spec: "wfc2"
    ref: "[[specs/canonical/services/workflow-control/control-storage]]"
  - spec: "f7n2"
    ref: "[[specs/canonical/shared/runtime-process-lifecycle]]"
  - spec: "hu8r"
    ref: "[[specs/canonical/services/audit/contract-security-history]]"
---

## Requirements

### BR-rc11 — Detect loss of evidence as well as loss of service

Each signal must have a collection interval, expected freshness, threshold, responder and
escalation path. A privileged write without evidence, a failed delivery, an unavailable or
overdue archive, a protection policy change and missing telemetry must be distinguishable.
Authentication and recovery anomalies must be evaluated using privacy-safe aggregates. Alerts
must reference restricted evidence without containing credentials or personal data.

#### SC-s211 — Monitoring stops while a delivery is overdue

The independent observer flags lost visibility, records the last good sample and assigns an
owner. The responder records the affected interval, detection and acknowledgement times,
corrective action and recovery sample. A quiet alert stream alone cannot clear the incident.
