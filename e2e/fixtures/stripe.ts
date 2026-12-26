import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import Stripe from "stripe";
import { key, namespace } from "../../services/billing/src/domain.js";
import { expect, test } from "./api.js";
import { query } from "./database.js";
import { graphqlResponse } from "./graphql.js";
import { memberSession } from "./membership.js";

type Endpoints = Parameters<typeof memberSession>[1] & { proxy: string };
type Offer = { product: string; price: string };

/** The runner sets the catalog only with E2E_STRIPE. */
export const catalog: Record<
  "basic" | "business" | "annual" | "retired" | "euro" | "credits",
  Offer
> = JSON.parse(process.env.E2E_STRIPE_CATALOG ?? "{}");
/** The address of the product that Billing accepts in `returnTo`. */
export const productPage = process.env.E2E_PRODUCT_PAGE!;
export const stripe = new Stripe(process.env.BILLING_API_KEY ?? "sk_test_disabled", {
  apiVersion: "2025-04-30.basil",
});
/** Project limits of the profiles. The free profile of the platform allows five. */
export const limits = { free: 5, basic: 10, business: 50 };

// Each Playwright worker removes only what its own tests have created.
const clocks: string[] = [];
const organizations: string[] = [];
const coupons: string[] = [];

/**
 * Prepare the profiles of the paid plans, and remove every test customer afterwards. The action is
 * the one that the stand applies to an overdue organization.
 */
export function useStripe(action: "free" | "hold" = "free") {
  test.skip(process.env.E2E_STRIPE !== action, "Requires yarn e2e:stripe");
  test.beforeAll(async ({ endpoints }) => {
    for (const code of ["basic", "business"] as const) {
      await query(
        endpoints.databases.business,
        `WITH free AS (
           SELECT jsonb_set(terms,'{iam.projects,value}',to_jsonb($2::int)) AS terms
           FROM operations.profile_version WHERE code='free' ORDER BY version DESC LIMIT 1),
         profile AS (
           INSERT INTO operations.profile SELECT $1,terms,1 FROM free ON CONFLICT DO NOTHING
           RETURNING code)
         INSERT INTO operations.profile_version(code,version,terms)
         SELECT profile.code,1,free.terms FROM profile,free`,
        [code, limits[code]],
      );
    }
  });
  test.afterAll(async ({ endpoints }) => {
    // A clock removes its own customers. Deleting a customer cancels its subscriptions.
    await Promise.all(clocks.splice(0).map((id) => stripe.testHelpers.testClocks.del(id)));
    await Promise.all(coupons.splice(0).map((id) => stripe.coupons.del(id)));
    const customers = await query(
      endpoints.databases.business,
      "SELECT customer FROM billing.accounts WHERE org=ANY($1) AND customer IS NOT NULL",
      [organizations.splice(0)],
    );
    await Promise.all(
      customers.map(({ customer }) => stripe.customers.del(customer).catch(ignoreMissingCustomer)),
    );
  });
}

function ignoreMissingCustomer(error: unknown) {
  if (!(error instanceof Stripe.errors.StripeInvalidRequestError)) {
    throw error;
  }
}

/** A promotion code that takes a part off the first payment. */
export async function promotionCode(percent: number) {
  const coupon = await stripe.coupons.create({ percent_off: percent, duration: "once" });
  coupons.push(coupon.id);
  return (await stripe.promotionCodes.create({ coupon: coupon.id })).code;
}

interface Delivery {
  type: string;
  signature: string;
  body: string;
}

/** Hold the webhooks of a customer. They reach Billing only when the test delivers them. */
export async function holdWebhooks(request: APIRequestContext, customer: string) {
  const address = `${process.env.E2E_STRIPE_RELAY}/${customer}`;
  const list = async (): Promise<Delivery[]> => (await request.get(address)).json();
  await request.put(address);
  return {
    /** Wait until Stripe has sent an event of each type. */
    async received(...types: string[]) {
      await expect
        .poll(async () => (await list()).map(({ type }) => type), { timeout: 60_000 })
        .toEqual(expect.arrayContaining(types));
      return list();
    },
    /** Let the next webhooks through again. The held ones are lost. */
    resume: () => request.delete(address),
  };
}

/** Send a webhook to Billing as Stripe does, and return the status of the answer. */
export async function deliver(request: APIRequestContext, { signature, body }: Delivery) {
  const response = await request.post(process.env.E2E_STRIPE_WEBHOOK!, {
    headers: { "content-type": "application/json", "stripe-signature": signature },
    data: Buffer.from(body),
  });
  return response.status();
}

