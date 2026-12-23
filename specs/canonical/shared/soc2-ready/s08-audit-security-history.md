---
id: "sr08"
type: shared
title: S08 - Audit security history
owners:
  - audit
  - events
  - iam
  - operations
tags:
  - soc2-ready
  - product
  - p0
  - cc4
  - cc7
includes:
  - spec: "drcx"
    ref: "[[specs/canonical/services/iam/contract-deletion-recovery]]"
  - spec: "rbac"
    ref: "[[specs/canonical/services/iam/contract-rbac]]"
  - spec: "3xp8"
    ref: "[[specs/canonical/services/iam/workflow-organization-delete]]"
  - spec: "2rod"
    ref: "[[specs/canonical/services/iam/workflow-project-delete]]"
  - spec: "dlvx"
    ref: "[[specs/canonical/services/operations/contract-policy-delivery]]"
  - spec: "2z6h"
    ref: "[[specs/canonical/services/iam/workflow-project-create]]"
  - spec: "ycgv"
    ref: "[[specs/canonical/services/iam/workflow-project-update]]"
  - spec: "hu8r"
    ref: "[[specs/canonical/services/audit/contract-security-history]]"
  - spec: "pa6x"
    ref: "[[specs/canonical/services/audit/contract-platform-audit]]"
  - spec: "k9p4"
    ref: "[[specs/canonical/services/audit/ingestion]]"
  - spec: "bg26"
    ref: "[[specs/canonical/services/audit/query-audit-entries]]"
  - spec: "ghqd"
    ref: "[[specs/canonical/services/audit/contract-audit-read-context]]"
  - spec: "fz53"
    ref: "[[specs/canonical/services/events/workflow-emit]]"
  - spec: "25r9"
    ref: "[[specs/canonical/services/events/workflow-dispatch]]"
  - spec: "p7e2"
    ref: "[[specs/canonical/services/events/contract-public-events]]"
  - spec: "cmr1"
    ref: "[[specs/canonical/shared/command-application-recovery]]"
  - spec: "m7q4"
    ref: "[[specs/canonical/shared/mutation-atomicity]]"
---

## Requirements

### BR-rc08 — Reconcile production evidence independently

The owner of a durable mutation must bind the result to the original action and application
time. Delivery must preserve event identity. Direct HTTP evidence must use the existing private
journal. An independent job must compare available action inventories, publication receipts,
accepted records and confirmed immutable archive versions for a closed UTC interval. Archive
administration must be separate from writing and review. Retention changes must be recorded
outside the managed archive.

#### SC-rc08 — Select three records from independent populations

A reviewer chooses a role change, refusal and revocation. Each sample has an original fact,
trustworthy receipt and exception timeline. A missing publication is detected using the owner's
applied command even when both downstream stores are empty. The job reports an unavailable
source separately from an empty population. Only the missing delivery is retried.
