import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluate } from "../src/domain.js";
import { paddlePlan } from "../src/providers/paddle-sync.js";
import { stripePlan } from "../src/providers/stripe-sync.js";
import { collectHistory, type HistoryPage, type HistoryRequest } from "../src/providers/history.js";
import { reconcileOwnership } from "../src/ownership.js";
import { paddleProvider } from "../src/providers/paddle.js";
import { stripeProvider } from "../src/providers/stripe.js";
import { config, paid } from "./fixture.js";

const page = (data: unknown[], has_more = false) => ({ data, has_more });
const subscription = (id: string, status: string) => ({
  id,
  status,
  cancel_at_period_end: false,
  items: page([{ price: { id: "pro" }, current_period_end: 100 }]),
});

test("SC-b9t6 pending first payments are independent from a delinquent renewal", async () => {
  for (const [status, due, hold] of [
    ["active", null, false],
    ["active", 1, true],
    ["past_due", null, true],
    ["unpaid", null, true],
  ] as const) {
    const sdk = {
      subscriptions: {
        list: () => page([subscription("new", "incomplete"), subscription("existing", status)]),
      },
      invoices: {
        list: () =>
          page([
            {
              id: "first",
              status: "open",
              collection_method: "charge_automatically",
              billing_reason: "subscription_create",
              attempt_count: 1,
              due_date: null,
              amount_remaining: 100,
            },
            { id: "manual", status: "open", due_date: due, amount_remaining: 10 },
          ]),
      },
    };
    const stripe = stripeProvider(config, "sk_test_fixture", "secret", sdk as never);
    const data = await collectHistory(stripePlan, (r) => stripe.readPage("customer", r));
    const result = evaluate(config, data);
    assert.equal(result.hold, hold);
    if (status === "active") {
      assert.equal(result.profile, "v2");
    }
  }
});

test("SC-z3k8 replay reuses completed pages and accounts for a late refund on the last page", async () => {
  const invoice = (id: string) => ({
    id,
    status: "paid",
    amount_paid: 100,
    created: 1,
    status_transitions: { paid_at: 10 },
    currency: "usd",
    lines: page([{ id: "l-" + id, quantity: 1, pricing: { price_details: { price: "credits" } } }]),
    payments: page([{ status: "paid", payment: { payment_intent: "pi-" + id } }]),
  });
  let firstPageReads = 0;
  let interrupted = false;
  const sdk = {
    invoices: {
      list: ({ starting_after }: { starting_after?: string }) => {
        if (starting_after) {
          assert.equal(starting_after, "new-99");
          return page([invoice("old")]);
        }
        firstPageReads++;
        return page(
          Array.from({ length: 100 }, (_, i) => invoice("new-" + i)),
          true,
        );
      },
    },
    refunds: {
      list: (args: { starting_after?: string; payment_intent: string }) => {
        if (args.payment_intent !== "pi-old") {
          return page([]);
        }
        if (!args.starting_after) {
          return page([{ id: "partial", status: "succeeded", amount: 40 }], true);
        }
        assert.equal(args.starting_after, "partial");
        if (!interrupted) {
          interrupted = true;
          throw Error("Worker interrupted");
        }
        return page([{ id: "remainder", status: "succeeded", amount: 60 }]);
      },
    },
    subscriptions: { list: () => page([subscription("pro", "active")]) },
  };
  const stripe = stripeProvider(config, "sk_test_fixture", "secret", sdk as never);
  // Model the completed DBOS step results. This fixture does not start a DBOS runtime.
  const checkpoints = new Map<string, HistoryPage>();
  const read = async (request: HistoryRequest) => {
    const key = JSON.stringify(request);
    const saved = checkpoints.get(key);
    if (saved) {
      return saved;
    }
    const result = await stripe.readPage("customer", request);
    checkpoints.set(key, result);
    return result;
  };
  await assert.rejects(collectHistory(stripePlan, read), /interrupted/);
  const data = await collectHistory(stripePlan, read);
  const result = evaluate(config, data);
  assert.equal(firstPageReads, 1);
  assert.equal(result.grants.length, 101);
  assert.deepEqual(result.fullRefunds, ["old"]);
  assert.deepEqual(result.review, []);
  assert.equal(result.profile, "v2");
  assert.deepEqual(await collectHistory(stripePlan, read), data);
});

test("SC-v4q8 missing Paddle notification is recovered by the original transaction ID", async () => {
  const collection = (...data: unknown[]) => ({ next: async () => data, hasMore: false });
  const sdk = {
    transactions: {
      list: ({ id, customerId }: { id?: string[]; customerId?: string[] }) => {
        if (!id) {
          assert.deepEqual(customerId, ["original"]);
          return collection();
        }
        assert.equal(customerId, undefined);
        assert.deepEqual(id, ["inv1"]);
        return collection({ id: "inv1", customerId: "unbound", status: "completed" });
      },
    },
    subscriptions: { list: () => collection() },
    adjustments: { list: () => collection() },
  };
  const paddle = paddleProvider(
    { ...config, provider: "paddle" },
    "fixture",
    "secret",
    "test_fixture",
    sdk as never,
  );
  const history = await collectHistory(paddlePlan, (r) => paddle.readPage("original", r), ["inv1"]);
  const links = [{ id: "inv1", key: "key", customer: "original", closed: false, mismatch: false }];
  const result = reconcileOwnership("original", history, links);
  assert.equal(result.mismatch, true);
  assert.deepEqual(result.conflicts, ["inv1"]);
  assert.deepEqual(result.snapshot.purchases, []);

  const other = reconcileOwnership(
    "other",
    {
      ...paid(),
      references: [
        { transactionId: "inv1", customer: "other", settlement: "paid" as const },
        { subscriptionId: "s1", checkoutKey: "key", customer: "other" },
      ],
    },
    links,
  );
  assert.equal(other.mismatch, true);
  assert.deepEqual(other.snapshot.purchases, []);
  assert.deepEqual(other.snapshot.subscriptions, []);
});
