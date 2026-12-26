import type Stripe from "stripe";
import { refuse } from "../refusal.js";
import type { LiveSubscription, Subscriptions } from "./contract.js";
import { periodEnd, statusOf, unpaidUpgrade } from "./stripe-sync.js";

// Stripe holds back an unpaid change only for these methods. Bank debits are not among them.
// https://docs.stripe.com/billing/subscriptions/pending-updates
const immediate = new Set([
  "card",
  "link",
  "alipay",
  "amazon_pay",
  "afterpay_clearpay",
  "cashapp",
  "eps",
  "gopay",
  "kakao_pay",
  "klarna",
  "kr_card",
  "naver_pay",
  "ng_card",
  "paypal",
  "payto",
  "pix",
  "promptpay",
  "revolut_pay",
  "satispay",
  "crypto",
  "swish",
  "twint",
  "upi",
  "wechat_pay",
]);
const typeOf = (method: string | Stripe.PaymentMethod | null | undefined) =>
  method && typeof method !== "string" ? method.type : null;

async function requireImmediatePayment(stripe: Stripe, subscription: string) {
  const sub = await stripe.subscriptions.retrieve(subscription, {
    expand: ["default_payment_method", "customer.invoice_settings.default_payment_method"],
  });
  const { customer } = sub;
  const fallback =
    typeof customer !== "string" && !customer.deleted
      ? customer.invoice_settings.default_payment_method
      : null;
  const type = typeOf(sub.default_payment_method) ?? typeOf(fallback);
  if (sub.collection_method !== "charge_automatically" || (type && !immediate.has(type))) {
    refuse("PAYMENT_METHOD_UNSUPPORTED");
  }
}

export function stripeSubscriptions(stripe: Stripe): Subscriptions {
  return {
    renewalLockMs: 0,
    async subscriptions(customer) {
      const result: LiveSubscription[] = [];
      for await (const sub of stripe.subscriptions.list({ customer, status: "all", limit: 100 })) {
        result.push({
          id: sub.id,
          status: statusOf(sub),
          endsAt: periodEnd(sub.items.data),
          cancelAtEnd: sub.cancel_at_period_end,
          pendingUpdate: !!sub.pending_update,
          unpaidUpgrade: unpaidUpgrade(sub),
          items: sub.items.data.map((i) => ({
            id: i.id,
            price: i.price.id,
            quantity: i.quantity ?? 1,
            currency: i.price.currency.toUpperCase(),
            interval: i.price.recurring?.interval ?? null,
            frequency: i.price.recurring?.interval_count ?? null,
          })),
        });
      }
      return result;
    },
    async reprice(subscription, units, timing, key) {
      const items = units.map(({ id, price, quantity, changed }) =>
        changed ? { id, price, quantity } : { id, quantity },
      );
      if (timing === "renewal") {
        await stripe.subscriptions.update(subscription, { items, proration_behavior: "none" });
        return { status: "APPLIED", url: null };
      }
      await requireImmediatePayment(stripe, subscription);
      const updated = await stripe.subscriptions.update(
        subscription,
        {
          items,
          proration_behavior: "always_invoice",
          payment_behavior: "pending_if_incomplete",
          expand: ["latest_invoice"],
        },
        { idempotencyKey: key },
      );
      if (!updated.pending_update) {
        return { status: "APPLIED", url: null };
      }
      // Stripe keeps the old price until this invoice is paid and drops the update otherwise.
      const invoice = updated.latest_invoice;
      const url = invoice && typeof invoice !== "string" ? invoice.hosted_invoice_url : null;
      return url ? { status: "PENDING", url } : { status: "FAILED", url: null };
    },
    async cancelAtEnd(subscription, cancel) {
      await stripe.subscriptions.update(subscription, { cancel_at_period_end: cancel });
    },
  };
}
