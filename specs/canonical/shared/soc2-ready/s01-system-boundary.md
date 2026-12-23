---
id: "sr01"
type: shared
title: S01 - System boundary and service commitments
owners:
  - service-owner
  - security
tags:
  - soc2-ready
  - governance
  - p0
  - cc1
  - cc2
  - cc3
includes:
  - spec: "pj7s"
    ref: "[[specs/canonical/shared/project-structure]]"
  - spec: "k3m8"
    ref: "[[specs/canonical/shared/runtime-service-composition]]"
  - spec: "dp7k"
    ref: "[[specs/canonical/shared/deployment-artifacts]]"
---

## Requirements

### BR-s201 — Scope each commitment to the actual service

The service owner must map each public or contractual commitment to its customer, version,
system boundary, applicable criteria, accountable owner, safeguards and evidence source. The
description must identify infrastructure, software, people, procedures and data across Admin,
Ops, ingress, auth, broker, workflows, data stores, delivery and evidence systems. It must
distinguish the managed service from customer installations and name the customer and
subservice responsibilities.

#### SC-rc01 — Review a changed deployment boundary

A customer starts operating its own notification provider. The dated description identifies who
configures delivery, who retains the delivery evidence and which commitments still apply. The
owner records any unresolved provider decision. Security is in scope. Additional categories
require an explicit rationale based on actual commitments.
