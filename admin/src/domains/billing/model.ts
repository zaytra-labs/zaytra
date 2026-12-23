import type { BillingOverviewQuery, BillingPricingQuery } from "./graphql/generated";

export type Account = NonNullable<BillingOverviewQuery["billingAccount"]>;
export type Subscription = Account["subscriptions"][number];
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
    ? "/ " + quote.frequency + " " + quote.interval + "s"
    : "/" + quote.interval;
}