const operations = {
  account: `query Account { billingAccount {
    credits overdue graceEndsAt needsReview awaitingDelivery syncedAt
    subscriptions { id status prices quantity endsAt cancelAtEnd scheduled { price at canKeep }
      unpaidUpgrade { price invoice } }
    purchases { id amount currency refunded paidAt } } }`,
  capacity: "query Capacity { organizationCapacity { key limit } }",
  checkout: `mutation Checkout($price: String!, $requestId: ID!, $orgName: String!, $quantity: Int,
    $returnTo: String) {
    billingCheckout(price: $price, requestId: $requestId, orgName: $orgName,
      expectedQuantity: $quantity, returnTo: $returnTo) { checkoutId url } }`,
  pending: "query Pending { billingPendingCheckout { price session { checkoutId } } }",
  change: `mutation Change($price: String, $requestId: ID!) {
    billingPlanChange(price: $price, requestId: $requestId) { status effectiveAt url } }`,
  keep: "mutation Keep($requestId: ID!) { billingPlanKeep(requestId: $requestId) }",
  debts: "query Debts { billingDebts { id amount url } }",
  invoice: "query Invoice($id: ID!) { billingInvoice(purchaseId: $id) }",
  refresh: "mutation Refresh { billingRefresh }",
};

interface Account {
  credits: string;
  overdue: boolean;
  graceEndsAt: string | null;
  needsReview: boolean;
  syncedAt: string | null;
  subscriptions: {
    id: string;
    status: string;
    prices: string[];
    quantity: number;
    endsAt: string;
    cancelAtEnd: boolean;
    scheduled: { price: string | null; at: string; canKeep: boolean } | null;
    unpaidUpgrade: { price: string; invoice: string } | null;
  }[];
  purchases: {
    id: string;
    amount: string;
    currency: string;
    refunded: string;
    paidAt: string | null;
  }[];
}

interface Connection {
  /** The time at which the clock of the customer starts. */
  clock?: number;
  email?: string;
}

/** Return the paid amount of an invoice to the customer, completely or in part. */
export async function refund(invoice: Stripe.Invoice, amount?: number) {
  const [payment] = invoice.payments!.data;
  await stripe.refunds.create({
    payment_intent: payment!.payment.payment_intent as string,
    ...(amount ? { amount } : {}),
  });
}

