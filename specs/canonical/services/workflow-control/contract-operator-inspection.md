---
id: "wicx"
type: contract
title: Read-only workflow inspection
service: workflow-control
parent: "[[specs/canonical/services/workflow-control/index]]"
owners:
  - workflow-control
api:
  - Query.topology
  - Query.executors
  - Query.dependencyHealth
  - Query.runs
  - Query.auditedPayload
  - workflow-control.topology
  - workflow-control.executors
  - workflow-control.dependencyHealth
  - workflow-control.runs
  - workflow-control.auditedPayload
implementation:
  - services/workflow-control/src/workflow-control.module.ts
  - services/media/src/actions/index.ts
  - services/media/src/infrastructure/S3Client.ts
  - scripts/ops-graphql-contract.mjs
  - services/workflow-control/src/api/InspectionActions.ts
  - services/workflow-control/src/control/health.ts
  - services/workflow-control/src/control/inspection.ts
  - services/workflow-control/src/repositories/InspectionRepository.ts
  - services/workflow-control/src/repositories/redaction.ts
  - services/operations/src/api/graphql-ops/inspection.ts
  - services/audit/src/domain/PlatformAction.ts
---

## Requirements

### BR-wi11 — Empty intervention allowlist

The Ops schema and broker must expose only observation of retained work. No operator, including an
Owner, may resume or cancel a workflow. Inspection must not initiate recovery or change execution state.

#### SC-wi11 — An Owner opens workflow inspection

An Owner sees health and retained runs. The schema and broker offer no operator `resume` or `cancel`
action. Automatic recovery after an executor stops remains independent.

### BR-wi12 — Retained history

A live operator authorized for health reads may list retained runs for this instance across
services. Results must page deterministically, hide payloads and omit raw workflow keys. Missing or
expired history must return no record and must never start work.

Inspection must render retained integer millisecond clocks as UTC strings with six fractional
digits. The original signed millisecond value and tie-breaker must determine the cursor and the
identity used to inspect an individual run.

#### SC-tm18 — A cursor crosses the Unix epoch

A retained run started one millisecond before the epoch and was updated at the epoch. The list shows
`1969-12-31T23:59:59.999000Z` and `1970-01-01T00:00:00.000000Z`. Opening the returned ID finds that
run and paging after it returns only older positions.

#### SC-wi12 — Expiry during inspection

A run expires between listing and opening it. No payload, synthetic history or replacement workflow
appears. A run in another instance stays invisible.

### BR-wi13 — Durable disclosure audit

A payload read must require a live disclosure capability, a nonempty reason, the exact retained run
and a durable Audit acknowledgement binding actor, role epoch, reason, target and action. Retries of
the same audit attempt must use the same identity. Failure to acknowledge or a subsequent loss of
authorization must prevent disclosure.

The operator must have signed in to Ops within the last ten minutes. Otherwise Operations must
refuse the read with `REAUTHENTICATION_REQUIRED` before it requests the audit record or the payload.

#### SC-wi13 — Audit is unavailable

A permitted operator supplies a reason. An unavailable Audit service prevents disclosure. When a
matching acknowledgement succeeds the service checks authorization again before reading data.

### BR-wi14 — Redaction by projection

A disclosed payload must contain only bounded, explicitly permitted technical values and counts. Raw
arguments, authorization context, unrecognized fields, customer strings, secrets and failure details
must remain hidden even when decoding fails.

#### SC-wi14 — Nested or malformed arguments

A retained argument contains credentials and nested business data. Only recognized states, flags,
positions and counts appear. Billing customer identifiers and payment links remain hidden. Malformed
or oversized data yields no raw text.

### BR-wi15 — Independent health observations

Authorized operators must be able to observe runtime topology, executor heartbeats and separate
PostgreSQL and S3 health results without receiving connection details. A failed dependency must not
suppress the other observations. An executor must be listed with the runtime that hosts its
application, whatever its executor ID is.

#### SC-wi15 — A dependency fails

A storage probe fails while the database responds. The operator sees separate observations and no
underlying provider error or credential.
