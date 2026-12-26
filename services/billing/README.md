# Organization billing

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

In `services.billing.payments` edit the price catalog and profile selectors as needed. Keep
historical price mappings immutable. Set `availableForCheckout: false` on a retired price to hide
its purchase button and reject new checkout requests while retaining the label, profile and credit
mapping for reconciliation. The flag defaults to true. The largest subscription priority wins. A
replacement price can retain the old priority when it maps to the same profile version. Only one
price per subscription priority may be available for checkout. A complete refund reverses the
original credit grant. Partial refunds on known credit packs stay visible in Ops without blocking
subscription changes, debt enforcement or recovery. Unknown prices, mixed or subscription refund
disputes, identity conflicts and lifecycle gaps suspend automatic platform changes. Credits start at
zero. Billing exposes the ledger balance, while consumption by a product is a separate integration.

Use the project's normal setup sequence after configuration.

```sh
npx zaytra codegen
npx zaytra build
npx zaytra schema build
npx zaytra admin codegen
npx zaytra admin build
npx zaytra db migrate
```

Start the configured runtimes. Forward the provider webhook path on the configured webhook port over
HTTPS, preserving raw JSON bytes and the signature header. Enable the provider's customer portal
and, for Paddle, configure its approved checkout domain and default payment link.

- Stripe uses `POST /billing/webhooks/stripe` with `Stripe-Signature`. Subscribe to customer
  subscription changes with their pending updates, invoice paid, payment failed, voided and marked
  uncollectible, and charge refunded. Use API version `2025-04-30.basil`. One-time payments request
  invoice creation. The checkout enables automatic tax and promotion codes. Configure Stripe Tax
  before testing or set `automaticTax: false`. An unpaid, open invoice is overdue once its explicit
  due date has passed. For automatic collection Billing uses `past_due` and `unpaid` subscriptions.
  An initial payment waiting for confirmation does not trigger a hold on its own.
- Paddle uses `POST /billing/webhooks/paddle` with `Paddle-Signature`. Subscribe to subscription
  changes, transaction completed and past due, and adjustment created and updated. Paddle requires a
  distinct customer contact if an address already belongs to a different billing account. The owner
  can set the billing email on the pricing page before the first checkout. The contact is saved with
  the organization customer. A later checkout cannot rebind the customer by email. Billing records a
  new checkout attempt before calling Paddle. It looks up prior transactions only after an uncertain
  creation result. An unresolved retry cannot create a duplicate. Billing binds the checkout
  transaction to the organization customer before opening Paddle.js and disables buyer switching.
  Both notifications and history reads use the stored binding. A different buyer triggers an
  owner-visible review and excludes the affected purchase and subscription. Reconciliation also
  looks up outstanding checkout IDs missing from the customer's history. The Paid column uses the
  last successful capture. A purchase paid entirely from the Paddle balance may have no capture
  time. Billing then uses the creation date only for ordering the list.

## Owner interface

Open **Plan & Billing** at `/workspace/<handle>` as the organization owner. A project selection is
optional. The signed Admin identity selects the account. The Admin shell embeds the billing account,
pricing and checkout result views in `admin/src/domains/billing`. They use Zaytra Admin SDK hooks
and generated GraphQL operations. Scoped CSS provides the card, button and pricing styles inside the
workspace. The normal Admin build includes these views.

**View pricing** loads active offers from Billing. Grant the server key read access to prices and
Stripe Checkout Sessions or Paddle transactions. The provider supplies the base amount, currency and
billing period. A missing quote disables purchase for that card. Checkout shows the final total. A
subscriber sees **Upgrade** or **Downgrade** on the other plans of the same billing period. The
account page also cancels the subscription, removes a scheduled change, opens invoices, continues an
unfinished checkout and leads to unpaid invoices. **Manage Payment Details** opens the provider
portal. Billing refuses a second subscription checkout.

The sample catalog includes Pro and a pack of ten credits. Set `description`, `features` and
`featured` on any offer to customize its card. To display the original three-card layout, create a
recurring Hobby price, set `BILLING_HOBBY_PRICE` and prepend this entry to
`services.billing.payments.plans`. Adjust the features to match your product. In broker mode publish
the corresponding Hobby profile in Operations first.

```yaml
- kind: subscription
  label: Hobby
  description: All you need to get started
  features: ["Limited monthly usage", "Basic support"]
  price: "${BILLING_HOBBY_PRICE}"
  profileCode: hobby
  priority: 0
```

Stripe returns to the workspace on the configured Admin origin. Paddle returns to the current page.
Use the same Admin origin for the entire flow. The browser keeps the checkout reference in session
storage. Billing confirms the payment with the provider before displaying success. A pending
confirmation can settle later through reconciliation. After four seconds the result view returns to
the account. Without a matching browser session the workspace opens the account directly.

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

## Operations and reconciliation

The Ops query `operatorBillingAccount` returns the requested profile, pending command, installation
status and review reasons. Support can inspect the account. Admin and Owner operators can request
another reconciliation, including a fresh attempt after a definitive rejection. Configure the
separate Ops listener, OAuth client and gateway in the project when using this surface.

