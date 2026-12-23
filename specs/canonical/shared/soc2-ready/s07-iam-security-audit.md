---
id: "sr07"
type: shared
title: S07 - IAM security event evidence
owners:
  - iam
  - audit
tags:
  - soc2-ready
  - product
  - p0
  - cc6
  - cc7
includes:
  - spec: "s7ia"
    ref: "[[specs/canonical/services/iam/contract-security-audit]]"
  - spec: "pa6x"
    ref: "[[specs/canonical/services/audit/contract-platform-audit]]"
  - spec: "op6x"
    ref: "[[specs/canonical/services/iam/contract-operator-access]]"
  - spec: "ia8n"
    ref: "[[specs/canonical/services/iam/contract-application-auth-notifications]]"
  - spec: "p7ot"
    ref: "[[specs/canonical/services/iam/contract-application-phone-otp-auth]]"
  - spec: "8q3d"
    ref: "[[specs/canonical/services/iam/workflow-auth-delivery]]"
---

## Requirements

### BR-rc07 — Keep one durable fact for each security outcome

IAM must obtain primary authentication evidence through Better Auth and the IAM audit port. The
existing private Audit journal must preserve starts, refusals, provider results, effects and
separate confirmations. It must cover factor changes, recovery, sessions, grants, revocation,
client and realm changes and privileged decisions. No credential, recovery material, raw error
or provider payload may enter history. A critical elevation must fail closed when its required
evidence cannot be recorded.

#### SC-rc07 — Distinguish a refusal from an interrupted operation

A reviewer can distinguish a rejected credential, throttling, provider failure, unconfirmed
change and confirmed revocation. A committed effect cannot imply a successful login.
Unavailable evidence prevents a new privilege. An independently authorized emergency
containment action records its actual scope and time without claiming an unconfirmed IAM
result.
