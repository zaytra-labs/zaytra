---
id: "y8v3"
type: service
title: Organization billing
service: billing
owners:
  - billing
api:
  - Mutation.billingCheckout
  - Mutation.billingPlanChange
  - Mutation.billingPlanKeep
  - Mutation.billingPortal
  - Mutation.billingRefresh
  - Query.billingAccount
  - Query.billingCheckoutResult
  - Query.billingDebts
  - Query.billingInvoice
  - Query.billingPendingCheckout
  - Query.billingPricing
  - ops:Mutation.billingReconcile
  - ops:Query.operatorBillingAccount
  - schedule:billing.refresh
implementation:
  - services/billing/src/service.ts
  - services/billing/src/domain.ts
  - services/billing/src/store.ts
  - services/billing/src/application/checkout.ts
  - services/billing/src/application/plan-change.ts
  - services/billing/src/application/reconciliation.ts
  - services/billing/src/application/scheduled.ts
  - services/billing/src/application/seats.ts
  - services/billing/src/persistence/ledger.ts
  - services/billing/src/persistence/checkouts.ts
  - services/billing/src/providers/index.ts
  - services/billing/src/providers/contract.ts
  - services/billing/src/providers/history.ts
  - services/billing/src/providers/stripe-sync.ts
  - services/billing/src/providers/paddle-sync.ts
  - services/billing/src/platform.ts
  - services/billing/src/providers/stripe.ts
  - services/billing/src/providers/paddle.ts
  - services/billing/src/providers/stripe-subscriptions.ts
  - services/billing/src/providers/paddle-subscriptions.ts
  - admin/src/domains/billing/page.tsx
  - admin/src/domains/billing/account-page.tsx
  - admin/src/domains/billing/attention.tsx
  - admin/src/domains/billing/plan-change.ts
  - admin/src/domains/billing/provider-link.ts
  - admin/src/domains/billing/pricing-page.tsx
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
configured Admin origin unless the request selects one of the additional return addresses in the
configuration. Any other requested address must be rejected before a provider session is created.
Before the first checkout the owner must be able to select a separate billing email for the
organization. Repeating an attempt with an uncertain result must recover the original transaction or
report that the result is still unknown. The owner view must report an overdue payment, a payment
under review and a pending platform confirmation separately.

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

#### SC-c5w3 — Return to a product page

A product page starts checkout and the portal with an address listed in the configuration. The owner
returns to that page from both. The same request with an address outside the list, or with a changed
path or query, is refused and no payment page opens.

### BR-d3p8 — Owner pricing and checkout result

The account must show the organization's subscription state and credit balance. The pricing view
must use the provider's amount, currency and billing period for each available offer. A missing
quote must disable purchase of that offer. An organization with a current subscription must not be
able to start another subscription checkout. In Admin a subscriber must be able to change the plan,
end the subscription, remove a scheduled change, open the invoice of a payment and pay an open
invoice. Payment details, and a subscription that Billing cannot change, must lead to the provider
portal. The owner must be able to continue the latest checkout that can still be paid. Starting
another subscription checkout must first close every earlier one that can still be paid. A payment
that is still processing must refuse the new checkout, and an ended subscription must not. A closed
attempt must be reported as such, so the owner can start a new one. A declined payment must be
reported separately from an unconfirmed one. The return view must show success only after the
provider confirms the checkout for the owner's request and organization customer. The return view
must return to the account four seconds after showing a result.

#### SC-d3p8 — Returning from payment

An owner selects an offer with a provider quote. Returning with a successful checkout for that
customer and request shows confirmation and requests synchronization. A mismatched checkout cannot
produce a success message. An unconfirmed payment shows a pending result. Canceling shows the
cancellation result. A declined delayed payment shows a failed result. In each case the owner
returns to the Billing tab of the organization page.

#### SC-e6v4 — Continue or replace an unfinished checkout

An owner leaves the payment page without paying and later continues the same attempt with the same
amount. When the owner starts a checkout for another plan instead, the first page can no longer be
paid. If the first page was paid in the meantime, the second checkout is refused. An attempt is not
offered again once the organization has a subscription. A new owner cannot see the previous owner's
attempt.

#### SC-m4v7 — Subscribe again on the same day

An owner pays for a subscription, ends it at once and chooses a plan again within a day. The new
payment page opens.

### BR-v5h2 — One change at a time

Checkouts, plan changes and seat updates of one organization must not overlap. A request that waits
too long must be refused without a change. A seat update must never replace the current price or
cancel an upgrade that waits for its payment.

#### SC-v5h2 — Two tabs and a renewal

