---
id: "sr21"
type: shared
title: S21 - Ownership, evidence and readiness decisions
owners:
  - management
  - security
tags:
  - soc2-ready
  - governance
  - p1
  - cc1
  - cc4
  - cc5
includes:
  - spec: "sx1s"
    ref: "[[specs/canonical/shared/executable-specifications]]"
  - spec: "tc1f"
    ref: "[[specs/canonical/shared/test-coverage-framework]]"
  - spec: "hu8r"
    ref: "[[specs/canonical/services/audit/contract-security-history]]"
---

## Requirements

### BR-rc21 — Base the decision on observed execution

Each applicable control must have a risk, scope, owner, executor, independent reviewer,
frequency, evidence source and exception procedure. A sample must link the complete source
population, selection method, filters, UTC range, generation time and protected evidence. A
decision must identify the boundary, version, criteria, date or period, approvers, unresolved
risk and remediation. A declared requirement must never count as a passing result.

#### SC-rc21 — Decide readiness at three distinct levels

A reviewer can distinguish a published framework profile from a service operating on a date and
from repeated operation over an agreed period. They independently select changes, grants,
incidents and provider records. Management records decisions on material deviations. An
unexplained material gap blocks positive readiness. An exercise or projection cannot replace a
missing observation period or an independent auditor's report.
