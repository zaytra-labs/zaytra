---
id: "sr15"
type: shared
title: S15 - Coordinated service recovery
owners:
  - platform-operations
  - service-owner
tags:
  - soc2-ready
  - operations
  - p1
  - cc7-5
  - cc9-1
includes:
  - spec: "cmr1"
    ref: "[[specs/canonical/shared/command-application-recovery]]"
  - spec: "hgc1"
    ref: "[[specs/canonical/shared/workflow-history]]"
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
  - spec: "qpc1"
    ref: "[[specs/canonical/shared/workflow-queue-control]]"
  - spec: "wfc2"
    ref: "[[specs/canonical/services/workflow-control/control-storage]]"
  - spec: "25r9"
    ref: "[[specs/canonical/services/events/workflow-dispatch]]"
  - spec: "drcx"
    ref: "[[specs/canonical/services/iam/contract-deletion-recovery]]"
  - spec: "tlcx"
    ref: "[[specs/canonical/services/iam/contract-tenant-lifecycle]]"
  - spec: "m7rf"
    ref: "[[specs/canonical/services/media/contract-file-read-model]]"
---

## Requirements

### BR-rc15 — Recover a consistent system before resuming effects

Service owners must approve recovery objectives, compatible versions and a tested restore
sequence. They must isolate the recovery environment, suspend external effects, account for
database and workflow checkpoints, publication receipts, object versions and key dependencies,
reapply restrictions and invalidate stale caches before resuming traffic in stages.

#### SC-s215 — Recover with unequal restore points

The business and workflow databases are restored to different instants. Operators compare
receipts with provider outcomes and withhold uncertain work. Reads, writes, queues and
notification delivery resume separately. Measured data loss and time to recovery,
discrepancies, corrective owners and a repeat date remain available.
