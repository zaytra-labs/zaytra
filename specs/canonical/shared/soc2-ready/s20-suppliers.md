---
id: "sr20"
type: shared
title: S20 - Risk assessment and external providers
owners:
  - risk-owner
  - procurement
tags:
  - soc2-ready
  - governance
  - p1
  - cc3
  - cc9-1
  - cc9-2
includes:
  - spec: "zx00"
    ref: "[[specs/canonical/shared/platform-integration]]"
  - spec: "cpc7"
    ref: "[[specs/canonical/services/apps/capability-contracts]]"
  - spec: "nd7r"
    ref: "[[specs/canonical/services/notifications/contract-definition-registry]]"
  - spec: "ia8n"
    ref: "[[specs/canonical/services/iam/contract-application-auth-notifications]]"
  - spec: "dp7k"
    ref: "[[specs/canonical/shared/deployment-artifacts]]"
---

## Requirements

### BR-rc20 — Reconcile suppliers with active data flows

The risk register must identify scenarios, impact, treatment, remaining exposure, decision
owner and reassessment triggers. Each critical external provider must have a purpose, data
categories, responsible parties, evidence of oversight, incident duties, continuity decisions
and an exit plan. A local library must be distinguished from an external data processor.

#### SC-rc20 — Retire a critical dependency

The owner traces the provider to live credentials and data flows, identifies the approved
fallback or safe stop, revokes access and obtains disposition evidence. A reviewer can identify
the last assessment, outstanding exposure and next decision date.
