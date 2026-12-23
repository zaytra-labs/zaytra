---
id: "pa6x"
type: contract
title: Platform audit actions
service: audit
owners:
  - audit
parent: "[[specs/canonical/services/audit/index]]"
api:
  - audit.recordPlatformAction
  - audit.recordIamSecurity
  - audit.iamSecurityReady
related:
  - "[[specs/canonical/services/audit/contract-security-history]]"
  - "[[specs/canonical/services/workflow-control/contract-operator-inspection]]"
implementation:
  - services/audit/src/handlers/PlatformActions.ts
  - services/audit/src/kernel/Kernel.ts
  - services/audit/src/infrastructure/db/database.ts
  - services/audit/src/domain/PlatformAction.ts
  - services/audit/src/domain/IamSecurity.ts
  - services/audit/src/repositories/IamSecurity.ts
  - services/audit/src/repositories/IamReconciliation.ts
  - services/audit/migrations/domains/0000_foundation/0001_foundation__iam_security.sql
  - services/operations/src/api/endpoint.ts
  - services/iam/src/api/graphql-ops/server.ts
  - services/audit/src/audit.module.ts
  - services/audit/src/audit.nest-service.ts
  - services/audit/migrations/domains/0000_foundation/0000_foundation__schema.sql
---

## Requirements

### BR-pa61 — Privileged disclosures and denials have a dedicated receipt

Only services granted a specific disclosure or denial action must be able to record it. Audit must
derive the caller and instance from trusted configuration and transport. A stable action ID must
identify a single immutable actor, role snapshot, action, target, reason and result. Audit must
reject mutation payloads and event envelopes. Actions must remain separate from tenant history, with
a default retention of 400 days. A target link must never grant tenant access.

IAM must record the approval of an operator invitation with the approver, the invited user, the
role, the access period and the purpose before the invitation exists. An invitation that the rules
of operator access forbid must be recorded only as denied.

#### SC-pa61 — Lost acknowledgement

IAM retries the same disclosure after a lost acknowledgement. Audit acknowledges one stored row
without a tenant copy or event. Changing the reason or result under the same ID fails.

#### SC-pa62 — Rejected writer

Another service invokes the command claiming to be IAM. An event handler also submits an envelope.
Neither request creates an entry.

#### SC-s7pr — Authentication and disclosure have different decisions

An authenticated operator obtains a context and is denied a directory read. The admission record and
the privileged denial are distinguishable. Authentication evidence cannot replace the disclosure
receipt.

### BR-s7jr — The platform journal holds private security history

Audit must accept authentication and administrative records only from IAM in the same instance. It
must reject unknown fields, raw identifiers for subjects and credentials, scope changes and
conflicting reuse of an event ID. A retry of the same event must return its original receipt. Audit
must retain these records in the existing private platform journal under its retention policy.
Application scope must not grant access through tenant history.

#### SC-s7wr — Untrusted or malformed receipt

An event handler claims to be IAM. A direct IAM call supplies a token in the change details. Both
are rejected. A valid administrative receipt contains changed field names and counts only.

#### SC-s7jr — A result is lost

A replica resends the same start. The private journal has one attempt with unknown outcome. A result
from another realm is rejected. One matching result closes the attempt. A second result with a new
identifier fails. Before completion the attempt retains its safe method and channel. An early
boundary rejection is immediately visible as a failure without a realm.

### BR-s7rc — Mutation outcomes require independent confirmation

Only Audit must append a resolution to pending evidence using a transaction status from IAM. An
expired or unavailable status must never imply success. A pending effect or a confirmed commit must
not complete the authentication attempt. Reconciliation must never replay a command. One scheduler
per installation must process a bounded page at a time. Transactions still in progress must be
revisited without blocking later pages. The immutable journal must suffice to recover progress after
a restart.

#### SC-s7rc — Independent outcomes

IAM commits a session creation and rolls back an administrative change. Audit records both outcomes
independently of the HTTP result. Concurrent reconciliation leaves one resolution per effect. A
missing request result stays unknown. An entire page of in-progress changes does not prevent the
scheduler from recording a later commit or an expired transaction status.

### BR-pa62 — Disclosures await confirmation

Only Workflow Control may record an allowed workflow payload disclosure. The receipt must bind the
operator, role epoch, reason and opaque retained run reference before any payload read.

A caller must withhold privileged data until Audit confirms the receipt. A failure to record a
denial must leave access denied and surface a delivery failure.

#### SC-pa63 — Audit is unavailable

A directory export returns no records and a workflow payload remains hidden while Audit cannot
confirm the corresponding receipt. A denied request remains denied during the same outage. A failed
denial receipt results in a service-unavailable response. The caller can distinguish this outcome
from a successfully recorded denial.

#### SC-pa6d — Denied Operations capability

An authenticated operator lacks profile write access. Operations returns a denial after the matching
receipt. If Audit cannot confirm it, the response indicates unavailability. Neither response
includes resolver details. Operations cannot submit a directory disclosure.

### BR-pa64 — Applied groups have independent platform history

Every applied instance group must have one private record including actor, source, role snapshot,
target, application time, sequence and positions. Storage must retain it for 400 days by default.
Only explicitly visible linked groups may have a tenant copy. The copy must hide operator identity,
grant, internal references and change values. Both writes must commit together.

#### SC-pa6o — Ownership request history

An operator invites an owner and proposes a transfer. Each applied command produces one private fact
with the actor and original role. A tenant proposal records its tenant initiator. These records
contain no contact details and do not imply that ownership has changed.

#### SC-pa64 — Acknowledgement loss after a linked change

Replaying the private group after storage committed leaves one platform record and one redacted
tenant entry. An unrelated tenant cannot retrieve either record. A link alone creates no entry.
After retention removes the private record, the remaining summary still identifies an identical
redelivery. A replay neither recreates private history nor duplicates the summary. A different
original fact with the same event ID is rejected.

### BR-h8pr — Retire only confirmed expired private history

The private journal must preserve records until their minimum retention has elapsed and archive
coverage has been confirmed. An owner of runtime delivery must have no retention authority.
Retirement must not remove tenant summaries or newly arrived facts.

#### SC-h8pr — A protected copy cannot be read

An expired private record remains in the journal when its protected version is unavailable. An
independent reader can recover the original receipt after storage is restored.
