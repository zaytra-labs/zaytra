import assert from "node:assert/strict";
import { test } from "node:test";
import { stripeProvider } from "../src/providers/stripe.js";
import { paddleProvider } from "../src/providers/paddle.js";
import { evaluate, creditReviews } from "../src/domain.js";
import { paddlePlan } from "../src/providers/paddle-sync.js";
import { stripePlan } from "../src/providers/stripe-sync.js";
import { collectHistory } from "../src/providers/history.js";
import { config } from "./fixture.js";

async function* pages(...values: unknown[]) {
  yield* values;
}

const stripePage = (...data: unknown[]) => ({ data, has_more: false });
const paddlePage = (...data: unknown[]) => ({ next: async () => data, hasMore: false });

test("Stripe keeps distinct bindings with the same email, reads every line and resolves refunds", async () => {
  const sdk = {
    customers: {
      list: () => pages({ id: "other", metadata: { zaytraBinding: "other" } }),
      create: async (input: any, options: any) => {
        assert.equal(input.metadata.zaytraBinding, options.idempotencyKey);
        return { id: "mine" };
      },
    },
    subscriptions: {
      list: () =>
        stripePage({
          id: "s",
          items: { has_more: true, data: [] },
          status: "active",
          cancel_at_period_end: true,
        }),
    },
    subscriptionItems: {
      list: () => stripePage({ price: { id: "pro" }, current_period_end: 100 }),
    },
    invoices: {
      list: () =>
        stripePage(
          {
            id: "inv",
            created: 10,
            status: "paid",
            lines: { data: [], has_more: true },
            currency: "usd",
            amount_paid: 100,
            status_transitions: { paid_at: 50 },
          },
          { status: "open", due_date: 1, amount_remaining: 10 },
        ),
      listLineItems: () =>
        stripePage({ id: "l1", quantity: 2, pricing: { price_details: { price: "credits" } } }),
    },
    invoicePayments: { list: () => stripePage({ payment: { payment_intent: "intent" } }) },
    refunds: { list: () => stripePage({ id: "r", status: "succeeded", amount: 100 }) },
    checkout: {
      sessions: {
        create: async (input: any) => {
          assert.deepEqual(input.invoice_creation, { enabled: true });
          assert.deepEqual(input.automatic_tax, { enabled: true });
          assert.equal(input.allow_promotion_codes, true);
          assert.deepEqual(input.customer_update, { address: "auto" });
          assert.equal(input.success_url, config.returnUrl + "?billing=success");
          assert.equal(input.cancel_url, config.returnUrl + "?billing=canceled");
          assert.equal(input.client_reference_id, "key");
          return { id: "cs_test_checkout", url: "https://example.test/checkout" };
        },
      },
    },
    billingPortal: { sessions: { create: async () => ({ url: "https://example.test/manage" }) } },
  };
  const provider = stripeProvider(config, "sk_test_fixture", "secret", sdk as never);
  assert.equal(await provider.customer("mine", "owner@example.test"), "mine");
  assert.deepEqual(await provider.checkout("mine", config.plans[1]!, "key", config.returnUrl), {
    url: "https://example.test/checkout",
    checkoutId: "cs_test_checkout",
  });
  assert.equal(await provider.portal("mine", config.returnUrl), "https://example.test/manage");
  const history = await collectHistory(stripePlan, (page) => provider.readPage("mine", page));
  const state = evaluate(config, history);
  assert.equal(state.hold, true);
  assert.equal(state.profile, "v2");
  assert.deepEqual(state.grants, [{ purchase: "inv", line: "l1", credits: "20" }]);
  assert.deepEqual(state.fullRefunds, ["inv"]);
});

