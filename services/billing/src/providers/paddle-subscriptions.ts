import type { Paddle } from "@paddle/paddle-node-sdk";
import type { LiveSubscription, Subscriptions } from "./contract.js";
import { recurringItems } from "./paddle-sync.js";

export function paddleSubscriptions(paddle: Paddle): Subscriptions {
  return {
    // Paddle locks a subscription for 30 minutes before it bills.
    renewalLockMs: 30 * 60 * 1000,
    async subscriptions(customer) {
      const result: LiveSubscription[] = [];
      for await (const sub of paddle.subscriptions.list({ customerId: [customer] })) {
        if (sub.customerId !== customer) {
          continue;
        }
        result.push({
          id: sub.id,
          status: sub.status,
          endsAt: sub.currentBillingPeriod?.endsAt ?? null,
          cancelAtEnd: sub.scheduledChange?.action === "cancel",
          pendingUpdate: false,
          items: recurringItems(sub.items).map((i) => ({
            id: i.price.id,
            price: i.price.id,
            quantity: i.quantity,
            currency: i.price.unitPrice.currencyCode,
            interval: i.price.billingCycle?.interval ?? null,
            frequency: i.price.billingCycle?.frequency ?? null,
          })),
        });
      }
      return result;
    },
    async reprice(subscription, items, timing) {
      try {
        await paddle.subscriptions.update(subscription, {
          items: items.map(({ price, quantity }) => ({ priceId: price, quantity })),
          prorationBillingMode: timing === "now" ? "prorated_immediately" : "do_not_bill",
          onPaymentFailure: "prevent_change",
        });
      } catch (error) {
        const code = error && typeof error === "object" && "code" in error ? error.code : null;
        if (timing === "now" && code === "subscription_payment_declined") {
          return { status: "FAILED", url: null };
        }
        throw error;
      }
      return { status: "APPLIED", url: null };
    },
    async cancelAtEnd(subscription, cancel) {
      if (cancel) {
        await paddle.subscriptions.cancel(subscription, { effectiveFrom: "next_billing_period" });
      } else {
        await paddle.subscriptions.update(subscription, { scheduledChange: null });
      }
    },
  };
}
