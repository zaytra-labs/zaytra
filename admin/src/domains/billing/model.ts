import { CombinedGraphQLErrors } from "@apollo/client/errors";
import type { BillingOverviewQuery, BillingPricingQuery } from "./graphql/generated";

// The gateway passes a billing refusal as the message of its error.
const refusals: Record<string, string> = {
  BILLING_BUSY: "Another billing change is in progress. Try again in a moment.",
  SUBSCRIPTION_EXISTS: "This organization already has a subscription.",
  CHECKOUT_COMPLETED: "An earlier payment is still being processed.",
  CHECKOUT_CLOSED: "This checkout has closed. Select the plan again.",
  QUANTITY_CHANGED: "The number of seats has changed. Check the price and select the plan again.",
  PLAN_CHANGE_SCHEDULED: "Another change is already scheduled. Remove it first.",
  UPGRADE_UNPAID:
    "An upgrade is waiting for its payment. Pay its invoice, or try again once the provider drops it.",
  PLAN_CHANGE_UNAVAILABLE: "This subscription cannot be changed here. Manage it at the provider.",
  PLAN_PERIOD_DIFFERS: "This plan has another billing period.",
  PAYMENT_METHOD_UNSUPPORTED:
    "An upgrade needs a card or another method that confirms at once. Change the payment method first.",
};
export function refusal(error: unknown) {
  const code = CombinedGraphQLErrors.is(error) ? error.errors[0]?.message : undefined;
  const text = code ? refusals[code] : undefined;
  return code && text ? { code, text } : null;
}

export type Account = NonNullable<BillingOverviewQuery["billingAccount"]>;
export type Subscription = Account["subscriptions"][number];
export type Plan = Account["plans"][number];
export type Offer = BillingPricingQuery["billingPricing"][number];

type SubscriptionState = Pick<Subscription, "status">;

export function hasActiveSubscription(subscriptions: readonly SubscriptionState[]) {
  return subscriptions.some(({ status }) => status === "active" || status === "trialing");
}

// A paused or overdue subscriber still needs the portal to resolve the payment.
export function canManage(subscriptions: readonly SubscriptionState[]) {
  return subscriptions.some(
    ({ status }) => !["canceled", "cancelled", "incomplete_expired"].includes(status),
  );
}

/** The subscription that Billing can change. The provider resolves any other state first. */
export function changeableSubscription(subscriptions: readonly Subscription[]) {
  const open = subscriptions.filter((sub) => canManage([sub]));
  return open.length === 1 && open[0]!.status === "active" ? open[0] : undefined;
}

export function planOf(account: Account, sub: Subscription) {
  return account.plans.find((p) => p.kind === "subscription" && sub.prices.includes(p.price));
}

export function direction(from: Plan, to: Plan) {
  return (to.priority ?? 0) > (from.priority ?? 0) ? "upgrade" : "downgrade";
}

export type OfferAction =
  "buy" | "current" | "scheduled" | "unpaid" | "locked" | "manage" | "upgrade" | "downgrade";

/** What the owner can do with an offer. The server checks it again. */
export function offerAction(account: Account, target: Plan): OfferAction {
  if (!canManage(account.subscriptions)) {
    return "buy";
  }
  const sub = changeableSubscription(account.subscriptions);
  const current = sub && planOf(account, sub);
  if (!current || target.kind !== "subscription") {
    return "manage";
  }
  if (target.price === current.price) {
    return "current";
  }
  if (sub.unpaidUpgrade) {
    return sub.unpaidUpgrade.price === target.price ? "unpaid" : "locked";
  }
  if (sub.scheduled) {
    return sub.scheduled.price === target.price ? "scheduled" : "locked";
  }
  return direction(current, target);
}

export function subscriptionMessage(account: Account, sub: Subscription) {
  const name =
    sub.prices
      .map((id) => account.plans.find((p) => p.price === id)?.label)
      .filter(Boolean)
      .join(", ") || "Subscription";
  const end = sub.endsAt ? new Date(sub.endsAt).toLocaleDateString() : "";
  if (sub.cancelAtEnd && hasActiveSubscription([sub])) {
    return (
      name +
      " has been canceled but remains active " +
      (end ? "until " + end : "until the end of the billing period") +
      "."
    );
  }
  switch (sub.status) {
    case "active":
      if (sub.scheduled?.price) {
        const next = account.plans.find((p) => p.price === sub.scheduled?.price)?.label;
        return (
          name +
          " changes to " +
          (next ?? "another plan") +
          " on " +
          new Date(sub.scheduled.at).toLocaleDateString() +
          "."
        );
      }
      return name;
    case "trialing":
      return name + " (free trial" + (end ? " until " + end : "") + ")";
    case "unpaid":
    case "past_due":
      return "Payment for " + name + " is past due. Please update your payment information.";
    case "paused":
      return name + " is paused.";
    case "canceled":
    case "cancelled":
      return name + " has been canceled and is no longer active.";
    default:
      return name + " · " + sub.status.replaceAll("_", " ");
  }
}

// Format integer minor units without rounding large ledger amounts through a floating point value.
export function money(amount: string, currency: string) {
  const formatter = new Intl.NumberFormat(undefined, { style: "currency", currency });
  const digits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
  const scale = 10n ** BigInt(digits);
  const value = BigInt(amount);
  const fraction = String(value % scale).padStart(digits, "0");
  return formatter
    .formatToParts(value / scale)
    .map((p) => (p.type === "fraction" ? fraction : p.value))
    .join("");
}

export function period(quote: NonNullable<Offer["quote"]>) {
  if (!quote.interval) {
    return "";
  }
  return quote.frequency && quote.frequency > 1
    ? " / " + quote.frequency + " " + quote.interval + "s"
    : "/" + quote.interval;
}