test("Paddle rejects unrelated customers, reuses an open transaction and ignores payment method changes", async () => {
  const sdk = {
    customers: {
      list: () => ({
        next: async () => [
          { id: "other", status: "active", customData: { zaytraBinding: "other" } },
        ],
      }),
    },
    subscriptions: {
      list: () =>
        paddlePage({
          id: "sub",
          customerId: "mine",
          status: "trialing",
          items: [{ recurring: true, status: "trialing", price: { id: "pro" } }],
        }),
    },
    transactions: {
      list: ({ status }: { status?: string[] }) =>
        status
          ? paddlePage(
              { origin: "subscription_payment_method_change", status: "completed" },
              {
                id: "txn",
                status: "completed",
                customerId: "mine",
                currencyCode: "USD",
                createdAt: "2026-01-01T00:00:00.123456Z",
                billedAt: "2026-01-02T00:00:00Z",
                payments: [
                  { status: "captured", capturedAt: "2026-01-06T09:00:00Z" },
                  { status: "error", capturedAt: null },
                  { status: "captured", capturedAt: "2026-01-03T08:00:00Z" },
                ],
                details: {
                  totals: { total: "100", credit: "0", grandTotal: "100" },
                  lineItems: [{ id: "i", priceId: "credits", quantity: 1 }],
                },
              },
            )
          : pages({
              id: "open",
              customerId: "mine",
              status: "ready",
              customData: { zaytraCheckout: "key" },
            }),
    },
    adjustments: {
      list: () => paddlePage({ id: "r", transactionId: "txn", totals: { total: "100" } }),
    },
    customerPortalSessions: {
      create: async () => ({ urls: { general: { overview: "https://example.test/manage" } } }),
    },
  };
  const provider = paddleProvider(
    { ...config, provider: "paddle" },
    "fixture",
    "secret",
    "test_fixture",
    sdk as never,
  );
  await assert.rejects(provider.customer("mine", "owner@example.test"));
  assert.deepEqual(await provider.checkout("mine", config.plans[1]!, "key", { kind: "recover" }), {
    checkoutId: "open",
    transactionId: "open",
    sandbox: true,
    clientToken: "test_fixture",
  });
  assert.equal(await provider.portal("mine", config.returnUrl), "https://example.test/manage");
  const snapshot = await collectHistory(paddlePlan, (page) => provider.readPage("mine", page));
  assert.equal(snapshot.purchases.length, 1);
  assert.equal(snapshot.purchases[0]?.paidAt, "2026-01-06T09:00:00.000000Z");
  assert.equal(evaluate(config, snapshot).profile, "v2");
  assert.deepEqual(evaluate(config, snapshot).fullRefunds, ["txn"]);
});

test("Paddle grants packs paid from customer balance and compares refunds to the full price", async () => {
  const purchase = (id: string, credit: string, grandTotal: string) => ({
    id,
    status: "completed",
    customerId: "customer",
    payments: [],
    currencyCode: "USD",
    createdAt: "2026-01-01T00:00:00.123456Z",
    details: {
      totals: { total: "100", credit, grandTotal },
      lineItems: [{ id: "line", priceId: "credits", quantity: 1 }],
    },
  });
  const sdk = {
    subscriptions: { list: () => paddlePage() },
    transactions: {
      list: () => paddlePage(purchase("balance", "100", "0"), purchase("mixed", "40", "60")),
    },
    adjustments: {
      list: () => paddlePage({ id: "refund", transactionId: "mixed", totals: { total: "60" } }),
    },
  };
  const paddle = { ...config, provider: "paddle" as const };
  const provider = paddleProvider(paddle, "fixture", "secret", "test_fixture", sdk as never);
  const history = await collectHistory(paddlePlan, (page) => provider.readPage("customer", page));
  assert.equal(history.purchases[0]?.paidAt, null);
  const state = evaluate(paddle, history);
  assert.deepEqual(state.grants, [
    { purchase: "balance", line: "line", credits: "10" },
    { purchase: "mixed", line: "line", credits: "10" },
  ]);
  assert.deepEqual(creditReviews(state.purchaseReviews), ["partial-refund:mixed"]);
  assert.deepEqual(state.fullRefunds, []);
});

test("SC-h8d2 one Stripe adapter isolates concurrent checkout and portal return URLs", async () => {
  const calls: unknown[] = [];
  const sdk = {
    checkout: {
      sessions: {
        create: async (args: any, options: any) => {
          await Promise.resolve();
          assert.equal(args.mode, "subscription");
          assert.equal(args.invoice_creation, undefined);
          assert.deepEqual(args.line_items, [{ price: "pro", quantity: 1 }]);
          assert.equal(
            args.success_url,
            "https://example.test/" + args.customer + "?billing=success",
          );
          calls.push([
            args.customer,
            args.cancel_url,
            args.client_reference_id,
            options.idempotencyKey,
          ]);
          return { id: "session", url: "https://example.test/checkout" };
        },
      },
    },
    billingPortal: {
      sessions: {
        create: async (args: { customer: string; return_url: string }) => {
          assert.equal(args.return_url, "https://example.test/" + args.customer);
          return { url: "https://example.test/manage" };
        },
      },
    },
  };
  const provider = stripeProvider(config, "sk_test_fixture", "secret", sdk as never);
  const run = (name: string) => {
    const url = "https://example.test/" + name;
    return Promise.all([
      provider.checkout(name, config.plans[0]!, name, url),
      provider.portal(name, url),
    ]);
  };
  await Promise.all([run("first"), run("second")]);
  assert.deepEqual(
    calls,
    ["first", "second"].map((n) => [n, "https://example.test/" + n + "?billing=canceled", n, n]),
  );
});

