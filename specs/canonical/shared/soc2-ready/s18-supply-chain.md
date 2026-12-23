---
id: "sr18"
type: shared
title: S18 - Software supply chain and risk treatment
owners:
  - release-engineering
  - security
tags:
  - soc2-ready
  - delivery
  - p1
  - cc7-1
  - cc8
includes:
  - spec: "dp7k"
    ref: "[[specs/canonical/shared/deployment-artifacts]]"
  - spec: "pj7s"
    ref: "[[specs/canonical/shared/project-structure]]"
  - spec: "71zr"
    ref: "[[specs/canonical/services/iam/contract-auth-realms]]"
  - spec: "apd4"
    ref: "[[specs/canonical/services/apps/app-discovery]]"
---

## Requirements

### BR-rc18 — Track the components that reach each release

The release owner must reconcile lockfiles, published packages, images, official authentication
plugins and build inputs with the deployed inventory. Each advisory or privately submitted
report must be assigned, assessed against actual use, given a due date and resolved by an
approved change or a bounded exception with compensating controls.

#### SC-s218 — Follow a component advisory

A reviewer identifies affected releases and installations, verifies coverage of the component
inventory and follows the owner's decision through publication and deployment. An accepted
exception has a justification, review date and accountable approver.
