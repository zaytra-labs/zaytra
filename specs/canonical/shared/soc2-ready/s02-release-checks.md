---
id: "sr02"
type: shared
title: S02 - Required release checks
owners:
  - release-engineering
  - security
tags:
  - soc2-ready
  - delivery
  - p0
  - cc8-1
includes:
  - spec: "tc1f"
    ref: "[[specs/canonical/shared/test-coverage-framework]]"
  - spec: "sx1s"
    ref: "[[specs/canonical/shared/executable-specifications]]"
  - spec: "dp7k"
    ref: "[[specs/canonical/shared/deployment-artifacts]]"
---

## Requirements

### BR-s202 — Bind required results to the release candidate

The release owner must identify applicable jobs, pinned tool and dependency inputs, runner
availability and the response to exhausted capacity. Release eligibility must distinguish a
passing run from a skip, cancellation, unavailable runner and justified exclusion. Only an
authorized publisher may publish a candidate with the required results or a recorded
independent exception. An ordinary build must have no publication authority.

#### SC-rc02 — Runner capacity is exhausted

The candidate has no result for a required IAM and Audit integration job. The owner receives an
alert and the candidate remains ineligible. A later reviewer traces each required contract,
login, revocation, delivery, isolation and recovery result or approved exception to the same
commit, artifact and run identifier.
