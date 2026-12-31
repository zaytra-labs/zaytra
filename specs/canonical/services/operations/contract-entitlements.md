---
id: "entx"
type: contract
title: Technical profiles and assignments
status: verified
service: operations
parent: "[[specs/canonical/services/operations/index]]"
owners:
  - operations
related:
  - "[[specs/canonical/services/audit/contract-security-history]]"
  - "[[specs/canonical/services/iam/contract-deletion-recovery]]"
  - "[[specs/canonical/services/operations/contract-policy-delivery]]"
  - "[[specs/canonical/services/iam/workflow-organization-create]]"
  - "[[specs/canonical/services/audit/contract-platform-audit]]"
api:
  - Query.organizationCapacity
  - ops:Mutation.applyEntitlements
  - ops:Mutation.publishProfile
  - ops:Mutation.saveProfile
  - ops:Query.entitlementProfiles
  - ops:Query.entitlementState
implementation:
  - services/operations/migrations/domains/0000_foundation/0004_foundation__applied_commands.sql
  - services/operations/src/actions.ts
  - services/operations/src/runtime-declaration.ts
  - services/operations/src/workflows/apply-entitlements/ApplyEntitlementsWorkflow.ts
  - services/operations/src/workflows/apply-entitlements/dto/index.ts
  - services/operations/src/kernel/assignmentPublication.ts
  - services/operations/src/kernel/AssignmentReceipts.ts
  - services/operations/src/kernel/TargetStatus.ts
  - services/operations/src/workflows/reconcile-global/ReconcileGlobalWorkflow.ts
  - services/operations/migrations/domains/0000_foundation/0002_foundation__assignment_receipts.sql
  - services/operations/src/api/graphql-ops/resolvers.ts
  - services/operations/src/api/graphql-ops/schema/limits.graphql
  - services/operations/src/operations.nest-service.ts
  - services/operations/src/api/endpoint.ts
  - services/operations/migrations/domains/0000_foundation/0000_foundation__operations.sql
  - admin/src/hooks/use-command-keys.ts
  - services/operations/src/kernel/Kernel.ts
---

## Requirements

### BR-ent1 — Immutable terms

Operations must freeze complete published profiles and validate immediate and scheduled assignments
and scoped overrides against the owning declarations. Only authorized callers can assign terms.
Operations must validate initial settings and the first free version against the same declarations
and ceilings as later writes. An ordinary assignment must target a live organization and may only
override a live project within that organization.

#### SC-ent1 — Raise project capacity

An operator assigns free with a higher project override. Publishing another free version leaves this
assignment unchanged.

#### SC-ent5 — Live assignment target

An ordinary assignment to a pending or deleted organization, or a closed or unrelated project,
fails. A matching IAM activation permits an immediate change before the scheduled delivery pass.
Historical scope checks remain available for cleanup. The same target checks apply to profile
assignments requested by the built-in Billing service.

#### SC-ent3 — First installation respects ceilings

An unlimited default with a finite ceiling prevents installation until an explicit valid starting
term is supplied. No partial setup survives.

### BR-ent4 — Catalog expansion

Only newly registered keys may receive their declared starting terms on catalog expansion.
Operations must preserve stored settings, unpublished edits and existing version references. A new
complete free version may supply defaults for future assignments. A missing required term without a
default must require explicit publication.

#### SC-ent4 — Register a gauge

An operator has edited the free draft. A new counter with a default appears. A new organization
receives the previous published terms plus the new default. The draft keeps its edits. An existing
organization needs an explicit assignment to obtain the new term. Restarting again changes no terms
or versions.

### BR-ent2 — Stable command

A hold or recovery period must not release an assignment or prevent reconciliation by an already
authorized integration. Permission to assign terms must not confer authority over holds.

Operations must commit resolved versions, desired snapshots and the outcome together and publish one
organization-scoped event per assignment.

An initial assignment must retain the publication in the same transaction until IAM confirms
activation. Cancellation must discard it. Activation in IAM must remain independent of publication
and later Operations availability.

Settings, draft changes and publications must each capture one private platform audit fact with the
original operator, role, target and application order. Retries must reuse that fact.

Operations must pause delivery during irreversible purge and wait for IAM to confirm `PURGED`. It
must finish outstanding assignment publications with their original event identities and actors
before removing the organization's snapshots and observations. It must retain the scoped assignment
key digest and input digest, replace the original receipt with `PURGED` and preserve immutable
profile versions. A repeat through the broker must return the terminal state without scheduling
work. Different input under the same scoped key must still conflict. Once Operations observes
irreversible deletion, a delayed authorization or activation must never resume delivery. A failed
publication must be retryable within the configured attempt budget while its failure remains in
workflow history.

An operator must have a recent Ops sign-in to change settings, drafts, publications or assignments.
The refusal must reach the console as `REAUTHENTICATION_REQUIRED`, separate from a missing
capability.

#### SC-ent9 — Purge after a lost assignment acknowledgement

An assignment has committed with a customer reference but its publication acknowledgement is
missing. Reconciliation observes final deletion in IAM and retries that event. Once it succeeds,
neither the reference nor the original command payload remains in Operations receipts. The caller
retries the same key after a restart and gets `PURGED`. Changing an override yields
`IDEMPOTENCY_CONFLICT`. A second organization continues using the same profile version.

#### SC-enta — A delayed assignment arrives during purge

IAM authorizes an assignment before purge. Operations observes purge before the write commits. The
old authorization and an earlier activation cannot reactivate delivery or replace the pending
assignment, even during an outage. A delayed cancellation cannot discard its event.

#### SC-entb — Publication fails during retirement

The scheduler first observes either an ongoing purge or a terminal deletion. It stops delivery
before publishing outstanding events. The initial event succeeds and the next publication fails. A
later pass retries only the outstanding event with its original actor and identity. Successful
acknowledgement permits compaction and terminal replay.

#### SC-ent7 — Private policy history

A draft save, publication and settings change produce three private records. Replaying a lost
acknowledgement after a role change retains the original role and creates no extra record.

#### SC-ent6 — Initial publication

A provision is cancelled before activation and produces no assignment event. A successful provision
becomes ready while Operations is unavailable. Reconciliation or an immediate subsequent change
publishes the initial assignment with its original identity, once, before the next assignment event.

#### SC-ent2 — Replay after cleanup

A retry returns the original version even after a new publication. A changed input under the same
caller and target key returns IDEMPOTENCY_CONFLICT.

### BR-s8ch — Scheduled assignments and expiring exceptions

Operations must pin the selected version when accepting a scheduled command, retain its effective
instant on replay, and reject overlapping pending terms on the same target and key unless
replacement is explicit. An exception must expire after it starts. Numeric ceilings must apply to
scheduled terms and exceptions. Gates must have no numeric ceiling.

#### SC-s8ch — Replacing a pending change

A second conflicting change fails without affecting the first. Explicit replacement commits one new
policy revision for each changed owner. A later publication cannot change the scheduled version. An
exception that survives a profile change falls back to the new default.
