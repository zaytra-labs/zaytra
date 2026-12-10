---
id: "bt0s"
type: service
title: Bootstrap service specification
status: draft
service: bootstrap
owners:
  - bootstrap
implementation:
  - services/bootstrap/src/main.ts
  - services/bootstrap/src/bootstrap.module.ts
  - services/bootstrap/src/service-registry.ts
includes:
  - spec: "w6t9"
    ref: "[[specs/canonical/shared/service-runtime-routing]]"
  - spec: "k3m8"
    ref: "[[specs/canonical/shared/runtime-service-composition]]"
  - spec: "v9r0"
    ref: "[[specs/canonical/shared/runtime-execution-roles]]"
  - spec: "f7n2"
    ref: "[[specs/canonical/shared/runtime-process-lifecycle]]"
  - spec: "h8z0"
    ref: "[[specs/canonical/shared/runtime-horizontal-scaling]]"
tags:
  - bootstrap
  - runtime
---
