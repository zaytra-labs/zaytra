---
id: "sr10"
type: shared
title: S10 - Process privileges and secret distribution
owners:
  - platform-operations
  - service-runtime
tags:
  - soc2-ready
  - product
  - p0
  - cc6-1
  - cc6-3
includes:
  - spec: "v9r0"
    ref: "[[specs/canonical/shared/runtime-execution-roles]]"
  - spec: "k3m8"
    ref: "[[specs/canonical/shared/runtime-service-composition]]"
  - spec: "w6t9"
    ref: "[[specs/canonical/shared/service-runtime-routing]]"
  - spec: "d7q2"
    ref: "[[specs/canonical/shared/broker-http-transport]]"
  - spec: "s2b6"
    ref: "[[specs/canonical/shared/distributed-service-broker]]"
  - spec: "dp7k"
    ref: "[[specs/canonical/shared/deployment-artifacts]]"
---

## Requirements

### BR-rc10 — Limit each runtime to its declared duties

Each process must receive only the identities, secret names, network paths and storage
permissions needed by its configured roles. Admin and Ops credentials must remain separate.
Schema administration must be temporary and distinct from application access. Workers,
schedulers and exporters must be scoped to their assigned services and data. A time-limited
exception must identify its owner and reason.

#### SC-rc10 — Compare runtime permissions with the manifest

A reviewer samples Gateway, IAM, a workflow worker, an exporter and a migration job. The
configured consumers match real grants and mounts. The reader lacks archive administration,
Gateway lacks domain signing secrets and an expired deployment role can no longer change
schemas.
