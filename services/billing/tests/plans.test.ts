import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
import assert from "node:assert/strict";
import { test } from "node:test";
import { startCheckout } from "../src/application/checkout.js";
import { exclusive } from "../src/application/exclusive.js";
import { changePlan, keepPlan } from "../src/application/plan-change.js";
import { reconcile } from "../src/application/reconciliation.js";
import {
  keepPaidPlan,
  scheduledChange,
  settle,
  type PlanChange,
} from "../src/application/scheduled.js";
import { syncSeats } from "../src/application/seats.js";
import { createBilling, type Billing } from "../src/billing.js";
import { settings } from "../src/domain.js";
import type { LiveSubscription, Repriced, Units } from "../src/providers/contract.js";
import { paddleSubscriptions } from "../src/providers/paddle-subscriptions.js";
import { stripeReader } from "../src/providers/stripe-sync.js";
import { stripeSubscriptions } from "../src/providers/stripe-subscriptions.js";
import { paddleProvider } from "../src/providers/paddle.js";
import { stripeProvider } from "../src/providers/stripe.js";
import type { Account } from "../src/store.js";
import { config, current, orgId, paid, policy } from "./fixture.js";

const now = Date.parse("2026-01-10T00:00:00Z");
const end = "2026-02-01T00:00:00.000Z";
const plan = (price: string, priority: number) => ({
  kind: "subscription" as const,
  label: price,
  price,
  priority,
  profileCode: price,
  perSeat: true,
});
const catalog = settings.parse({
  ...config,
  quantityAction: "members.billableSeats",
  plans: [plan("basic", 1), plan("business", 2), config.plans[1]],
});
const target = { org: orgId, customer: "buyer" };
const guard = async () => {};

function integration(price: string, seats = 3) {
  const calls: unknown[][] = [];
  const sub: LiveSubscription = {
    id: "sub",
    status: "active",
    endsAt: end,
    cancelAtEnd: false,
    pendingUpdate: false,
    items: [{ id: "item", price, quantity: 3, currency: "USD", interval: "month", frequency: 1 }],
  };
  const provider = {
    renewalLockMs: 0,
    subscriptions: async () => [structuredClone(sub)],
    quote: async () => ({ amount: "1200", currency: "USD", interval: "month", frequency: 1 }),
    async reprice(id: string, items: Units[], timing: string, key: string): Promise<Repriced> {
      calls.push([id, items, timing, key]);
      sub.items[0]!.price = items[0]!.price;
      sub.items[0]!.quantity = items[0]!.quantity;
      return { status: "APPLIED", url: null };
    },
    invoice: async (customer: string, id: string) => "https://example.test/" + customer + "/" + id,
    async cancelAtEnd(_id: string, cancel: boolean) {
      sub.cancelAtEnd = cancel;
    },
  };
  let change: PlanChange | null = null;
  const repo = {
    account: async () => ({ plan_change: change }),
    async planChange(_org: string, next: PlanChange | null) {
      change = next;
    },
  };
  const b = { config: catalog, provider, quantity: async () => seats } as unknown as Billing;
  return { b, repo, sub, calls, provider, saved: () => change };
}

test("SC-t7c2 an upgrade charges now and a repeated request does not charge again", async () => {
  const { b, repo, calls, saved } = integration("basic", 5);
  const run = () => changePlan(b, repo, target, "business", "key", guard, now);
  assert.deepEqual(await run(), { status: "APPLIED", effectiveAt: null, url: null });
  assert.equal((await run()).status, "APPLIED");
  assert.deepEqual(calls, [
    ["sub", [{ id: "item", price: "business", quantity: 3, changed: true }], "now", "key"],
  ]);
  assert.equal(saved(), null);
});

test("SC-t7c2 an unpaid upgrade leaves the current plan", async () => {
  for (const result of [
    { status: "PENDING", url: "https://example.test/invoice" },
    { status: "FAILED", url: null },
  ] as const) {
    const { b, repo, sub, provider, saved } = integration("basic");
    provider.reprice = async () => result;
    assert.deepEqual(await changePlan(b, repo, target, "business", "key", guard, now), {
      ...result,
      effectiveAt: null,
    });
    assert.equal(sub.items[0]!.price, "basic");
    assert.equal(saved(), null);
  }
});

