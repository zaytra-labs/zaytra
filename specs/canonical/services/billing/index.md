---
id: "y8v3"
type: service
title: Organization billing
service: billing
owners:
  - billing
api:
  - Mutation.billingCheckout
  - Mutation.billingPortal
  - Mutation.billingRefresh
  - Query.billingAccount
  - Query.billingCheckoutResult
  - Query.billingPricing
  - ops:Mutation.billingReconcile
  - ops:Query.operatorBillingAccount
  - schedule:billing.refresh
implementation:
  - services/billing/src/service.ts
  - services/billing/src/domain.ts
  - services/billing/src/store.ts
  - services/billing/src/application/reconciliation.ts
  - services/billing/src/persistence/ledger.ts
  - services/billing/src/persistence/checkouts.ts
  - services/billing/src/providers/history.ts
  - services/billing/src/providers/stripe-sync.ts
  - services/billing/src/providers/paddle-sync.ts
  - services/billing/src/platform.ts
  - services/billing/src/providers/stripe.ts
  - services/billing/src/providers/paddle.ts
  - admin/src/domains/billing/page.tsx
related:
  - "[[specs/canonical/services/iam/contract-tenant-lifecycle]]"
  - "[[specs/canonical/services/operations/contract-entitlements]]"
  - "[[specs/canonical/shared/integration-admission]]"
tags:
  - billing
---

## Requirements

### BR-p7x3 — Organization ownership

Billing must restrict account reads, checkout and portal sessions to the owner of the selected
organization. Customer identity must include deployment, merchant, environment and organization.
Billing must preserve the customer selected for a checkout. A transaction or subscription associated
with a different customer must be flagged for review and must not grant credits or access to either
organization. Hosted return links must lead to the initiating organization workspace on the
configured Admin origin. Before the first checkout the owner must be able to select a separate
billing email for the organization. Repeating an attempt with an uncertain result must recover the
original transaction or report that the result is still unknown. The owner view must report an
overdue payment, a payment under review and a pending platform confirmation separately.

#### SC-p7x3 — One contact owns two organizations

An owner switches organizations. A provider customer bound to the first organization cannot be used
to access the second account even if both contacts have the same email. The owner supplies a
different billing contact and pays through the second account. A retry after a lost response
recovers the first transaction for that request without starting a second one.

#### SC-v4q8 — Different customer at settlement

The owner starts checkout for organization A. The provider reports a different customer at
settlement. The owner can see the mismatch even when the new customer has no local account. A
webhook retry or a later reconciliation of organization B cannot assign this purchase to B.

#### SC-h8d2 — Hosted checkout and portal return

An owner opens checkout without a selected project. Completion, cancellation and return from the
portal lead back to the selected organization workspace.

### BR-d3p8 — Owner pricing and checkout result

The account must show the organization's subscription state and credit balance. The pricing view
must use the provider's amount, currency and billing period for each available offer. A missing
quote must disable purchase of that offer. Existing subscribers must be directed to the provider
portal for subscription management. The return view must show success only after the provider
confirms the checkout for the owner's request and organization customer. The return view must return
to the account four seconds after showing a result.

#### SC-d3p8 — Returning from payment

An owner selects an offer with a provider quote. Returning with a successful checkout for that
customer and request shows confirmation and requests synchronization. A mismatched checkout cannot
produce a success message. An unconfirmed payment shows a pending result. Canceling shows the
cancellation result. In each case the owner returns to the Billing tab of the organization page.

### BR-w9r2 — Payment effects

Billing must accept only verified notifications, reconcile current provider records, and grant
credits once per settled purchase line. A complete refund must reverse the grant once. Billing must
retain historical price mappings independently of eligibility for new purchases. The displayed
payment time must reflect successful collection when available. Billing must distinguish an initial
payment awaiting confirmation from an overdue debt. After initial import, routine updates must
refresh current debts, subscriptions and affected purchases without rescanning settled history.
Periodic full reconciliation must repair missed notifications, including refunds of old purchases.

