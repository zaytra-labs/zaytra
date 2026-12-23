import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { canManage, hasActiveSubscription, period } from "./model";
import { openCheckout, readReturn } from "./checkout";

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
      { clientToken: "test_browser", transactionId: "txn", sandbox: true },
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
  assert.equal(period({ ...quote, interval: "month", frequency: 3 }), "/ 3 months");
});
