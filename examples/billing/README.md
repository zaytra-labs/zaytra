# Mock billing and reports fixture

This fixture predates the built-in Billing service and uses the same service name. Its checkout API
and database are specific to the mock scenarios. Do not install it alongside platform Billing. For
Stripe or Paddle, follow the [built-in service guide](../../services/billing/README.md). The current
scaffold reserves `billing`. Use the
[current payment example](../../services/billing/README.md#merchant-setup) for a sandbox. The
platform contract tests still read the mock SDL from this directory.

## Historical overlay

The following instructions describe the earlier test harness only. They assume a disposable project
with a platform version that allows a customer-owned Billing service, PostgreSQL 18 and synthetic
data. The mock accepts local requests and never moves money.

## Start with the platform alone

Start the scaffold with a fresh database and no example modules. Keep IAM, Operations and Media
enabled. Create a verified tenant owner and an organization. Leave project selection empty. The
workspace shows usage without the optional invoice and payment controls.

## Connect the example

1. Place `services/reports`, `services/billing`, `admin/billing` and the two example service specs
   under the matching paths in the customer project. Use the same database and `global.instance` as
   the initial deployment. Leave `global.environment` at `development`. Use the dependencies of the
   CLI service and Admin module templates, including the shell versions of React and Apollo Client.
   Include `pg` and its TypeScript types.
2. Merge [zaytra.fragment.yml](zaytra.fragment.yml) into the project configuration. Preserve the
   scaffold's `&db_default`, existing IAM ports and built-in runtime members. Append `reports` and
   `billing` to `runtimes.monolith.services`. Set `MOCK_WEBHOOK_SECRET` to a private random value of
   at least 32 characters. Keep the provider listener on loopback. Configure the same admission
   budget on every API, scheduler and worker replica.
3. IAM grants the billing service lifecycle access through `billingService`. The separate
   `billingOwnerContactRead` grant enables the contact lookup. Operations grants assignment through
   `integrations`. Removing any one grant does not confer its rights through another.

Build from the customer project root with the usual environment and infrastructure running.

```sh
npx zaytra codegen
npx zaytra db migrate
npx zaytra build
npx zaytra schema build
npx zaytra admin build
ZAYTRA_MODE=all npx zaytra-runtime
```

The scheduler waits for all subscriptions before beginning a restartable IAM scan. It reconnects
every five minutes. Create another organization while the scan is active. Each organization should
have one external customer, including after redelivery. A previously published profile can lack the
new report gate. Publish complete `free` and `pro` profiles including `reports.exports` with a
default of false, and explicitly assign a compatible version to organizations with old versions. A
configured `profileVersionId` pins the price to that version. The example price overrides the gate
to true. A technical profile never creates a paid invoice.

## Use the workspace without selecting a project

- Open `/workspace/<handle>` as the verified owner or an organization admin with `org.billing:read`.
  Inspect the summary, **Plan & Billing** and **Invoices**. Only the owner can open checkout and the
  management portal. Checkout creates a mock USD 29 monthly charge. Confirm the payment in the
  provider form and return to the workspace.
- Call `exportOrganizationReport(commandKey: String!)` through the Admin mutation with an
  organization selection, `org.reports:write` and a fresh key. The enabled gate admits an export. A
  disabled gate rejects a new key. Retrying a completed key returns the same report.
- Check desired, installed and effective policies independently. Schedule a future assignment and an
  expiring override. After installation, an Operations outage leaves the local switch and fallback
  available. A profile change deliberately leaves conflicting scheduled terms for review.

## Deliver an invoice

POST the following JSON to `http://127.0.0.1:10103/mock/webhooks` with an
`Authorization: Bearer <MOCK_WEBHOOK_SECRET>` header and `Content-Type: application/json`. Use the
organization's internal UUID, unique provider IDs, and instants for the period under test. Keep the
event ID and body together on retries. Use another event ID for a later state of a charge.

```json
{
  "id": "evt-1",
  "organizationId": "00000000-0000-4000-8000-000000000001",
  "subscriptionId": "sub-1",
  "price": "pro-monthly",
  "chargeId": "invoice-1",
  "amountMinor": 2900,
  "chargedAt": "2030-04-01T00:00:00Z",
  "through": "2030-05-01T00:00:00Z",
  "status": "due"
}
```

Wait for the billing hold. Visit `/workspace` as the verified owner with no selection. Payment
recovery can display only the outstanding amount and open a payment for the bound invoices. A new
debt on a second subscription remains outstanding. An operator hold, owner change or pending
deletion closes the original owner's entry. A normal portal URL cannot be used to pay during
suspension. Only reconciliation requests release of the billing hold.

The adapter groups all subscriptions per organization. It saves the resolved command before
dispatch, retries uncertain outcomes against the original receipt and reads provider state again.
Historical corrections match deletion and restore by request ID. The interval includes the cutoff
and excludes the restore instant. Unknown history requires review. A credited or refunded charge
cannot extend coverage. The mock makes no recurring network calls.

## Test fixtures

The example's `tests` directory is for a customer project with `tsx`, `pg` and the matching
framework packages. Run `node --import tsx --test tests/*.test.ts` from that project. Set
`BILLING_TEST_DATABASE_URL` to an empty disposable PostgreSQL database to include the ledger
exercise. That fixture creates and rolls back an isolated schema.

The optional `e2e/tests/services/iam/browser/billing.spec.ts` uses the browser E2E configuration
with the overlay, `M4_MOCK_ORIGINS` set to the single mock origin and `M4_MOCK_SECRET`. It signs in
to Admin without a project, exercises the built remote and pays two invoices in separate sessions.
Use a disposable topology with a fresh database.

The platform's `e2e/tests/platform/billing-load.spec.ts` is opt-in. Run it alone on a disposable E2E
topology with the overlay, at least two API and worker replicas, shared business and DBOS databases,
and separate loopback ports for the mock API replicas. Use the E2E endpoint fixture, set
`M4_MOCK_ORIGINS` to a comma-separated list of those origins and `M4_MOCK_SECRET` to their shared
webhook secret. Keep the default budget of eight for this scenario. The test creates 104 accounts
and organizations, holds fixture rows to expose queue occupancy and reports latency and backlog. Use
the measurements to choose a deployment budget. The example value is a starting point.
