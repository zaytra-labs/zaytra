---
id: "b4rc"
type: contract
title: Subscription reconciliation
service: billing
parent: "[[specs/canonical/services/billing/index]]"
owners:
  - billing
implementation:
  - services/billing/src/api/access.ts
  - services/billing/migrations/domains/0000_billing/0000_billing__ledger.sql
  - services/billing/src/actions/BillingActions.ts
  - services/billing/src/api/graphql-admin/resolvers.ts
  - services/billing/src/api/graphql-admin/schema/billing.graphql
  - services/billing/src/api/graphql-ops/resolvers.ts
  - services/billing/src/api/graphql-ops/schema/billing.graphql
  - services/billing/src/api/view.ts
  - services/billing/src/contracts.ts
  - services/billing/src/decisions.ts
  - services/billing/src/handlers/BillingEvents.ts
  - services/billing/src/intake.ts
  - services/billing/src/provider/MockProvider.ts
  - services/billing/src/provider/http.ts
  - services/billing/src/provider/owner.ts
  - services/billing/src/reconcile.ts
  - services/billing/src/repositories/LedgerRepository.ts
  - services/billing/src/schedules/Reconnect.ts
  - services/billing/src/service.ts
  - services/billing/src/workflows/ReceiveGlobalWorkflow.ts
  - services/billing/src/workflows/ReconcileGlobalWorkflow.ts
  - services/billing/src/workflows/ScanGlobalWorkflow.ts
  - admin/billing/extension.ts
  - admin/billing/src/invoices.tsx
  - admin/billing/src/plan.tsx
  - admin/billing/src/shared.tsx
  - admin/billing/src/summary.tsx
  - admin/billing/src/workspace.tsx
---

## Requirements

### BR-b4cn — Customer identity

Billing must start durable intake before scanning and must record each page before advancing its
cursor. It must use one provider customer per instance and organization. It must resolve current
state, ownership and technical terms before acting and must not infer payment from a profile. Purged
customers must stay archived.

#### SC-b4cn — Activation during a scan

An organization becomes active while its page is being imported. Duplicate activation and a later
owner change converge to one mapping for the current owner. After purge, a delayed activation leaves
the customer archived.

#### SC-b4pg — Interrupted scan and provider reply

A scan stops between recording a page and advancing its cursor. The restarted scan processes the
same notifications once. A repeated provider creation after a lost reply recovers the same customer,
including after a later transfer.

### BR-b4ho — Ordering across subscriptions

Billing must retain incoming notifications while a command is unresolved. It must retry only the
original payload and key until the outcome is known and then consider all current subscriptions
before changing access. It must preserve the separate operator hold.

#### SC-b4ho — A second subscription incurs debt

An acknowledgement is lost while releasing a billing hold. Another subscription becomes overdue.
Recovery confirms the release before reinstating the billing hold. Replaying the first command
cannot clear the new debt.

#### SC-b4pf — A cancellation overtakes profile confirmation

The worker restarts with a paid assignment in flight. It settles the original command, reads current
coverage and moves to the free profile. Late paid notifications leave the new assignment intact.

### BR-b4dl — Renewal eligibility

Billing must reconcile each charge in a deletion interval exactly once, including the cutoff and
excluding the matching restore instant. It must preserve later valid coverage and defer uncertain
renewals when lifecycle history is incomplete.

#### SC-b4dl — Midnight during recovery

Deletion starts at 23:50, the provider charges at midnight and the owner regains access at 00:10.
Restore arrives first. Duplicate lifecycle and provider events result in one adjustment, no paid
extension from the midnight charge and an active account after restore.

### BR-b4ui — Separate surfaces and payment authority

Billing must restrict tenant reads to the authorized organization and operator operations to the
current instance and required capability. It must issue payment-only sessions for the verified owner
during a billing-only hold and must bind payment to the reviewed invoices.

#### SC-b4ui — Billing without a project

The authorized owner opens the workspace with no project. An operator with read access queries the
same account through the Ops API and cannot request a sync. A billing hold closes the normal portal. A previous
owner cannot redeem a session after transfer. An operator hold also closes payment.
