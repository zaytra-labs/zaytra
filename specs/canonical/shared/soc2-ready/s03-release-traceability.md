---
id: "sr03"
type: shared
title: S03 - Release approval and provenance
owners:
  - release-engineering
  - service-owner
tags:
  - soc2-ready
  - delivery
  - p0
  - cc5
  - cc8-1
includes:
  - spec: "dp7k"
    ref: "[[specs/canonical/shared/deployment-artifacts]]"
  - spec: "pj7s"
    ref: "[[specs/canonical/shared/project-structure]]"
  - spec: "f7n2"
    ref: "[[specs/canonical/shared/runtime-process-lifecycle]]"
---

## Requirements

### BR-s203 — Trace the approved change to the running artifact

Protected branches and release tags must require independent approval from the relevant owners.
Material code changes must invalidate stale approval. Promotion must identify the requirement,
internal and public changes, approved differences, immutable artifact, configuration revision,
secret names and database version. Emergency publication must be attributable, time bounded and
independently reviewed.

#### SC-rc03 — Reconstruct a deployed digest

A reviewer starts with the production image digest and retrieves the reviewed commit,
publication identity, approved migration and rollback decision. A schema change without a
reverse path has a tested recovery or stop procedure and an accountable owner. The deployed
manifest agrees with the approved candidate.
