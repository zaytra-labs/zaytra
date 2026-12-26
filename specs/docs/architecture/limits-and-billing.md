---
distribution: public
tags:
  - architecture
  - operations
  - iam
  - media
---

# Limits and customer billing

Operations publishes technical profiles and reports installation progress. Each resource owner
decides whether to admit a write using its local policy. Provisioning, quotas, the operator API and
tenant recovery work without a billing adapter.

## Choose a limit

| Key                        | Scope               | What counts                                                                |
| -------------------------- | ------------------- | -------------------------------------------------------------------------- |
| `iam.organizations`        | Instance            | Owned and pending organizations, through suspension and recovery           |
| `iam.organizationsPerUser` | Instance, per owner | Owned and reserved organizations, including an accepted transfer           |
| `iam.projects`             | Organization        | Live and reserved projects until rollback or final deletion                |
| `iam.members`              | Organization        | Memberships including the owner, blocked members and members without roles |
| `iam.applicationUsers`     | Organization        | Identities across application realms, including imports                    |
| `media.storageBytes`       | Organization        | Managed project and organization bytes, trash and pending reservations     |
| `media.maxFileBytes`       | Project             | Bytes in one managed file                                                  |

`GAUGE` compares the proposed total to a `HARD` integer or keeps counting under `UNLIMITED`. The
per-owner rule is always hard. Role grants consume no seats. Platform identities, personal avatars
and external file references consume no organization storage or identity quota. Reductions and
cleanup remain possible after a downgrade. Trash is charged until physical deletion is confirmed.

`MAX` bounds a single operation. Set `services.operations.ceilings.media.maxFileBytes` in bytes on
the deployment. The default is 50 MiB. Media applies the smallest of the deployment, project and
operation bounds while reading and before committing an upload. Remote images have a 25 MiB cap.
Generated files have a 16 MiB cap, increased to 20 MiB only with `media.largeGeneratedFiles`.
Organization assets outside projects skip the project bound. Personal avatars also respect
`services.media.avatarMaxBytes` if set.

`GATE` requires a boolean. Submit a service-prefixed declaration in `contributions.limits`.

```ts
{
  key: "reports.exports",
  scope: "organization",
  kind: "GATE",
  capabilityStatus: "AVAILABLE",
  checkedAt: "Creating an organization report",
  default: { kind: "GATE", value: false },
}
```

Enforce the ordinary user permission separately. In a `defineService` workflow, use `ctx.limits`.
Nest services can inject `LimitsService`. Bind `PolicyStore` from `zaytra/limits` to the current
Drizzle transaction. Its table is `policy_snapshots` in the owning schema with a primary key on
`(scope, target)` and a JSONB `snapshot`. Accept `installPolicy` only from Operations. Return the
installed snapshot, unavailable keys and observations. A write locks the policy before counting
resources or allocating reservations.

```ts
const snapshot = await new PolicyStore(tx, ctx.limits).lock("organization", organizationId);
const failure = ctx.limits.gate(snapshot, "reports.exports");
if (failure) throw new Error(failure);
// Persist the export and its receipt in this transaction.
```

A missing or incompatible required key returns retryable `POLICY_UNAVAILABLE`. An installed false
gate returns `FEATURE_DISABLED`. A consumer keeps unknown entries for later releases. Adding a key
to an installed service can require a new complete profile and an explicit assignment for existing
organizations. Published versions are immutable.

## Schedule an assignment

Grant profile assignment through `services.operations.integrations`. Use an organization UUID and
keep the exact payload and command key for retries. Each distinct decision gets a new key.

```ts
import type { Operations } from "zaytra/broker";

const change: Operations.ApplyEntitlementsParams = {
  organizationId,
  commandKey,
  profileVersionId,
  reason: "Enable scheduled access",
  effectiveAt: "2030-04-01T00:00:00Z",
  overrides: [
    {
      key: "reports.exports",
      term: { kind: "GATE", value: true },
      expiresAt: "2030-05-01T00:00:00Z",
    },
  ],
};
await broker.call<Operations.ApplyEntitlementsResult>("operations.applyEntitlements", change);
const state = await broker.call<Operations.GetEntitlementStateResult>(
  "operations.getEntitlementState",
  { organizationId },
);
```

Use `IMMEDIATE` for an immediate change. A project override includes `projectId`. A conflicting
scheduled change requires explicit `replacePending`. An expiry returns to the underlying term,
including intervening changes. The service receives the current and future values together and
applies them by time even when Operations is unavailable. Check `desired`, `installed`, `effective`,
`unavailableKeys`, `lag` and `error` per service. Check `observedAt` and `stale` before displaying a
gauge. Missing observations have no value. Store your own history if your invoices depend on past
usage.