An owner starts two checkouts at the same time. One payment page stays payable. Later the owner
upgrades while Billing updates the seats before a renewal. The new plan and the invoice of an unpaid
upgrade remain.

### BR-q4m9 — Paid seats

For a per-seat price Billing must take the number of units from the product's configured server
action. The browser must not be able to set that number. Repeating a checkout attempt must keep its
original number. When the owner confirmed a number other than the one of the attempt, checkout must
be refused before a payment page opens. Changes in the number of seats must affect the charge from
the next period only.

#### SC-q4m9 — Three paid members

The product reports three paid members. The owner sees and confirms three seats, and the payment
page charges three units. A fourth member joins during the period and nothing is charged. The next
renewal charges four units. A checkout confirmed for three seats after the fourth member joined is
refused.

### BR-t7c2 — Plan change

The owner must be able to move an active subscription to another price with the same billing period.
A higher plan must charge the prorated difference and start only after it is paid. A lower plan or
the end of the subscription must start with the next period, and until then the organization must
keep the terms it paid for. The account must show the scheduled plan and its date. The owner must be
able to remove the scheduled change. An upgrade that waits for its payment must stay visible with
its invoice until it is paid or dropped. A further change must be refused while one is scheduled or
while an upgrade waits for its payment. A refused request must leave the subscription as it was.
Repeating a request must not charge twice or create a second invoice. The paid terms and the number
of paid seats must stay until the period ends, also while a change is being removed, has failed or
is applied by the provider after its request failed. The account must show whether the change can be
removed, because the provider may no longer sell the current price. An upgrade must be refused when
the payment method cannot confirm the charge at once.

#### SC-n6d3 — Paid seats and an archived price

An organization that paid for ten seats schedules a plan with a flat price. The account shows ten
seats until the period ends, and removing the change restores them. When the current price is
archived at the provider, the account shows that the change is final and refuses its removal. When
the owner also cancels that subscription in the provider portal, the cancellation stays.

#### SC-t7c2 — Upgrade, downgrade and change of mind

An owner upgrades and pays the prorated difference, then receives the higher terms. When the payment
is incomplete, the old terms stay and the owner receives a link to the unpaid invoice, also when
they come back to the account later. Until then another change is refused, and requesting the same
upgrade again leads to the same invoice. A declined payment without such a link also leaves the old
terms. The owner later schedules the lower plan. The higher terms remain until the period ends, the
renewal charges the lower price and the lower terms follow. This also holds when the request to the
provider timed out and the change arrived later: the account shows it as scheduled. Removing the
schedule before that date leaves the subscription unchanged.

### BR-r2k6 — Invoices and debts

The owner must be able to open the provider's invoice of a recorded purchase and to pay an existing
overdue invoice. Billing must request the link for the organization's own customer each time and
must not create a new charge. The payment history must include the purchased prices and quantities.

#### SC-r2k6 — Open an old invoice and pay a debt

An owner opens the invoice of a past purchase and receives a working provider link. A purchase of
another organization is refused. After a failed renewal the owner opens the overdue invoice and pays
it, and no second invoice appears.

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

A second subscription is created at the provider for an organization with an active plan. Its first
invoice awaits customer confirmation after one attempt. Billing shows no debt unless a separate
overdue obligation exists. For an invoice paid days after issue, the owner sees the collection date.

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

### BR-g5n8 — Overdue period

The installation must be able to set a number of days during which an overdue organization keeps its
terms, and to choose between a billing hold and the free profile afterwards. Without this setting
the hold must apply immediately. The period must start when Billing first records the debt and must
end when the debt is settled. The account must show the debt and the end of the period throughout.
The end of the period must preserve the fractional part of the recorded start. The configured
action must apply at the end instant and never before it.

#### SC-g5n8 — Seven days to pay

An installation allows seven days and then the free profile. A renewal fails. The organization works
on its paid plan for seven days and sees the final date. On the eighth day it receives the free
profile without a hold. After payment the paid profile returns, and a later debt starts a new period
of seven days. If the first observation was one microsecond after midnight, the period is still
active at midnight seven days later and expires one microsecond later.

### BR-u2m7 — Lifecycle and restricted owner recovery

The service must match deletion requests with restorations by request ID and withhold uncertain
payment effects. Payment recovery must verify IAM authority and restrict a handoff to one current
obligation. An operator hold, owner transfer or deletion must close recovery.

#### SC-u2m7 — Reversed notifications and owner transfer

A restore arrives before its deletion notice. The adapter waits for the missing generation. It flags
a payment at the deletion cutoff and accepts one at the restoration instant. A previous owner's
unused payment link stops working after transfer.
