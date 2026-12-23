---
id: "sr09"
type: shared
title: S09 - IAM key availability and rotation
owners:
  - iam
  - platform-operations
tags:
  - soc2-ready
  - product
  - p0
  - cc6-1
  - cc8
includes:
  - spec: "71zr"
    ref: "[[specs/canonical/services/iam/contract-auth-realms]]"
  - spec: "a5rx"
    ref: "[[specs/canonical/services/iam/contract-admin-oauth]]"
  - spec: "dp7k"
    ref: "[[specs/canonical/shared/deployment-artifacts]]"
  - spec: "f7n2"
    ref: "[[specs/canonical/shared/runtime-process-lifecycle]]"
---

## Requirements

### BR-rc09 — Require the configured keys before serving

The build and deployment descriptions must name required key sources and authorized consumers
without exposing key material. IAM must require the active version and every version still
needed for live or recoverable data. Each realm, signing, context and browser key family must
have an owner, documented switch and retirement criteria. Operator acknowledgement alone must
never establish readiness.

#### SC-rc09 — Restore during a staged key change

One consumer lacks a required key. Its readiness fails with a safe diagnostic. Operators
install the key, switch writers, account for outstanding data and rehearse a restore. The old
version can be withdrawn only after the remaining consumers and recovery dependencies are
accounted for.