## Built-in Billing

Billing ships in the platform package. The default project runs it with payments off. The database,
Admin and Ops APIs are available without merchant credentials. The webhook listener has no payment
routes until a provider is configured. Existing projects can add the following service and assign
`billing` to API, worker and scheduler runtimes. Merge the payment block into the existing service
in a new project. Match `instance` to `workflows.instance_id`.

```yaml
services:
  billing:
    ports: { admin_graphql: 10047, ops_graphql: 10048 }
    webhook: { port: 10049 }
    db:
      <<: *db_default
    payments:
      instance: local
      provider: stripe
      environment: sandbox
      account: "${BILLING_ACCOUNT}"
      returnUrl: "${BILLING_RETURN_URL}"
      freeProfileCode: free
      plans:
        - kind: subscription
          label: Pro
          priority: 1
          profileCode: pro
          price: "${BILLING_PRO_PRICE}"
        - kind: credits
          label: 10 credits
          credits: 10
          price: "${BILLING_CREDITS_PRICE}"
```

For Paddle set `provider: paddle` and add `https://cdn.paddle.com` to `admin.asset_origins`. Allow
that script origin at the reverse proxy too. Keep the webhook port separate from GraphQL.

## Merchant setup

Create a recurring Pro price and a one-time pack of ten credits in a sandbox. Supply the following
environment variables to the project. Keep API keys and webhook secrets on the server.

| Variable                    | Value                                                                    |
| --------------------------- | ------------------------------------------------------------------------ |
| BILLING_ACCOUNT             | Stable merchant identifier. Use the actual Stripe account ID for Stripe. |
| BILLING_API_KEY             | Selected provider's server key                                           |
| BILLING_WEBHOOK_SECRET      | Signing secret for this endpoint and environment                         |
| BILLING_PADDLE_CLIENT_TOKEN | Public browser token, Paddle only                                        |
| BILLING_RETURN_URL          | Trusted Admin origin such as `https://admin.example.com`                 |
| BILLING_PRO_PRICE           | Recurring price ID                                                       |
| BILLING_CREDITS_PRICE       | One-time price ID                                                        |

Use `zaytra db migrate` before starting Billing. Forward the provider's raw POST request to
`/billing/webhooks/stripe` or `/billing/webhooks/paddle` on the webhook port. When recovery is
enabled, route `/billing/recovery/:token` from the Admin origin to the same port with path logging
disabled. Set `services.billing.payments.platform: broker` only after granting both IAM and
Operations access. Detached accounting is the default.

The owner can choose the organization billing email before the first checkout. Use separate
addresses for separate Paddle accounts. A verified webhook refreshes affected payments. The
fifteen-minute sweep checks open debts, subscriptions and pending checkouts. Billing audits the full
history on first use and every 24 hours to catch missed refunds. An operator can request an earlier
audit. A partial refund for a known credit pack requires review and leaves unrelated subscription
management available.

## Seats, plan changes and overdue payments

Add these fields to `services.billing.payments` when the product has its own billing page.

```yaml
returnUrls:
  - https://app.example.com/settings/billing
quantityAction: members.billableSeats
overdue: { graceDays: 7, action: free }
plans:
  - kind: subscription
    label: Basic
    priority: 1
    profileCode: basic
    perSeat: true
    price: "${BILLING_BASIC_PRICE}"
```

- `returnUrls` lists the exact addresses that `billingCheckout` and `billingPortal` accept in
  `returnTo`. Stripe adds `billing` and `billingRequest` to the checkout address. Treat them as a
  hint and read the state from Billing. Paddle checkout stays on the page that opened it.
- `quantityAction` names a server action of the product. Billing calls it with `{ organizationId }`
  and expects `{ quantity }`, an integer of at least 1. Restrict the action with `allowCaller` to
  `ctx.caller.service === "billing"`. Raise the maximum quantity of a Paddle price above its default
  of 100 when needed.
- `billingPricing` returns the price of one unit and the current `quantity`. Pass the number shown
  to the owner as `expectedQuantity`. Billing updates the number at the provider within two hours
  before renewal, without a charge for the current period.