DBOS schedules an account sweep every fifteen minutes. After initial import, each pass checks
current subscriptions, open debts and pending checkouts. Verified webhooks identify changed
purchases and payments. A pass groups pending receipts and refreshes the affected records and
refunds. Later jobs for an already processed batch skip provider calls. Catalog or lifecycle changes
can replay local evidence. Billing records the ledger, reviews, pending command and processed
receipts atomically after all required pages have been read.

Billing performs a full audit on first use, after 24 hours, for an unaddressable event or on
operator request. This catches missed notifications and late refunds. Each provider page has a
separate DBOS checkpoint. A restarted workflow reuses completed pages. Account for the cost of full
audits when sizing the deployment. Keep one stable provider namespace per deployment. Switching
environments or merchant accounts creates a separate namespace and requires an explicit operational
cutover.

## Platform integration

The default `platform: detached` keeps accounting local. It pauses a pending broker command. For an
existing installation, set the following fields together, preserving the other integrations:

```yaml
services:
  iam:
    billingService: billing
  operations:
    integrations: [billing]
  billing:
    payments:
      platform: broker
      freeProfileCode: free
      plans:
        - kind: subscription
          price: ${BILLING_PRO_PRICE}
          label: Pro
          priority: 1
          profileCode: pro
          overrides:
            - key: iam.members
              term: { kind: GAUGE, mode: HARD, unit: count, value: 100 }
```

Publish both profiles in Operations first. Select exactly one of `profileCode` and
`profileVersionId` (a pinned UUID) on each subscription. The free selector uses `freeProfileCode` or
`freeProfileVersionId`. A code follows the assigned version while that code matches. Optional
`effectiveAt` is an absolute ISO timestamp with offset. Each override may include `projectId` and
`expiresAt`. Use a GATE only for a key declared by an installed service. Operations checks terms and
distributes policies. Billing leaves quota enforcement to each owner. A credit purchase alone never
selects a profile. Conflicting scheduled switches or unrelated permanent exceptions that would be
replaced require operator review.

Use a fresh database and fresh workflow storage for this pre-release schema. Rebuild the service
declarations, Admin and both GraphQL surfaces together. The scheduler waits for event intake and
pages through IAM. It records local accounts without creating external customers until checkout. An
instance workflow serializes reconciliation per organization during suspension. A lost
acknowledgment keeps the original command and key. Definitive rejections end that attempt. The
service reads the current assignment and delivery status again before releasing a billing hold. The
operator hold is independent. A payment created in a deletion interval is flagged for review, and
its credits are withheld or reversed. Missing lifecycle generations also require review. Resolve
invalid renewals with the provider. This integration does not issue automatic refunds or cancel
provider subscriptions on deletion.

In broker mode, forward **GET /billing/recovery/:token** from the `BILLING_RETURN_URL` origin to the
webhook port, without request-path logging or caching. IAM verifies the owner. Recovery shows the
oldest overdue invoice or transaction, one payment at a time, in its own currency. The single-use
link expires after 60 seconds. At redirect, Billing rechecks the owner, hold generation, deletion
state, customer and outstanding amount. The provider must supply a hosted Stripe invoice or a Paddle
transaction checkout URL. No management portal is exposed to a suspended owner. After handoff, the
provider controls its payment page and expiry. Payment reconciliation releases the hold only after
all outstanding obligations are settled.

## Add a payment provider

Everything about one provider stays in its adapter under `src/providers`:

1. Implement `Provider` from `contract.ts`. `checkoutMode` is `redirect` for a hosted page and
   `embedded` for a form inside the page. `verify` reads its own signature header and rejects an
   unsigned request.
2. Export a `ProviderDefinition` with the display name, the extra environment variables, `create`
   and `planHistory`. The history reads subscriptions, purchases and debts for every provider. An
   adapter can add its own kinds of sources.
3. Add the definition to `index.ts`. Its key is the `provider` of the configuration and the last
   part of the webhook path.
4. For an embedded form also add its component to `embedded` in
   `admin/src/domains/billing/checkout.ts`. A hosted page needs no change in Admin.

## Tests

Run `yarn workspace @zaytra/billing-service test` for contract, signature and adapter scenarios. The
history replay fixture simulates completed step results and interruption without starting DBOS. Set
`BILLING_TEST_DATABASE_URL` to an empty disposable PostgreSQL database for the transactional ledger
test. The test refuses an existing billing schema and rolls back its changes.

Run `yarn e2e:stripe` from the repository root for the complete flow with a Stripe sandbox. It pays
on the pages of Stripe by card and by bank debit and covers credits, refunds, upgrades, downgrades,
cancellation, renewals on a test clock, both overdue actions, and lost, repeated and reordered
webhooks. The [end-to-end guide](../../e2e/README.md) lists its requirements and what it leaves out.

For Paddle use the browser scenario against a running installation. For
`yarn workspace @zaytra/billing-service test:browser`, set `BILLING_E2E_URL` to the Billing page,
`BILLING_E2E_OWNER_STATE` to a local Playwright storage state for a disposable organization owner
and `BILLING_E2E_SANDBOX` to the selected sandbox provider. Keep the fixture out of Git. Use the
default plan labels and English checkout pages. The scenarios buy a pack, buy a subscription and
open the portal. Run separately for each sandbox. Browser payment selectors and real DBOS crash
recovery still need verification.