test("SC-t7c2 a downgrade keeps the paid plan until renewal and can be removed", async () => {
  const { b, repo, sub, calls, saved } = integration("business");
  const run = (price: string | null) => changePlan(b, repo, target, price, "key", guard, now);
  const scheduled = { status: "SCHEDULED", effectiveAt: end, url: null };
  assert.deepEqual(await run("basic"), scheduled);
  assert.deepEqual(await run("basic"), scheduled);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]![2], "renewal");
  await assert.rejects(run("business"), /PLAN_CHANGE_SCHEDULED/);
  await assert.rejects(run(null), /PLAN_CHANGE_SCHEDULED/);

  const change = saved()!;
  const known = [
    { id: "sub", status: "active" as const, prices: ["basic"], endsAt: end, cancelAtEnd: false },
  ];
  assert.deepEqual(keepPaidPlan(known, change)[0]!.prices, ["business"]);
  assert.deepEqual(scheduledChange(known[0]!, change, now), {
    price: "basic",
    at: end,
    canKeep: true,
  });
  assert.equal(settle(change, known, now), change);
  assert.equal(settle(change, known, now + 11 * 60 * 1000), change);
  assert.equal(settle(change, known, Date.parse(end)), null);
  const stale = [{ ...known[0]!, prices: ["business"] }];
  assert.equal(settle(change, stale, now), change);
  assert.equal(settle(change, stale, now + 11 * 60 * 1000), null);

  assert.equal(await keepPlan(b, repo, target, "keep", guard, now), true);
  assert.equal(sub.items[0]!.price, "business");
  const removed = saved()!;
  // A history read that began before the removal still lists the lower price.
  assert.deepEqual(keepPaidPlan(known, removed)[0]!.prices, ["business"]);
  assert.equal(scheduledChange(known[0]!, removed, now), null);
  assert.equal(settle(removed, known, now + 11 * 60 * 1000, now - 1000), removed);
  assert.equal(settle(removed, stale, now + 11 * 60 * 1000), null);
  assert.equal(await keepPlan(b, repo, target, "keep", guard, now), false);
});

test("SC-t7c2 an upgrade that waits for its payment refuses other changes", async () => {
  const { b, repo, sub, calls, saved } = integration("basic");
  const run = (price: string | null) => changePlan(b, repo, target, price, "other", guard, now);
  sub.pendingUpdate = true;
  sub.unpaidUpgrade = { price: "business", invoice: "inv" };
  // The same upgrade leads to the existing invoice instead of a second one.
  assert.deepEqual(await run("business"), {
    status: "PENDING",
    effectiveAt: null,
    url: "https://example.test/buyer/inv",
  });
  await assert.rejects(run("basic"), /UPGRADE_UNPAID/);
  await assert.rejects(run(null), /UPGRADE_UNPAID/);
  assert.equal(await keepPlan(b, repo, target, "keep", guard, now), false);
  sub.cancelAtEnd = true;
  await assert.rejects(keepPlan(b, repo, target, "keep", guard, now), /UPGRADE_UNPAID/);
  // An update that changes no price has no invoice to show, but it is not replaced either.
  sub.unpaidUpgrade = undefined;
  await assert.rejects(run("business"), /UPGRADE_UNPAID/);
  assert.equal(sub.cancelAtEnd, true);
  assert.deepEqual(calls, []);
  assert.equal(saved(), null);
});

test("SC-t7c2 a downgrade that the provider applies late keeps the paid plan", async () => {
  const { b, repo, sub, provider, saved } = integration("business");
  const run = (price: string | null) => changePlan(b, repo, target, price, "key", guard, now);
  const { reprice } = provider;
  provider.reprice = async () => {
    throw Error("timeout");
  };
  await assert.rejects(run("basic"), /timeout/);
  const failed = saved()!;
  assert.ok(failed.removedAt);
  sub.items[0]!.price = "basic";
  const known = [
    { id: "sub", status: "active" as const, prices: ["basic"], endsAt: end, cancelAtEnd: false },
  ];
  const later = Date.parse(failed.removedAt) + 11 * 60 * 1000;
  const change = { ...failed, at: new Date(later + 1000).toISOString() };
  const restored = settle(change, known, later)!;
  assert.deepEqual(keepPaidPlan(known, restored)[0]!.prices, ["business"]);
  assert.deepEqual(scheduledChange(known[0]!, restored, later), {
    price: "basic",
    at: change.at,
    canKeep: true,
  });
  assert.equal(settle(change, known, later + 1000), null);
  // An earlier removed price can arrive late too.
  const older = settle({ ...change, to: "other", removed: ["basic"] }, known, later)!;
  assert.equal(older.to, "basic");
  assert.deepEqual(older.removed, ["other"]);

  // The owner sees the schedule at once and can remove it.
  await assert.rejects(run(null), /PLAN_CHANGE_SCHEDULED/);
  assert.equal((await run("basic")).status, "SCHEDULED");
  assert.equal(saved()!.removedAt, undefined);
  provider.reprice = reprice;
  assert.equal(await keepPlan(b, repo, target, "keep", guard, now), true);
  assert.equal(sub.items[0]!.price, "business");
});

