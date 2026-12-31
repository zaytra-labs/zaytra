import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluate, creditReviews } from "../src/domain.js";
import { decide } from "../src/platform.js";
import { stripeProvider } from "../src/providers/stripe.js";
import { paddleProvider } from "../src/providers/paddle.js";
import { paddlePlan } from "../src/providers/paddle-sync.js";
import { stripePlan } from "../src/providers/stripe-sync.js";
import { collectHistory } from "../src/providers/history.js";
import { config, current, paid } from "./fixture.js";

const page = (...data: unknown[]) => ({ data, has_more: false });
const collection = (...rows: unknown[]) => ({ next: async () => rows, hasMore: false });

test("SC-z3k8 Stripe routine sync skips settled history and coalesces invoice notifications", async () => {
  const calls: string[] = [];
  const invoice = (id: string) => ({
    id,
    customer: "buyer",
    status: "paid",
    created: 1,
    status_transitions: { paid_at: 2 },
    amount_paid: 1200,
    currency: "usd",
    lines: page({ id: "line", pricing: { price_details: { price: "credits" } } }),
    payments: page({ status: "paid", payment: { payment_intent: "pi_" + id } }),
  });
  const stripe = stripeProvider(config, "sk_test_fixture", "secret", {
    webhooks: {
      constructEvent: () => ({
        type: "charge.refunded",
        livemode: false,
        id: "e",
        data: { object: { customer: "buyer", payment_intent: "pi_old" } },
      }),
    },
    invoices: {
      list: ({ status }: { status?: string }) => {
        calls.push(status ?? "all");
        return status === "open"
          ? page()
          : page(...Array.from({ length: 24 }, (_, i) => invoice(String(i))));
      },
      retrieve: (id: string) => {
        calls.push(id);
        return invoice(id);
      },
    },
    invoicePayments: {
      list: ({ payment }: { payment: { payment_intent: string } }) => {
        calls.push(payment.payment_intent);
        return page({ invoice: "old" });
      },
    },
    subscriptions: {
      list: () => {
        calls.push("subscriptions");
        return page();
      },
    },
    refunds: {
      list: ({ payment_intent }: { payment_intent: string }) => {
        calls.push("refunds");
        return payment_intent === "pi_old"
          ? page({ id: "r", amount: 1200, status: "succeeded" })
          : page();
      },
    },
  } as never);
  const read = (r: Parameters<typeof stripe.readPage>[1]) => stripe.readPage("buyer", r);
  await collectHistory(stripePlan, read);
  assert.equal(calls.length, 26);
  calls.length = 0;
  await collectHistory(stripePlan, read, [], [{ kind: "state" }]);
  assert.deepEqual(calls, ["open", "subscriptions"]);
  calls.length = 0;
  await collectHistory(
    stripePlan,
    read,
    [],
    [
      { kind: "purchase", id: "new" },
      { kind: "purchase", id: "new" },
    ],
  );
  assert.deepEqual(calls, ["open", "new", "refunds", "subscriptions"]);
  calls.length = 0;
  const { event } = await stripe.verify(Buffer.from("fixture"), {
    "stripe-signature": "signature",
  });
  const late = await collectHistory(stripePlan, read, [], [event!.change!]);
  assert.deepEqual(evaluate(config, late).fullRefunds, ["old"]);
  assert.deepEqual(calls, ["open", "pi_old", "old", "refunds", "subscriptions"]);
});

test("SC-w9r2 Paddle reads adjustments only for affected completed transactions", async () => {
  const calls: string[] = [];
  const paddle = paddleProvider(
    { ...config, provider: "paddle" },
    "fixture",
    "secret",
    "test_fixture",
    {
      transactions: {
        list: ({ status, id }: { status?: string[]; id?: string[] }) => {
          if (status) {
            assert.deepEqual(status, ["past_due"]);
            return collection();
          }
          assert.deepEqual(id, ["txn"]);
          calls.push("txn");
          return collection({
            id: "txn",
            status: "completed",
            customerId: "buyer",
            createdAt: "2026-01-01T00:00:00.123456Z",
            currencyCode: "USD",
            payments: [],
            details: {
              totals: { total: "1200" },
              lineItems: [{ id: "l", priceId: "credits", quantity: 1 }],
            },
          });
        },
      },
      adjustments: {
        list: ({ transactionId }: { transactionId: string[] }) => {
          assert.deepEqual(transactionId, ["txn"]);
          calls.push("refund");
          return collection({ transactionId: "txn", id: "r", totals: { total: "1200" } });
        },
      },
      subscriptions: { list: () => collection() },
    } as never,
  );
  const result = await collectHistory(
    paddlePlan,
    (r) => paddle.readPage("buyer", r),
    ["txn"],
    [{ kind: "purchase", id: "txn" }],
  );
  assert.deepEqual(calls, ["txn", "refund"]);
  assert.deepEqual(evaluate(config, result).fullRefunds, ["txn"]);
});

test("SC-p7x3 a separate contact provisions a second account and new checkout skips history", async () => {
  let scans = 0,
    creates = 0;
  const paddle = paddleProvider(
    { ...config, provider: "paddle" },
    "fixture",
    "secret",
    "test_fixture",
    {
      customers: {
        list: ({ email }: { email: string[] }) =>
          email[0] === "owner@example.test"
            ? collection({ id: "a", status: "active", customData: { zaytraBinding: "one" } })
            : collection(),
        create: ({ email }: { email: string }) => {
          assert.equal(email, "finance@example.test");
          return { id: "b" };
        },
      },
      transactions: {
        list: async function* () {
          scans++;
          yield {
            id: "tx",
            customerId: "b",
            customData: { zaytraCheckout: "key" },
            status: "ready",
          };
        },
        create: () => {
          creates++;
          return { id: "tx" };
        },
      },
    } as never,
  );
  await assert.rejects(paddle.customer("two", "owner@example.test"), /already in use/);
  assert.equal(await paddle.customer("two", "finance@example.test"), "b");
  const session = await paddle.checkout("b", config.plans[1]!, "key", { kind: "new" });
  assert.equal(scans, 0);
  assert.deepEqual(
    await paddle.checkout("b", config.plans[1]!, "key", { kind: "recover" }),
    session,
  );
  assert.equal(scans, 1);
  await assert.rejects(
    paddle.checkout("b", config.plans[1]!, "unknown", { kind: "recover" }),
    /unconfirmed/,
  );
  assert.equal(creates, 1);
});

test("SC-k7y2 a credit dispute does not suppress debt enforcement or release", () => {
  const data = paid();
  data.purchases[0]!.refunds = [{ id: "r", amount: "10" }];
  const first = evaluate(config, data);
  const changes = { ...data, purchases: [], overdue: true };
  const second = evaluate(config, changes, first.purchaseReviews);
  assert.deepEqual(creditReviews(second.purchaseReviews), ["partial-refund:inv1"]);
  assert.equal(decide(config, "a", "1", second, current)?.command.name, "iam.setHold");
  const clear = evaluate(
    config,
    { ...changes, overdue: false, subscriptions: [] },
    first.purchaseReviews,
  );
  assert.equal(
    decide(config, "a", "2", clear, { ...current, billingHold: true })?.command.name,
    "iam.clearHold",
  );
  data.purchases[0]!.lines[0]!.price = "pro";
  const subscription = evaluate(config, { ...data, overdue: true });
  assert.equal(decide(config, "a", "3", subscription, current), null);
});
