---
id: "sr19"
type: shared
title: S19 - Incident response and communication
owners:
  - incident-response
  - service-owner
tags:
  - soc2-ready
  - operations
  - p1
  - cc2
  - cc7-3
  - cc7-4
  - cc7-5
includes:
  - spec: "s7ia"
    ref: "[[specs/canonical/services/iam/contract-security-audit]]"
  - spec: "lv40"
    ref: "[[specs/canonical/services/iam/contract-live-authorization]]"
  - spec: "hu8r"
    ref: "[[specs/canonical/services/audit/contract-security-history]]"
  - spec: "wicx"
    ref: "[[specs/canonical/services/workflow-control/contract-operator-inspection]]"
---

## Requirements

### BR-rc19 — Coordinate containment, evidence and communications

Each suspected incident must identify its source, detection time, severity, affected systems,
responsible lead, responders and communications owner. They must preserve minimal evidence with
controlled access, record containment and notification decisions, verify recovery and track
remediation. Exercises must be distinguishable from production events.

#### SC-s219 — An account requires emergency containment

The incident lead selects an approved revocation path, verifies its effective time and records
remaining uncertainty. A communications owner records the affected audience, applicable
obligations and decision. The timeline links to restricted evidence, corrective action, owner
and closure review.
