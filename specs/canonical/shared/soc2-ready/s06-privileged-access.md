---
id: "sr06"
type: shared
title: S06 - Operator bootstrap and temporary privileges
owners:
  - iam
  - operations
  - security
tags:
  - soc2-ready
  - product
  - p0
  - cc6-2
  - cc6-3
includes:
  - spec: "op6x"
    ref: "[[specs/canonical/services/iam/contract-operator-access]]"
  - spec: "o9cn"
    ref: "[[specs/canonical/services/iam/contract-ops-console]]"
  - spec: "ownx"
    ref: "[[specs/canonical/services/iam/contract-ownership]]"
  - spec: "rbac"
    ref: "[[specs/canonical/services/iam/contract-rbac]]"
  - spec: "lv40"
    ref: "[[specs/canonical/services/iam/contract-live-authorization]]"
  - spec: "wicx"
    ref: "[[specs/canonical/services/workflow-control/contract-operator-inspection]]"
---

## Requirements

### BR-rc06 — Bound every privileged decision

Bootstrap must be single use, attributable to an independently authenticated installer and
idempotent. Access must identify its requester, authorized approver, recipient, actual
operator, purpose, scope, permitted actions and expiry. A privileged client must preserve the
identity of the operator. IAM must own membership and scope and use Casbin for role decisions.
Emergency elevation must expire, alert an independent owner and require review.

#### SC-rc06 — A grant is revoked before a retry

The reviewer links the assignment to its approved request and independent identity record. The
original command is retried after revocation. No access is restored. The evidence identifies
when the privilege actually stopped and distinguishes platform visibility from tenant support
permissions.
