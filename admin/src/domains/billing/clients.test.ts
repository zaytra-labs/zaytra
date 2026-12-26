import assert from "node:assert/strict";
import { test, vi } from "vitest";
import {
  canManage,
  hasActiveSubscription,
  offerAction,
  period,
  type Account,
  type Plan,
  type Subscription,
} from "./model";
import { openCheckout, readReturn } from "./checkout";
import { openProviderLink } from "./provider-link";

const sdk = vi.hoisted(() => ({ initializePaddle: vi.fn() }));
vi.mock("@paddle/paddle-js", () => sdk);

test("SC-d3p8 checkout keeps the original workspace and disables customer switching", async () => {
  const data = new Map<string, string>();
  const location = {
    href: "https://admin.example.test/workspace/shop",
    search: "?billing=success&billingRequest=request",
    assign: vi.fn(),
  };
  vi.stubGlobal("window", { location });
  vi.stubGlobal("location", location);
  vi.stubGlobal("sessionStorage", {
    setItem: (k: string, v: string) => data.set(k, v),
    getItem: (k: string) => data.get(k),
  });
  const open = vi.fn(),
    Update = vi.fn(),
    cancel = vi.fn();
  sdk.initializePaddle.mockResolvedValue({ Update, Checkout: { open } });
  try {
    await openCheckout(
      { url: "https://example.test/session", checkoutId: "cs" },
      "stripe",
      "org",
      "pro",
      "request",
      cancel,
    );
    assert.equal(location.assign.mock.calls[0]?.[0], "https://example.test/session");
    assert.equal(readReturn("org")?.checkoutId, "cs");
    assert.equal(readReturn("other"), null);
    await openCheckout(
      { clientToken: "test_browser", checkoutId: "txn", sandbox: true },
      "paddle",
      "org",
      "pro",
      "request",
      cancel,
    );
    assert.deepEqual(sdk.initializePaddle.mock.calls[0]?.[0], {
      token: "test_browser",
      environment: "sandbox",
    });
    assert.deepEqual(open.mock.calls[0]?.[0], {
      transactionId: "txn",
      settings: {
        variant: "one-page",
        allowLogout: false,
        successUrl:
          "https://admin.example.test/workspace/shop?billingRequest=request&billing=success",
      },
    });
    const callback = Update.mock.calls[0]![0].eventCallback;
    callback({ name: "checkout.closed", data: { transaction_id: "other" } });
    assert.equal(cancel.mock.calls.length, 0);
    callback({ name: "checkout.closed", data: { transaction_id: "txn" } });
    assert.equal(cancel.mock.calls.length, 1);
    await assert.rejects(
      openCheckout(
        { clientToken: "test_browser", checkoutId: "txn", sandbox: true },
        "other",
        "org",
        "pro",
        "request",
        cancel,
      ),
      /provider mismatch/,
    );
  } finally {
    vi.unstubAllGlobals();
  }
});

test("SC-d3p8 Billing account and pricing actions follow the subscription lifecycle", () => {
  for (const status of ["active", "trialing"]) {
    assert.equal(hasActiveSubscription([{ status }]), true);
    assert.equal(canManage([{ status }]), true);
  }
  for (const status of ["past_due", "paused", "unpaid"]) {
    assert.equal(hasActiveSubscription([{ status }]), false);
    assert.equal(canManage([{ status }]), true);
  }
  assert.equal(canManage([]), false);
  assert.equal(canManage([{ status: "canceled" }]), false);
  assert.equal(canManage([{ status: "canceled" }, { status: "active" }]), true);
});

test("SC-d3p8 pricing distinguishes one-time purchases and recurring intervals", () => {
  const quote = { amount: "999", currency: "USD" };
  assert.equal(period({ ...quote, interval: null, frequency: null }), "");
  assert.equal(period({ ...quote, interval: "month", frequency: 1 }), "/month");
  assert.equal(period({ ...quote, interval: "month", frequency: 3 }), " / 3 months");
});

test("SC-t7c2 an offer leads to the change that the subscription allows", () => {
  const plan = (price: string, priority: number, kind = "subscription") =>
    ({ label: price, kind, price, priority, perSeat: false, availableForCheckout: true }) as Plan;
  const plans = [
    plan("basic", 1),
    plan("team", 2),
    plan("business", 3),
    plan("pack", 0, "credits"),
  ];
  const actions = (sub?: Partial<Subscription>) => {
    const subscriptions = sub ? [{ status: "active", prices: ["team"], ...sub }] : [];
    const account = { plans, subscriptions } as unknown as Account;
    return plans.map((target) => offerAction(account, target));
  };
  assert.deepEqual(actions(), ["buy", "buy", "buy", "buy"]);
  assert.deepEqual(actions({ status: "canceled" }), ["buy", "buy", "buy", "buy"]);
  assert.deepEqual(actions({}), ["downgrade", "current", "upgrade", "manage"]);
  const scheduled = { price: "basic", at: "2030-01-15T12:00:00.000Z", canKeep: true };
  assert.deepEqual(actions({ scheduled }), ["scheduled", "current", "locked", "manage"]);
  const unpaidUpgrade = { price: "business", invoice: "inv" };
  assert.deepEqual(actions({ unpaidUpgrade }), ["locked", "current", "unpaid", "manage"]);
  // Billing cannot change these. The owner resolves them at the provider.
  assert.deepEqual(actions({ status: "past_due" }), ["manage", "manage", "manage", "manage"]);
  assert.deepEqual(actions({ prices: ["other"] }), ["manage", "manage", "manage", "manage"]);
});

test("SC-r2k6 a blocked tab does not take the owner away from another page", async () => {
  const url = "https://example.test/invoice";
  const assign = vi.fn();
  const replace = vi.fn();
  const open = vi.fn();
  vi.stubGlobal("window", { open, location: { assign } });
  try {
    open.mockReturnValue(null);
    await openProviderLink(
      async () => url,
      () => false,
    );
    assert.equal(assign.mock.calls.length, 0);
    await openProviderLink(
      async () => url,
      () => true,
    );
    assert.deepEqual(assign.mock.calls, [[url]]);
    // A tab that did open belongs to the link even after the owner has left the page.
    open.mockReturnValue({ location: { replace } });
    await openProviderLink(
      async () => url,
      () => false,
    );
    assert.deepEqual(replace.mock.calls, [[url]]);
    assert.equal(assign.mock.calls.length, 1);
  } finally {
    vi.unstubAllGlobals();
  }
});