test("SC-t7c2 ending a subscription is reversible and a refused change leaves no schedule", async () => {
  const { b, repo, sub, provider, saved } = integration("business");
  const run = (price: string | null) => changePlan(b, repo, target, price, "key", guard, now);
  assert.equal((await run(null)).status, "SCHEDULED");
  assert.equal(sub.cancelAtEnd, true);
  await assert.rejects(run("basic"), /PLAN_CHANGE_SCHEDULED/);
  assert.equal(await keepPlan(b, repo, target, "keep", guard, now), true);
  assert.equal(sub.cancelAtEnd, false);
  provider.reprice = async () => {
    throw Error("declined");
  };
  await assert.rejects(run("basic"), /declined/);
  assert.ok(saved()?.removedAt);
  sub.items[0]!.interval = "year";
  await assert.rejects(run("basic"), /PLAN_PERIOD_DIFFERS/);
  sub.status = "past_due";
  await assert.rejects(run("basic"), /PLAN_CHANGE_UNAVAILABLE/);
});

test("SC-t7c2 Stripe keeps an unpaid upgrade pending and Paddle reports a decline", async () => {
  const inputs: any[] = [];
  let method = "card";
  const stripe = stripeSubscriptions({
    subscriptions: {
      retrieve: async () => ({
        collection_method: "charge_automatically",
        default_payment_method: null,
        customer: { invoice_settings: { default_payment_method: { type: method } } },
      }),
      update: async (...args: any[]) => {
        inputs.push(args);
        return {
          pending_update: {},
          latest_invoice: { hosted_invoice_url: "https://example.test/invoice" },
        };
      },
    },
  } as never);
  const units = [{ id: "item", price: "business", quantity: 3, changed: true }];
  const items = [{ id: "item", price: "business", quantity: 3 }];
  assert.deepEqual(await stripe.reprice("sub", units, "now", "key"), {
    status: "PENDING",
    url: "https://example.test/invoice",
  });
  assert.equal(inputs[0][1].proration_behavior, "always_invoice");
  assert.equal(inputs[0][1].payment_behavior, "pending_if_incomplete");
  assert.deepEqual(inputs[0][2], { idempotencyKey: "key" });
  await stripe.reprice("sub", units, "renewal", "key");
  assert.deepEqual(inputs[1], ["sub", { items, proration_behavior: "none" }]);
  // Stripe rejects an archived price, so an unchanged one is not sent again.
  await stripe.reprice("sub", [{ ...units[0]!, changed: false }], "renewal", "key");
  assert.deepEqual(inputs[2][1].items, [{ id: "item", quantity: 3 }]);
  method = "sepa_debit";
  await assert.rejects(stripe.reprice("sub", units, "now", "key"), /PAYMENT_METHOD_UNSUPPORTED/);
  assert.equal(inputs.length, 3);

  const paddle = paddleSubscriptions({
    subscriptions: {
      update: async (_id: string, input: any) => {
        assert.deepEqual(input.items, [{ priceId: "business", quantity: 3 }]);
        throw Object.assign(Error("declined"), { code: "subscription_payment_declined" });
      },
    },
  } as never);
  assert.equal((await paddle.reprice("sub", units, "now", "key")).status, "FAILED");
  await assert.rejects(paddle.reprice("sub", units, "renewal", "key"), /declined/);
});

