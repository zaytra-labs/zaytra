---
id: "sr12"
type: shared
title: S12 - Organization and project isolation
owners:
  - iam
  - service-runtime
  - media
tags:
  - soc2-ready
  - product
  - p1
  - cc6
  - cc7
includes:
  - spec: "t9b6"
    ref: "[[specs/canonical/shared/tenant-isolation]]"
  - spec: "j4u8"
    ref: "[[specs/canonical/shared/broker-action-invocation]]"
  - spec: "p6r4"
    ref: "[[specs/canonical/shared/broker-workflow-invocation]]"
  - spec: "rbac"
    ref: "[[specs/canonical/services/iam/contract-rbac]]"
  - spec: "lv40"
    ref: "[[specs/canonical/services/iam/contract-live-authorization]]"
  - spec: "s4rd"
    ref: "[[specs/canonical/services/iam/contract-project-read-access]]"
  - spec: "376z"
    ref: "[[specs/canonical/services/iam/contract-organization-read-context]]"
  - spec: "d23o"
    ref: "[[specs/canonical/services/iam/contract-application-read-context]]"
  - spec: "q7va"
    ref: "[[specs/canonical/services/iam/contract-project-query-context]]"
  - spec: "n8cn"
    ref: "[[specs/canonical/services/iam/contract-user-read-context]]"
  - spec: "qge5"
    ref: "[[specs/canonical/services/media/contract-media-read-context]]"
  - spec: "m7rf"
    ref: "[[specs/canonical/services/media/contract-file-read-model]]"
  - spec: "ghqd"
    ref: "[[specs/canonical/services/audit/contract-audit-read-context]]"
  - spec: "m4lx"
    ref: "[[specs/canonical/services/apps/contract-app-read-context]]"
  - spec: "l90t"
    ref: "[[specs/canonical/services/notifications/contract-notification-read-context]]"
---

## Requirements

### BR-rc12 — Preserve scope from resolution through delayed effects

IAM must resolve identifiers to a trusted scope before a service reads data. Selection,
filters, counts, cursors, caches, data loaders and exports must preserve visibility. Media must
distinguish permission to inspect metadata, retrieve private bytes and issue a link. Deferred
commands, notifications and compensation must retain authorized identifiers and re-evaluate
authority before a new protected effect.

#### SC-s212 — Repeat a request after membership removal

A matrix covers matching and foreign tenants, roles, cache states, replicas and execution paths
on the same release. A removed member cannot retrieve a cached count, signed download or
deferred result. An already committed external action has a recorded boundary and an explicit
resolution.
