---
id: "sr14"
type: shared
title: S14 - Data classification and retention
owners:
  - data-owner
  - platform-operations
tags:
  - soc2-ready
  - operations
  - p1
  - cc6-5
  - cc6-7
includes:
  - spec: "hu8r"
    ref: "[[specs/canonical/services/audit/contract-security-history]]"
  - spec: "drcx"
    ref: "[[specs/canonical/services/iam/contract-deletion-recovery]]"
  - spec: "tlcx"
    ref: "[[specs/canonical/services/iam/contract-tenant-lifecycle]]"
  - spec: "wo59"
    ref: "[[specs/canonical/services/media/workflow-file-delete]]"
  - spec: "3uvn"
    ref: "[[specs/canonical/services/media/workflow-file-delete-cleanup]]"
  - spec: "3z04"
    ref: "[[specs/canonical/services/media/workflow-file-hard-delete]]"
  - spec: "5320"
    ref: "[[specs/canonical/services/media/workflow-file-garbage-collector]]"
  - spec: "q8fd"
    ref: "[[specs/canonical/shared/media-file-reference-cleanup]]"
  - spec: "hgc1"
    ref: "[[specs/canonical/shared/workflow-history]]"
---

## Requirements

### BR-rc14 — Enforce the disposition of every copy

Each data class must have an accountable owner, processing purpose, allowed readers, storage
locations, retention trigger, approved term and deletion or preservation procedure. These rules
must cover primary data, logs, workflow inputs, replicas, object versions, exports, archives
and backups. Evidence holds and exceptions must be explicit and separately reviewed.

#### SC-s214 — Follow an expired record after recovery

A reviewer traces a deleted record to its derivatives. The owner shows actual archive or
deletion receipts, the authority for retained evidence and any hold expiry. A restore reapplies
subsequent deletions and revocations before reopened access. A timestamp alone cannot
demonstrate deletion.