test("SC-t7c2 reconciliation keeps the price and the invoice of an unpaid upgrade", async () => {
  const item = (price: string) => ({ id: "item", quantity: 1, price: { id: price } });
  const read = async (sub: object) => {
    const rows = {
      id: "sub",
      status: "active",
      cancel_at_period_end: false,
      items: { has_more: false, data: [{ ...item("basic"), current_period_end: 100 }] },
      latest_invoice: "invoice",
      pending_update: null,
      ...sub,
    };
    const list = async () => ({ data: [rows], has_more: false });
    const page = await stripeReader({ subscriptions: { list } } as never)("customer", {
      kind: "subscriptions",
    });
    return page.subscriptions![0]!;
  };
  const unpaid = await read({ pending_update: { subscription_items: [item("business")] } });
  assert.deepEqual(unpaid.prices, ["basic"]);
  assert.deepEqual(unpaid.unpaidUpgrade, { price: "business", invoice: "invoice" });
  assert.equal((await read({})).unpaidUpgrade, undefined);
  // Another pending change, for example of the seats, is not an upgrade.
  const seats = await read({ pending_update: { subscription_items: [item("basic")] } });
  assert.equal(seats.unpaidUpgrade, undefined);
});

test("SC-q4m9 seats come from the product action and change only before renewal", async () => {
  assert.throws(() => settings.parse({ ...catalog, quantityAction: undefined }));
  const env = { BILLING_API_KEY: "sk_test_fixture", BILLING_WEBHOOK_SECRET: "secret" };
  let quantity: unknown = 3;
  const billing = createBilling(catalog, env, async (name, input) => {
    assert.equal(name, "members.billableSeats");
    assert.deepEqual(input, { organizationId: orgId });
    return { quantity };
  });
  assert.equal(await billing.quantity(orgId), 3);
  for (quantity of [0, 1.5, "3", null]) {
    await assert.rejects(billing.quantity(orgId));
  }

  const { b, sub, calls } = integration("basic", 4);
  const known = [
    { id: "sub", status: "active" as const, prices: ["basic"], endsAt: end, cancelAtEnd: false },
  ];
  const sync = (at: number) => syncSeats(b, orgId, "buyer", known, guard, at);
  await sync(now);
  assert.equal(calls.length, 0);
  await sync(Date.parse(end) - 60 * 60 * 1000);
  await sync(Date.parse(end) - 45 * 60 * 1000);
  assert.deepEqual(calls, [
    ["sub", [{ id: "item", price: "basic", quantity: 4, changed: false }], "renewal", ""],
  ]);
  assert.equal(sub.items[0]!.quantity, 4);
});

function checkoutFixture(earlier: string | null, mode: "redirect" | "embedded" = "redirect") {
  const log: string[] = [];
  const state = { status: "canceled", known: null as unknown, prices: [] as string[] };
  const provider = {
    checkoutMode: mode,
    subscriptions: async () => [{ status: state.status }],
    expire: async (_customer: string, id: string) => {
      log.push("expire " + id);
      return earlier === null;
    },
    checkoutStatus: async () => earlier,
    resume: async () => null,
  };
  const checkouts = {
    find: async () => state.known,
    unsettled: async (_customer: string, prices: string[]) => {
      state.prices = prices;
      return [
        { id: "old", key: "old-key" },
        { id: "own", key: "key" },
      ];
    },
    close: async (_customer: string, id: string) => {
      log.push("close " + id);
    },
  };
  const run = (expectedQuantity: number | null = null) =>
    startCheckout(
      provider as never,
      checkouts as never,
      {
        customer: "buyer",
        plan: catalog.plans[1]!,
        key: "key",
        expectedQuantity,
        subscriptionPrices: ["basic", "business"],
      },
      guard,
      async () => 3,
      async (quantity) => {
        log.push("create " + quantity);
        return { url: "https://example.test/new", checkoutId: "new" };
      },
    );
  return { log, state, provider, run };
}

test("SC-e6v4 a new checkout closes the earlier one before it opens", async () => {
  for (const mode of ["redirect", "embedded"] as const) {
    const unpaid = checkoutFixture(null, mode);
    await unpaid.run(3);
    assert.deepEqual(unpaid.log, ["expire old", "close old", "create 3"]);
    assert.deepEqual(unpaid.state.prices, ["basic", "business"]);
  }

  const processing = checkoutFixture("PENDING");
  await assert.rejects(processing.run(), /CHECKOUT_COMPLETED/);
  assert.deepEqual(processing.log, ["expire old"]);

  const justPaid = checkoutFixture("SUCCESS");
  let reads = 0;
  justPaid.provider.subscriptions = async () => [{ status: reads++ ? "active" : "canceled" }];
  await assert.rejects(justPaid.run(), /SUBSCRIPTION_EXISTS/);
  assert.deepEqual(justPaid.log, ["expire old"]);
});

