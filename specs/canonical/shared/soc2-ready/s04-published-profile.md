---
id: "sr04"
type: shared
title: S04 - Published security profile
owners:
  - iam
  - release-engineering
tags:
  - soc2-ready
  - product
  - p0
  - cc6-1
  - cc6-2
  - cc6-3
  - cc8
includes:
  - spec: "dp7k"
    ref: "[[specs/canonical/shared/deployment-artifacts]]"
  - spec: "c9rd"
    ref: "[[specs/canonical/services/iam/contract-platform-credentials]]"
  - spec: "op6x"
    ref: "[[specs/canonical/services/iam/contract-operator-access]]"
  - spec: "71zr"
    ref: "[[specs/canonical/services/iam/contract-auth-realms]]"
---

## Requirements

### BR-s204 — Publish one reproducible policy

The protected profile must identify compatible CLI, runtime, Admin, schema and official
authentication package versions. Registration order, provider and email domain must never grant
operator privileges. Privileged local accounts must have verified email and working system mail
where verification or recovery depends on it. Documentation and scaffolding must name the same
bootstrap path, supported topology, clean installation requirements and customer duties.

#### SC-rc04 — Install the published package

The customer follows the published instructions on a fresh instance. An ordinary registrant
stays unprivileged. The authorized bootstrap, repeated request and revocation follow the
documented path. Missing mandatory delivery configuration prevents activation and reports only
the missing requirement.
