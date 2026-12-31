---
id: "hu8r"
type: contract
title: Audit security history export and reconciliation
status: verified
service: audit
owners:
  - audit
  - events
  - platform-operations
parent: "[[specs/canonical/services/audit/index]]"
related:
  - "[[specs/canonical/services/iam/contract-security-audit]]"
  - "[[specs/canonical/services/audit/contract-platform-audit]]"
  - "[[specs/canonical/services/events/workflow-emit]]"
  - "[[specs/canonical/shared/soc2-ready/s08-audit-security-history]]"
implementation:
  - deploy/security-history/archive.yml
  - deploy/security-history/daily.sh
  - deploy/security-history/grants.sql
  - deploy/security-history/zaytra-security-history.service
  - deploy/security-history/zaytra-security-history.timer
  - deploy/observability/security-history-alerts.yml
  - services/iam/src/services/lifecycle/purge.ts
  - services/iam/src/workflows/project-create/ProjectCreateWorkflow.ts
  - services/iam/src/workflows/project-update/ProjectUpdateWorkflow.ts
  - services/audit/migrations/domains/0000_foundation/0002_foundation__security_history.sql
  - services/iam/migrations/domains/0700_identity/0704_identity__applied_commands.sql
  - services/operations/migrations/domains/0000_foundation/0004_foundation__applied_commands.sql
  - services/events/migrations/domains/0100_events/0103_events__publication_inventory.sql
  - services/audit/package.json
  - services/audit/src/history/cli.ts
  - services/audit/src/history/history.ts
  - services/audit/src/history/model.ts
  - services/audit/src/history/reader.ts
  - services/audit/src/history/reconcile.ts
  - services/audit/src/history/s3.ts
  - packages/event-contracts/src/audit-receipt.ts
  - services/audit/src/audit.nest-service.ts
  - services/audit/src/repositories/AuditEntryRepository.ts
  - services/audit/src/repositories/IamSecurity.ts
  - services/events/src/repositories/Repository.ts
tags:
  - audit
  - soc2-ready
---

## Requirements

### BR-h8gp — Distinguish missing evidence at each boundary

Reconciliation must compare complete identity sets and content for a single instance and a closed
half-open UTC interval. Each independent owner inventory must be compared to source evidence. Each
publication must be matched to an accepted record and each accepted record to an independently
confirmed archive version. Direct authentication and disclosure records must start in the private
journal. Reports must distinguish source loss, delivery loss, archive loss, duplicates, conflicting
content, late arrivals, unknown outcomes and unavailable inputs.

Events must report the age of the oldest unfinished event of any type next to the age of the oldest
unfinished Audit fact, so a delay is visible before reconciliation.

History exports, reconciliation bounds and receipt deadlines must use UTC timestamps with six
fractional digits. An action one microsecond before the end of an interval must be included in the
current interval. An action at the end must belong to the next interval.

#### SC-h8gp — A role change has no publication

A reviewer selects an applied role change from the owner's history. The source publication is
missing, even though Audit and the archive both contain zero matching records. A second change has a
publication but no acceptance. A third has acceptance but no archive confirmation. The report
identifies the three distinct gaps. Losing the source connection is an availability failure.

#### SC-h8id — Reused IDs and unexpected records

A second version repeats a record, a record for another installation is offered and a payload
changes under the original ID. The reviewer sees the duplicate and conflict. Cross-installation
material is rejected and an extra ID cannot compensate for a missing one.

### BR-h8rt — Preserve history during redelivery

The independent job must retain the original action and capture instants, stable identity, source,
version, scoped references and safe outcome. It must preserve each exception report and verified
receipt. It must never publish credentials, arbitrary text, raw transaction identifiers, provider
payloads or business changes. No hidden security data may become visible through organization or
project history. Delivery retries must not repeat a command or edit a receipt.

#### SC-h8rt — A denial arrives late and the archive loses an acknowledgement

The job reports the outage, age of outstanding evidence and time to local expiry. An operator
repeats the closed interval. An object already written is confirmed without another copy. A late
record receives a supplemental receipt in its original interval. Both the failed and recovered
assessments remain available without altering the journal.

#### SC-h8pv — Sample a refusal and a revocation

A reviewer selects a refusal and an independently confirmed revocation. The source, attempt,
outcome, any resolution and archived version can be correlated without exposing a credential,
operator comment or raw user identifier. A tenant summary of an instance action is counted once. The
reviewer cannot mutate history or change retention.

### BR-h8lk — Protect retained evidence independently

The archive must retain immutable, checksum-confirmed versions for the approved period. Delivery,
independent review and retention administration must use separately authorized roles. A separate
control log must capture changes to protection and access. Local retirement must require both the
expiry of a private record and a fresh match against protected evidence and its reconciliation
report. Tenant history and unconfirmed evidence must survive private retirement.

#### SC-h8lk — Acknowledgement without protection

A write returns a version with insufficient protection or a mismatched checksum. The job reports a
critical failure, an independent review cannot confirm coverage and no affected record is eligible
for retirement. A missing scheduler heartbeat is visible even without a failure report.

#### SC-h8ex — A late write races retirement

A retention administrator selects a fully expired and confirmed interval. A new receipt commits
after the selection. Only exact expired private receipts already confirmed for that instance can be
retired. A concurrent arrival, a tenant summary and any record still within its term remain.

### BR-h8ap — Reconstruct the original action after scope removal

An owner retaining a command result must preserve the original publication scope, command,
application group, time, sequence and positions through changes to the target. An organization
access change must expose only an approved operation type, position and a scoped target reference.
An instance fact with an authorized tenant summary must retain the association and count as one
accepted event.

#### SC-h8ap — A purge follows a project role change

The reviewer traces the grant through the recorded operation and original publication. The
organization is then purged. The release step retains the parent identity and original scope for
every affected project. The job still matches each deletion to its own publication and detects a
changed sequence, missing group or out-of-order operation list.