test("SC-m4v7 a customer can subscribe again after a paid subscription has ended", async () => {
  const hosted = checkoutFixture("SUCCESS");
  await hosted.run();
  assert.deepEqual(hosted.log, ["expire old", "close old", "create 3"]);
  // Reconciliation still has to verify the buyer of an embedded checkout.
  const embedded = checkoutFixture("SUCCESS", "embedded");
  await embedded.run();
  assert.deepEqual(embedded.log, ["expire old", "create 3"]);
});

test("SC-q4m9 the confirmed seats are compared with the attempt", async () => {
  const { run, state, log } = checkoutFixture(null);
  await assert.rejects(run(4), /QUANTITY_CHANGED/);
  state.known = { id: null, quantity: 5, closed: false };
  await assert.rejects(run(3), /QUANTITY_CHANGED/);
  assert.deepEqual(log, []);
  await run(5);
  assert.equal(log.at(-1), "create 5");
  state.known = { id: "own", quantity: 5, closed: true };
  await assert.rejects(run(5), /CHECKOUT_CLOSED/);
  state.known = { id: "own", quantity: 5, closed: false };
  await assert.rejects(run(5), /CHECKOUT_CLOSED/);
  state.status = "active";
  await assert.rejects(run(5), /SUBSCRIPTION_EXISTS/);
});

test("SC-e6v4 Paddle cancels an unpaid transaction and reports a paid one", async () => {
  let status = "ready";
  let paidMeanwhile = false;
  const updates: unknown[][] = [];
  const paddle = paddleProvider({ ...config, provider: "paddle" }, "key", "secret", "test_token", {
    transactions: {
      get: async () => ({ customerId: "buyer", customData: { zaytraCheckout: "key" }, status }),
      update: async (...args: unknown[]) => {
        updates.push(args);
        if (paidMeanwhile) {
          status = "completed";
          throw Error("not editable");
        }
      },
    },
  } as never);
  assert.equal(await paddle.expire("buyer", "txn", "key"), true);
  assert.deepEqual(updates, [["txn", { status: "canceled" }]]);
  paidMeanwhile = true;
  assert.equal(await paddle.expire("buyer", "txn", "key"), false);
  assert.equal(await paddle.expire("buyer", "txn", "key"), false);
  assert.equal(updates.length, 2);
});

test("SC-v5h2 billing changes of one organization run one at a time", async () => {
  let holder: string | null = null;
  const repo = {
    acquire: async (_org: string, token: string) => {
      if (holder) {
        return false;
      }
      holder = token;
      return true;
    },
    renew: async (_org: string, token: string) => holder === token,
    release: async (_org: string, token: string) => {
      if (holder === token) {
        holder = null;
      }
    },
  };
  const log: string[] = [];
  const first = exclusive(repo, orgId, async (confirm) => {
    log.push("first");
    await new Promise((done) => setTimeout(done, 20));
    await confirm();
    log.push("first done");
    return {};
  });
  assert.equal(await exclusive(repo, orgId, async () => ({}), 0), null);
  const second = exclusive(repo, orgId, async () => {
    log.push("second");
    return {};
  });
  await Promise.all([first, second]);
  assert.deepEqual(log, ["first", "first done", "second"]);
  await assert.rejects(
    exclusive(repo, orgId, async (confirm) => {
      holder = "other";
      await confirm();
      return {};
    }),
    /lease lost/,
  );
  assert.equal(holder, "other");
});

test("SC-v5h2 a seat update leaves a pending upgrade alone", async () => {
  const { b, sub, calls } = integration("basic", 4);
  sub.pendingUpdate = true;
  const known = [
    { id: "sub", status: "active" as const, prices: ["basic"], endsAt: end, cancelAtEnd: false },
  ];
  await syncSeats(b, orgId, "buyer", known, guard, Date.parse(end) - 60 * 60 * 1000);
  assert.equal(calls.length, 0);
});