#### SC-w9r2 — Replay and reversal

Two notifications describe a purchase of ten credits. The balance increases by ten. After the
provider reports a full refund and a delivery retry, the balance returns to its original value.

#### SC-u4s9 — Retired price and balance payment

A customer buys a pack using their provider credit balance. The pack is granted. The merchant
withdraws the price from sale. New checkout requests for that price are rejected, the purchase keeps
its original value and a later full refund reverses the original grant exactly once. When a
subscription price is replaced for the same profile and priority, existing subscribers retain their
profile and only the replacement price is available for new purchases.

#### SC-b9t6 — First payment still in progress

An organization with an active plan starts a new subscription. Its first invoice awaits customer
confirmation after one attempt. Billing shows no debt unless a separate overdue obligation exists.
For an invoice paid days after issue, the owner sees the collection date.

#### SC-z3k8 — Interrupted history reconciliation

A synchronization stops after reading part of a long payment history. After recovery the final
balance includes a late refund of an old purchase and each subsequent purchase once. Incomplete
history cannot trigger a profile change or lift a hold. Duplicate notifications for the same invoice
in one batch cause one invoice read. A subscription update requires no historical refund reads.

### BR-n6y3 — Platform reconciliation

Billing must retain the identity and payload of an unresolved command across retries. Billing must
keep local accounting available without requiring an Operations installation. Billing must have at
most one unresolved command per organization and must reassess current debts and platform state
after confirmation before deciding a further action.

#### SC-n6y3 — The response is lost

A profile update succeeds remotely but the response is lost. The next synchronization resends the
original key and input before deciding another action. With platform delivery disabled, the same
purchase is recorded locally without invoking any platform mutations.

#### SC-j3r7 — New debt before confirmation

The response to a profile change is lost. A new invoice becomes overdue before the next attempt.
Confirming the original change leaves the billing hold in place.

#### SC-t6p2 — Delivery disabled with an unresolved command

An owner receives a refund while platform delivery is disabled. Local accounting reflects the
refund. When delivery resumes, the unresolved command retains its original identity and payload.

### BR-f8y2 — Platform distribution

The platform must ship Billing with its migrations, Admin and Ops schemas and embedded owner view.
Without payment settings the service must start without provider credentials and must not accept
payments or schedule provider synchronization.

#### SC-f8y2 — Start without a merchant

A new project runs the built-in service without payment settings. The owner sees no active billing
account. Adding a merchant configuration activates the selected provider without a separate install.

### BR-k7y2 — Technical assignments and billing holds

The adapter must keep organization decisions serialized during suspension. Only a subscription can
select a profile. A profile change must preserve unrelated operator exceptions and pending changes
or require review. Billing must confirm delivery before requesting release of its own hold.
Definitive rejections must leave the retry queue and become visible to an operator. A partial refund
limited to known credit packs must remain visible for review without blocking unrelated subscription
actions or payment recovery. Uncertain customer ownership and incomplete lifecycle history must
block automatic platform changes.

#### SC-k7y2 — Independent purchases and policy installation

An owner buys credits without a subscription. The operator profile stays assigned. A later plan
conflicts with a permanent operator exception and waits for review. After resolution the new
assignment is accepted. A lagging service keeps the account awaiting delivery until installation is
confirmed. A partial refund for a credit pack remains under review while a separate overdue
subscription triggers a billing hold. Settling the debt allows the hold to be released.

### BR-u2m7 — Lifecycle and restricted owner recovery

The service must match deletion requests with restorations by request ID and withhold uncertain
payment effects. Payment recovery must verify IAM authority and restrict a handoff to one current
obligation. An operator hold, owner transfer or deletion must close recovery.

#### SC-u2m7 — Reversed notifications and owner transfer

A restore arrives before its deletion notice. The adapter waits for the missing generation. It flags
a payment at the deletion cutoff and accepts one at the restoration instant. A previous owner's
unused payment link stops working after transfer.
