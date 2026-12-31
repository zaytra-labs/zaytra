---
id: "drcx"
type: contract
title: Recovery and irreversible tenant purge
status: verified
service: iam
parent: "[[specs/canonical/services/iam/index]]"
owners:
  - iam
api:
  - Mutation.requestDeletion
  - Mutation.restoreTenant
  - iam.recoverLifecycle
  - iam.purgeStep
  - iam.purgeTenant
related:
  - "[[specs/canonical/services/audit/contract-security-history]]"
  - "[[specs/canonical/services/iam/contract-security-audit]]"
implementation:
  - services/iam/migrations/domains/1100_lifecycle/1100_lifecycle__tenant.sql
  - services/iam/migrations/domains/1100_lifecycle/1101_lifecycle__receipts.sql
  - services/iam/src/services/lifecycle/contracts.ts
  - services/iam/src/repositories/organization/OrganizationUpdateResultRepository.ts
  - services/iam/src/repositories/project/ProjectRepository.ts
  - services/iam/src/workflows/organization-update/OrganizationUpdateWorkflow.ts
  - services/iam/src/workflows/organization-update/scripts/OrganizationUpdateScenario.ts
  - services/iam/src/iam.nest-service.ts
  - services/iam/src/worker-providers.ts
  - services/iam/src/api/graphql-ops/lifecycle.ts
  - services/iam/src/services/lifecycle/application.ts
  - services/iam/src/services/lifecycle/purge.ts
  - services/iam/src/repositories/lifecycle/receipts.ts
  - services/iam/src/repositories/lifecycle/states.ts
  - services/iam/src/services/lifecycle/transitions.ts
  - services/iam/src/resolvers/admin/deletion.ts
  - services/iam/src/services/lifecycle/commands.ts
  - services/iam/src/services/lifecycle/schedule.ts
  - services/iam/src/workflows/application-update/ApplicationUpdateWorkflow.ts
  - services/iam/src/workflows/lifecycle/LifecycleWorkflow.ts
  - services/iam/src/workflows/lifecycle/PurgeTenantWorkflow.ts
---

## Requirements

### BR-dr11 — Cutoff and recovery window

The first authorized request must close ordinary access immediately and atomically enter
`PENDING_DELETION` with a stable request ID, a higher lifecycle generation and a UTC cutoff equal to
the effective transition. Its deadline must be exactly 720 hours later. IAM must keep recoverable
resources, independent holds, access assignments and capacity intact through this window. An
organization cutoff must also close its projects and Application Realms. The owner must lose access
to Billing payment recovery during the cutoff.

#### SC-dr11 — Both requests are recoverable

An operator requests project deletion, then requests organization deletion. Only the project is
inaccessible before the parent cutoff. Both receipts have the exact 30-day interval. Media,
application data and grants remain intact and no final deletion has been announced.

### BR-dr12 — Restore the current request

Only an operator authorized for restoration must be able to restore the named pending request,
strictly before the deadline. The restore must advance the generation on the same tenant partition,
preserve holds and invalidate earlier purge work. A project restore must require an open parent.
Restoring a parent must preserve any independent project deletion.

#### SC-dr12 — Restore invalidates the scheduler's earlier observation

An operator restores the current organization request while one hold remains. A previously scheduled
job finds a different generation and changes nothing. The organization stays suspended until its
hold clears and its original resources then become accessible.

### BR-dr13 — A single irreversible claim

At or after the deadline only the scheduler may claim the same still-open request and generation.
IAM must serialize a claim with restoration and exclude overlapping parent and project purges. A
successful claim must prevent further restoration. Purge must drain mandatory Media cleanup before
final removal and publication, retain the organization handle and release each applicable slot once.
Retries must resume the original work in stable project order. Projects released by a parent claim
must remain in `PURGING` until their final events and the parent publication are acknowledged. Their
terminal state and terminal command outcomes must become visible together.

#### SC-dr13 — Deadline and competing claims

Restore races a scheduler at the exact deadline. Restore fails. A child already claimed finishes
before its parent, or the parent takes responsibility for that project. A stale claim cannot release
a slot or repeat a deletion event.

#### SC-dr16 — Parent publication is interrupted after project release

An independent child purge finishes before the organization claims a second project. After release
the parent loses its publication acknowledgement. A scan finds only the parent job. The second
project remains in `PURGING`. After publication, its state and deletion receipt both report
`PURGED`. The first project keeps its original generation.

#### SC-dr15 — An admitted project is still reserved

A parent reaches its deadline while a project's Media owner is being prepared. Purge waits for
confirmation or compensation before fixing the list of owners. The parent stays inaccessible and
restoration remains closed. A confirmed project participates in cleanup exactly once.

### BR-dr14 — Terminal command outcomes

An unfinished publication must remain retryable for the original caller. IAM must recover the
original fact after a terminal publication failure without reapplying the tenant transition. IAM
must compact a purged target's receipts only after all mandatory effects, including publication, are
acknowledged. Retained identities must bind the scoped command key to its digest and a minimal
terminal outcome. They must exclude business payloads and contact details. Reauthorized replay must
return `PURGED` without creating work. A selection-free project lookup must resolve only the
original caller's successful receipt. The execution identity must include its organization. After
acknowledged Media closure, even preparations interrupted before a group decision must retain only
the scoped key, digest and terminal operation outcomes. A changed input under the same key must
return `IDEMPOTENCY_CONFLICT` even after workflow history expires.

#### SC-dr14 — Lost acknowledgement and later replay

An event acknowledgement is lost. A retry while publication is pending reports a temporary failure.
Compaction waits for the original publication receipt, including any outstanding application
updates. A client name and redirect URLs from a previous update are absent after purge. After
settlement, the original caller retries the same key and receives the terminal outcome. Changing the
confirmed handle yields a conflict. Neither call recreates a tenant or exposes prior data.

#### SC-dr17 — A logo preparation has no group decision

A worker records a logo preparation for a multi-operation update and stops. A later purge confirms
Media owner closure and final publications. Replaying the edit reports `PURGED` at each original
position, without a file or attachment reference. Changing the digest still conflicts.
