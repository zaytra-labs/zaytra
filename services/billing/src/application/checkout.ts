import type { Plan, Session } from "../domain.js";
import type { Checkouts } from "../persistence/checkouts.js";
import type { Provider, RedirectProvider } from "../providers/contract.js";
import { refuse } from "../refusal.js";
import type { Guard } from "./exclusive.js";

const live = new Set(["active", "trialing", "past_due", "unpaid", "paused"]);

// Read the provider, because a payment made a moment ago may not be reconciled yet.
export async function hasSubscription(provider: Provider, customer: string) {
  return (await provider.subscriptions(customer)).some((sub) => live.has(sub.status));
}
export async function requireNoSubscription(provider: Provider, customer: string) {
  if (await hasSubscription(provider, customer)) {
    refuse("SUBSCRIPTION_EXISTS");
  }
}

// Two payable subscription pages could charge twice, so only the current attempt may stay open.
async function closeEarlier(
  provider: Provider,
  checkouts: Pick<Checkouts, "unsettled" | "close">,
  { customer, key, subscriptionPrices }: Attempt,
  guard: Guard,
) {
  for (const other of await checkouts.unsettled(customer, subscriptionPrices)) {
    if (other.key === key) {
      continue;
    }
    await guard();
    if (await provider.expire(customer, other.id, other.key)) {
      await checkouts.close(customer, other.id);
      continue;
    }
    const status = await provider.checkoutStatus(customer, other.id, other.key);
    if (status === "PENDING") {
      refuse("CHECKOUT_COMPLETED");
    }
    if (status === "SUCCESS") {
      // Paid just now, or paid earlier for a subscription that has ended since.
      await requireNoSubscription(provider, customer);
    }
    // Reconciliation still verifies the buyer of a completed embedded checkout and closes it.
    if (provider.checkoutMode === "redirect") {
      await checkouts.close(customer, other.id);
    }
  }
}

type Attempt = {
  customer: string;
  plan: Plan;
  key: string;
  expectedQuantity: number | null;
  subscriptionPrices: string[];
};

// Run under the organization lease. The attempt keeps the quantity of its first request, so the
// owner's number is compared with that one.
export async function startCheckout(
  provider: Provider,
  checkouts: Pick<Checkouts, "find" | "unsettled" | "close">,
  input: Attempt,
  guard: Guard,
  seats: () => Promise<number>,
  create: (quantity: number) => Promise<Session>,
): Promise<Session> {
  const { customer, plan, key, expectedQuantity } = input;
  if (plan.kind === "subscription") {
    await requireNoSubscription(provider, customer);
  }
  const known = await checkouts.find(customer, key);
  if (known?.closed) {
    return refuse("CHECKOUT_CLOSED");
  }
  const quantity = known?.quantity ?? (await seats());
  if (expectedQuantity !== null && expectedQuantity !== quantity) {
    return refuse("QUANTITY_CHANGED");
  }
  if (plan.kind === "subscription") {
    await closeEarlier(provider, checkouts, input, guard);
  }
  if (known?.id) {
    return (await provider.resume(customer, known.id, key)) ?? refuse("CHECKOUT_CLOSED");
  }
  await guard();
  return create(quantity);
}

export async function hostedCheckout(
  provider: RedirectProvider,
  checkouts: Pick<Checkouts, "claim" | "link">,
  input: {
    org: string;
    customer: string;
    plan: Plan;
    key: string;
    requestId: string;
    returnUrl: string;
    quantity: number;
  },
): Promise<Session> {
  const { org, customer, plan, key, requestId, returnUrl } = input;
  const { quantity } = await checkouts.claim(
    org,
    customer,
    key,
    plan.price,
    input.quantity,
    requestId,
  );
  // The provider key makes a retry after a lost response return the same session.
  const session = await provider.checkout(customer, plan, key, returnUrl, quantity);
  await checkouts.link(org, customer, key, session.checkoutId);
  return session;
}