test("Paddle adapter creates a Paddle transaction for the bound customer with a recoverable reference", async () => {
  const sdk = {
    customers: {
      list: () => ({ next: async () => [] }),
      create: async (input: any) => {
        assert.deepEqual(input, {
          email: "owner@example.test",
          customData: { zaytraBinding: "binding" },
        });
        return { id: "customer" };
      },
    },
    transactions: {
      list: () => pages(),
      create: async (input: any) => {
        assert.deepEqual(input, {
          customerId: "customer",
          items: [{ priceId: "credits", quantity: 1 }],
          customData: { userId: "customer", zaytraCheckout: "key" },
        });
        return { id: "txn" };
      },
    },
  };
  const provider = paddleProvider(
    { ...config, provider: "paddle" },
    "fixture",
    "secret",
    "test_fixture",
    sdk as never,
  );
  const customer = await provider.customer("binding", "owner@example.test");
  assert.deepEqual(await provider.checkout(customer, config.plans[1]!, "key", { kind: "new" }), {
    checkoutId: "txn",
    transactionId: "txn",
    sandbox: true,
    clientToken: "test_fixture",
  });
});

test("Provider webhook dispatch and Zaytra refund notifications share the same intake", async () => {
  const stripe = stripeProvider(config, "sk_test_fixture", "secret", {
    webhooks: {
      constructEvent: (body: Buffer) => ({
        type: body.toString(),
        id: "evt",
        livemode: false,
        data: { object: { customer: "customer" } },
      }),
    },
  } as never);
  for (const type of ["checkout.session.completed", "invoice.voided", "charge.refunded"]) {
    assert.deepEqual(
      (await stripe.verify(Buffer.from(type), { "stripe-signature": "signature" })).event,
      {
        id: "evt",
        type,
        customer: "customer",
      },
    );
  }
  assert.deepEqual(
    await stripe.verify(Buffer.from("ignored"), { "stripe-signature": "signature" }),
    {
      status: 204,
      event: null,
    },
  );
  const paddle = paddleProvider(
    { ...config, provider: "paddle" },
    "fixture",
    "secret",
    "test_fixture",
    {
      webhooks: {
        unmarshal: async (type: string) => ({
          eventType: type,
          eventId: "evt",
          data: {
            id: type.startsWith("transaction.") ? "txn" : "adj",
            transactionId: "txn",
            customData: { zaytraCheckout: "checkout" },
            customerId: "customer",
            items: [{ price: { id: "credits" } }],
            createdAt: "2026-01-01T00:00:00.123456Z",
          },
        }),
      },
    } as never,
  );
  for (const type of ["transaction.completed", "adjustment.updated", "transaction.past_due"]) {
    assert.deepEqual(
      (await paddle.verify(Buffer.from(type), { "paddle-signature": "signature" })).event,
      {
        id: "evt",
        type,
        customer: "customer",
        transactionId: "txn",
        change: { kind: "purchase", id: "txn" },
        checkoutKey: "checkout",
      },
    );
  }
  assert.deepEqual(
    await paddle.verify(Buffer.from("ignored"), { "paddle-signature": "signature" }),
    {
      status: 200,
      event: null,
    },
  );
});

test("SC-d3p8 prices and payment confirmation use the issued customer and checkout", async () => {
  const stripe = stripeProvider(config, "sk_test_fixture", "secret", {
    prices: {
      retrieve: async () => ({
        active: true,
        unit_amount: 1999,
        billing_scheme: "per_unit",
        currency: "usd",
        recurring: { interval: "month", interval_count: 1, usage_type: "licensed" },
      }),
    },
    checkout: {
      sessions: {
        retrieve: async (id: string) => ({
          customer: "buyer",
          client_reference_id: "key",
          status: "complete",
          payment_status: id === "paid" ? "paid" : "unpaid",
        }),
      },
    },
  } as never);
  assert.deepEqual(await stripe.quote(config.plans[0]!), {
    amount: "1999",
    currency: "USD",
    interval: "month",
    frequency: 1,
  });
  assert.equal(await stripe.quote(config.plans[1]!), null);
  const paddle = paddleProvider(
    { ...config, provider: "paddle" },
    "fixture",
    "secret",
    "test_fixture",
    {
      prices: {
        get: async () => ({
          status: "active",
          billingCycle: null,
          unitPrice: { amount: "999", currencyCode: "USD" },
        }),
      },
      transactions: {
        get: async (id: string) => ({
          customerId: "buyer",
          customData: { zaytraCheckout: "key" },
          status: id === "paid" ? "completed" : "ready",
        }),
      },
    } as never,
  );
  assert.deepEqual(await paddle.quote(config.plans[1]!), {
    amount: "999",
    currency: "USD",
    interval: null,
    frequency: null,
  });
  assert.equal(await paddle.quote(config.plans[0]!), null);
  for (const provider of [stripe, paddle]) {
    assert.equal(await provider.checkoutStatus("buyer", "paid", "key"), "SUCCESS");
    assert.equal(await provider.checkoutStatus("buyer", "pending", "key"), "PENDING");
    await assert.rejects(provider.checkoutStatus("other", "paid", "key"), /Unknown checkout/);
    await assert.rejects(provider.checkoutStatus("buyer", "paid", "other"), /Unknown checkout/);
  }
});
