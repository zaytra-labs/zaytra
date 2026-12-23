---
id: "sr17"
type: shared
title: S17 - Infrastructure and managed devices
owners:
  - platform-operations
  - security
tags:
  - soc2-ready
  - operations
  - p1
  - cc6-4
  - cc6-6
  - cc6-7
  - cc6-8
includes:
  - spec: "d7q2"
    ref: "[[specs/canonical/shared/broker-http-transport]]"
  - spec: "v9r0"
    ref: "[[specs/canonical/shared/runtime-execution-roles]]"
  - spec: "w6t9"
    ref: "[[specs/canonical/shared/service-runtime-routing]]"
  - spec: "dp7k"
    ref: "[[specs/canonical/shared/deployment-artifacts]]"
  - spec: "o9cn"
    ref: "[[specs/canonical/services/iam/contract-ops-console]]"
---

## Requirements

### BR-rc17 — Protect production paths and endpoints

Production must be separated from development and tests. The inventory must identify trusted
ingress, network boundaries, internal callers, data locations, encryption, privileged
management paths, server and device owners, update status, lock and loss response. Client
address headers must be trusted only from the approved ingress. Physical controls must identify
responsibilities of operators and providers.

#### SC-s217 — An unmanaged device or route is discovered

The service owner compares the approved network and device inventory with real access records.
A device, unknown role or location outside the baseline is restricted or covered by a
documented, dated exception. The owner records the decision and follow-up evidence.