- `billingPendingCheckout` returns the attempt the owner can continue.
- `billingPlanChange` moves the subscription to another price of the same period. A higher priority
  charges the prorated difference to the saved payment method and starts once it is paid. `PENDING`
  returns the invoice `url` to finish the payment, `FAILED` means a declined payment. The current
  plan stays in both cases. While Stripe waits for the payment, `subscriptions.unpaidUpgrade` holds
  the new price and the invoice for `billingInvoice`. Until it is paid or dropped, the same request
  returns the same invoice and any other change is refused. A lower priority starts at renewal. Omit
  `price` to end the subscription with the period. `billingPlanKeep` removes the scheduled change.
  `scheduled.canKeep` is false when the current price is archived at the provider and the change is
  final. Stripe upgrades need a payment method that confirms at once, such as a card. Bank debits
  are refused with `PAYMENT_METHOD_UNSUPPORTED`.
- Checkouts, plan changes and seat updates of an organization run one at a time. A request waits up
  to ten seconds and is then refused with `BILLING_BUSY`. Repeat it with the same `requestId`. After
  any other refusal of a checkout use a new one.
- `billingDebts` and `billingInvoice` return provider links. Request them when the owner opens an
  invoice, because the links expire.
- `overdue` keeps the paid terms for `graceDays`. Afterwards `hold` suspends the organization and
  `free` assigns the free profile. Without the setting the hold applies at once. Set the retry
  period of the provider to at least the same length.
- `automaticTax: false` turns off Stripe Tax for merchants that have not configured it.

The gateway returns refusals as `BAD_USER_INPUT` with one of these messages: `BILLING_BUSY`,
`SUBSCRIPTION_EXISTS`, `CHECKOUT_COMPLETED`, `CHECKOUT_CLOSED`, `QUANTITY_CHANGED`,
`RETURN_ADDRESS_NOT_ALLOWED`, `PLAN_CHANGE_SCHEDULED`, `UPGRADE_UNPAID`, `PLAN_CHANGE_UNAVAILABLE`,
`PLAN_PERIOD_DIFFERS` or `PAYMENT_METHOD_UNSUPPORTED`. The Stripe key needs write access to Checkout
Sessions, Subscriptions and customer portal sessions and read access to Customers, Payment Methods,
Invoices, Invoice Payments and PaymentIntents. The Paddle key needs write access to subscriptions
and transactions.

## Connect a billing service

Use the lifecycle commands and event sequence described in
[[specs/docs/architecture/tenant-lifecycle|Tenant lifecycle]]. Enable durable event intake before
paging through IAM. Store the page and enqueue its organizations before advancing the cursor.
Resolve the current IAM state, assigned terms and provider obligations for each organization. Keep
one provider customer per instance and organization. A technical profile alone conveys no payment
information.

Bind `services.iam.billingService` for billing holds and lifecycle reads. Separately set
`services.iam.billingOwnerContactRead: true` only when the provider needs a verified address. Call
`iam.getOrganizationOwnerContact` with `organizationId` and the current `ownerUserId`. A transfer
invalidates the previous owner's lookup. Public events omit the address.

Serialize decisions across all subscriptions of the organization. Persist one resolved action, its
complete payload and its key before dispatch. Recover an uncertain result with the same command
before choosing the next one. Reconcile renewal instants against the inclusive deletion cutoff and
exclusive matching restore time, even on reversed event delivery. Hold uncertain renewals for review
if lifecycle history is incomplete. Store the price with each charge so that a later price change
cannot alter paid coverage. The example in `examples/billing` yields after six inconclusive
attempts. The next notice or reconciliation scan resumes the saved command before processing new
decisions.

Integration calls to `iam.setHold`, `iam.clearHold` and `operations.applyEntitlements` share a
deployment budget, including pending and queued work. The proposed starting value for
`integrationAdmission.maxConcurrentMutations` is eight. Size it from measured interactive latency
and integration backlog. Interactive work can use all 32 aggregate mutation slots when the
integration is idle. Each aggregate still admits one mutation at a time. DBOS records the enqueue
and the permit update in one transaction. If a dispatcher stops before enqueue, reconciliation can
release its permit and prevent a delayed start. After enqueue, the permit stays with the child until
it terminates.

## Payment recovery and views

Service modules can contribute to `workspace.organization.sections` and
`workspace.organization.tabs` with organization permissions or `ownerOnly`. Compose the Ops subgraph
separately. Authorize every resolver from its own verified context. Neither surface requires a
selected project.

To opt in to owner recovery, register exactly one service module with
`billingRecovery: { balance: "recoveryBalance", payment: "recoveryPayment" }` and both broker
actions. Allow IAM only. Verify each `IAM.RecoveryRequest` through `iam.authorizeBillingRecovery`
before reading the outstanding balance or creating a payment session. Bind the session to that
owner, organization and debt. Recheck eligibility at use. Return the amount in minor currency units
or a payment-only URL. The account entry closes on owner change, loss of eligibility, an operator
hold or pending deletion. Only provider reconciliation after settlement can request release of the
billing hold.