/** The verified owner of a new organization, with the Billing calls that the owner can make. */
export async function billingOwner(request: APIRequestContext, endpoints: Endpoints) {
  const session = await memberSession(request, endpoints);
  const database = endpoints.databases.business;
  const org = decodeGlobalIdByType(session.organizationId, GlobalIdEntity.Organization);
  organizations.push(org);

  async function call<T>(document: string, variables: Record<string, unknown> = {}) {
    const { body } = await graphqlResponse<Record<string, T>, Record<string, unknown>>(
      request,
      endpoints.gateway,
      document,
      variables,
      session.headers,
    );
    const [error] = body?.errors ?? [];
    if (error) {
      throw new Error(error.message);
    }
    return Object.values(body!.data!)[0]!;
  }

  const account = () => call<Account>(operations.account);
  const projectLimit = async () =>
    (await call<{ key: string; limit: number }[]>(operations.capacity)).find(
      (row) => row.key === "iam.projects",
    )?.limit;

  /** Give the organization a customer of Stripe, optionally on a test clock. */
  async function connect({ clock, email = session.user.email }: Connection = {}) {
    const time = clock
      ? await stripe.testHelpers.testClocks.create({
          frozen_time: Math.floor(clock / 1000),
          name: "zaytra-e2e",
        })
      : null;
    if (time) {
      clocks.push(time.id);
    }
    const { id } = await stripe.customers.create({
      email,
      ...(time ? { test_clock: time.id } : {}),
    });
    const binding = await query(
      database,
      `INSERT INTO billing.accounts(scope,org,binding,customer,billing_email)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (scope,org) DO UPDATE SET customer=$4,billing_email=$5 RETURNING customer`,
      [scope(), org, key(scope(), org), id, email],
    );
    expect(binding).toHaveLength(1);
    const invoices = async () => (await stripe.invoices.list({ customer: id })).data;
    const payWith = async (method: string) => {
      const attached = await stripe.paymentMethods.attach(method, { customer: id });
      await stripe.customers.update(id, {
        invoice_settings: { default_payment_method: attached.id },
      });
      return attached.id;
    };
    return {
      id,
      invoices,
      payWith,
      /** Save a bank account that is debited some time after the payment has started. */
      async payWithBank(iban: string) {
        const setup = await stripe.setupIntents.create({
          customer: id,
          confirm: true,
          payment_method_types: ["sepa_debit"],
          payment_method_data: {
            type: "sepa_debit",
            sepa_debit: { iban },
            billing_details: { name: "Test Owner", email: "owner@example.test" },
          },
          mandate_data: {
            customer_acceptance: {
              type: "online",
              online: { ip_address: "192.0.2.1", user_agent: "zaytra-e2e" },
            },
          },
        });
        await stripe.customers.update(id, {
          invoice_settings: { default_payment_method: setup.payment_method as string },
        });
      },
      /** Buy a one-time price, as a finished checkout does. */
      async buy(price: string) {
        const card = await payWith("pm_card_visa");
        const draft = await stripe.invoices.create({
          customer: id,
          currency: "usd",
          auto_advance: false,
        });
        await stripe.invoiceItems.create({ customer: id, invoice: draft.id, pricing: { price } });
        return stripe.invoices.pay(draft.id!, { payment_method: card, expand: ["payments"] });
      },
      /** Pay the open invoice with a card that works, as the owner does on the page of Stripe. */
      async payOpenInvoice() {
        const card = await payWith("pm_card_visa");
        const open = (await invoices()).filter(({ status }) => status === "open");
        expect(open).toHaveLength(1);
        await stripe.invoices.pay(open[0]!.id!, { payment_method: card });
      },
      /** Move the test clock of the customer forward. */
      async advance(moment: number) {
        await stripe.testHelpers.testClocks.advance(time!.id, {
          frozen_time: Math.floor(moment / 1000),
        });
        await expect
          .poll(async () => (await stripe.testHelpers.testClocks.retrieve(time!.id)).status, {
            timeout: 90_000,
            intervals: [2000],
          })
          .toBe("ready");
      },
    };
  }

  return {
    ...session,
    credentials: session.account,
    org,
    account,
    projectLimit,
    checkout: (
      price: string,
      options: { quantity?: number; requestId?: string; returnTo?: string } = {},
    ) =>
      call<{ checkoutId: string; url: string }>(operations.checkout, {
        price,
        requestId: randomUUID(),
        orgName: session.project.name,
        ...options,
      }),
    pendingCheckout: () =>
      call<{ price: string; session: { checkoutId: string } } | null>(operations.pending),
    changePlan: (price: string | null, requestId: string = randomUUID()) =>
      call<{ status: string; effectiveAt: string | null; url: string | null }>(operations.change, {
        price,
        requestId,
      }),
    keepPlan: () => call<boolean>(operations.keep, { requestId: randomUUID() }),
    debts: () => call<{ id: string; amount: string; url: string }[]>(operations.debts),
    invoice: (id: string) => call<string>(operations.invoice, { id }),
    refresh: () => call<boolean>(operations.refresh),

    /** Set the number of seats that the product reports for this organization. */
    async paidSeats(quantity: number) {
      const response = await request.post(`${endpoints.proxy}/__test/actions/fault`, {
        data: {
          action: "test.paidSeats",
          projectId: org,
          mode: "RETURN",
          result: { quantity },
          match: { path: "organizationId", includes: org },
        },
      });
      expect(response.ok(), await response.text()).toBe(true);
    },

    /** Wait until the webhooks have been processed and the limits of the plan apply. */
    async expectPlan(price: string | null, projects: number) {
      await expect
        .poll(
          async () => ({
            prices: (await account()).subscriptions
              .filter((sub) => sub.status !== "canceled")
              .flatMap((sub) => sub.prices),
            projects: await projectLimit(),
          }),
          { timeout: 60_000, intervals: [500, 1000, 2000] },
        )
        .toEqual({ prices: price ? [price] : [], projects });
    },

    /** Refresh the account as the owner does, and wait for the result. */
    async synchronize() {
      const { syncedAt } = await account();
      // Billing combines the manual refreshes of half a minute.
      await expect
        .poll(
          async () => {
            await call<boolean>(operations.refresh);
            return (await account()).syncedAt;
          },
          { timeout: 90_000, intervals: [2000] },
        )
        .not.toBe(syncedAt);
    },

    connect,

    /**
     * Pay for a subscription without the hosted page. With `renewsAt` the customer lives on a test
     * clock ten days in the past, so Stripe can renew the subscription at a moment close to now.
     */
    async subscribe(price: string, quantity: number, { renewsAt }: { renewsAt?: number } = {}) {
      const customer = await connect(
        renewsAt ? { clock: Date.now() - 10 * 24 * 60 * 60 * 1000 } : {},
      );
      await customer.payWith("pm_card_visa");
      const sub = await stripe.subscriptions.create({
        customer: customer.id,
        items: [{ price, quantity }],
        ...(renewsAt ? { billing_cycle_anchor: Math.floor(renewsAt / 1000) } : {}),
      });
      expect(sub.status).toBe("active");
      return {
        ...customer,
        customer: customer.id,
        id: sub.id,
        live: () => stripe.subscriptions.retrieve(sub.id),
        /** Move past the renewal and past the hour that Stripe keeps an invoice open. */
        renew: () => customer.advance(renewsAt! + 2 * 60 * 60 * 1000),
      };
    },
  };
}

function scope() {
  return namespace({
    instance: "e2e",
    provider: "stripe",
    environment: "sandbox",
    account: process.env.BILLING_ACCOUNT!,
  } as Parameters<typeof namespace>[0]);
}

export function sleepUntil(moment: number) {
  return new Promise((accept) => setTimeout(accept, Math.max(0, moment - Date.now())));
}