test("SC-n6d3 the paid seats survive a change to a flat price", async () => {
  const flat = integration("business", 12);
  flat.b.config = settings.parse({
    ...catalog,
    plans: catalog.plans.map((p) => (p.price === "basic" ? { ...p, perSeat: false } : p)),
  });
  await changePlan(flat.b, flat.repo, target, "basic", "key", guard, now);
  assert.equal(flat.sub.items[0]!.quantity, 1);
  const known = [
    {
      id: "sub",
      status: "active" as const,
      prices: ["basic"],
      quantities: [1],
      endsAt: end,
      cancelAtEnd: false,
    },
  ];
  assert.deepEqual(keepPaidPlan(known, flat.saved())[0]!.quantities, [3]);
  await keepPlan(flat.b, flat.repo, target, "keep", guard, now);
  assert.equal(flat.sub.items[0]!.quantity, 3);
});

test("SC-n6d3 a change from an archived price is final", async () => {
  const { b, repo, sub, provider, saved } = integration("business");
  const quote = provider.quote;
  provider.quote = (async (plan: { price: string }) =>
    plan.price === "business" ? null : quote()) as never;
  await changePlan(b, repo, target, "basic", "key", guard, now);
  const known = { ...sub, prices: ["business"] };
  assert.equal(scheduledChange(known, saved(), now)?.canKeep, false);
  await assert.rejects(keepPlan(b, repo, target, "keep", guard, now), /PLAN_CHANGE_UNAVAILABLE/);
  assert.equal(sub.items[0]!.price, "basic");
  // A cancellation in the provider portal stays when the paid price cannot be restored.
  sub.cancelAtEnd = true;
  await assert.rejects(keepPlan(b, repo, target, "keep", guard, now), /PLAN_CHANGE_UNAVAILABLE/);
  assert.equal(sub.cancelAtEnd, true);
  assert.deepEqual(scheduledChange({ ...known, cancelAtEnd: true }, saved(), now), {
    price: null,
    at: end,
    canKeep: false,
  });
});

test("SC-d3p8 a declined delayed Stripe payment is a failure", async () => {
  let status = "processing";
  const provider = stripeProvider(config, "sk_test_fixture", "secret", {
    checkout: {
      sessions: {
        retrieve: async () => ({
          customer: "buyer",
          client_reference_id: "key",
          status: "complete",
          payment_status: "unpaid",
          invoice: "inv",
        }),
      },
    },
    invoicePayments: { list: async () => ({ data: [{ payment: { payment_intent: "pi" } }] }) },
    paymentIntents: { retrieve: async () => ({ status }) },
  } as never);
  assert.equal(await provider.checkoutStatus("buyer", "cs", "key"), "PENDING");
  status = "requires_payment_method";
  assert.equal(await provider.checkoutStatus("buyer", "cs", "key"), "FAILED");
});

test("SC-r2k6 an invoice link belongs to the organization customer", async () => {
  const provider = stripeProvider(config, "sk_test_fixture", "secret", {
    invoices: {
      retrieve: async () => ({ customer: "buyer", hosted_invoice_url: "https://example.test/i" }),
    },
  } as never);
  assert.equal(await provider.invoice("buyer", "inv"), "https://example.test/i");
  await assert.rejects(provider.invoice("other", "inv"), /Unknown invoice/);
});

test("SC-g5n8 the paid terms last for the overdue period, then the configured action applies", () => {
  const run = (action: "hold" | "free", since: string | null) =>
    reconcile(
      settings.parse({ ...config, overdue: { graceDays: 7, action } }),
      {
        org: orgId,
        revision: "0",
        purchase_reviews: {},
        managed: [],
        overdue_since: since,
      } as unknown as Account,
      { ...current, profile: policy("v2").profile },
      { ...paid(), overdue: true },
      { uncertain: false, history: { requests: {}, generations: [], holds: {} }, digest: "" },
      false,
      now,
    );
  const first = run("hold", null);
  assert.equal(first.decision, null);
  assert.equal(first.overdue, true);
  assert.equal(first.overdueSince, fromEpochMilliseconds(now));
  assert.equal(run("hold", "2026-01-03T00:00:00.000001Z").decision, null);
  assert.equal(run("free", "2026-01-04T00:00:00Z").decision, null);
  const expired = "2026-01-03T00:00:00Z";
  assert.equal(run("hold", expired).decision?.command.name, "iam.setHold");
  const command = run("free", expired).decision?.command;
  assert.equal(command?.name, "operations.applyEntitlements");
  assert.ok(command?.name === "operations.applyEntitlements");
  assert.equal(command.input.profileCode, "free");
});
