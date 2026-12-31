import { instant, fromEpochMilliseconds, addMilliseconds } from "@zaytra/drizzle-query";
import type { Snapshot } from "../domain.js";

// The provider already renews at the new price. The organization keeps the plan it paid for
// until the current period ends.
export type PlanChange = {
  subscription: string;
  from: string;
  to: string;
  at: string;
  requestedAt: string;
  // Units paid for the current period. The new price may have a different number.
  quantity?: number;
  // False when the provider no longer accepts the paid price.
  canKeep?: boolean;
  // The change was removed. Older history reads can still contain its price.
  removedAt?: string;
  // Prices of changes removed earlier in the same period.
  removed?: string[];
};
type Subscriptions = Snapshot["subscriptions"];

// The provider may list a change slightly after accepting it.
const settling = 10 * 60 * 1000;

/** Prices that the organization has not paid for in the current period. */
export function lowered(change: PlanChange) {
  return new Set([change.to, ...(change.removed ?? [])]);
}

/** The change that the provider applies at renewal, also when its request seemed to fail. */
export function renewingAt(change: PlanChange, price: string): PlanChange {
  if (!change.removedAt && change.to === price) {
    return change;
  }
  const removed = [...lowered(change)].filter((other) => other !== price);
  return { ...change, to: price, removed, removedAt: undefined };
}

/**
 * The change to keep after a history read, or null once it is over. `readAt` is the start of the
 * read. A read that began earlier proves nothing.
 */
export function settle(
  change: PlanChange,
  subscriptions: Subscriptions,
  now: number,
  readAt = now,
): PlanChange | null {
  if (instant(change.at) <= fromEpochMilliseconds(now)) {
    return null;
  }
  if (
    addMilliseconds(change.removedAt ?? change.requestedAt, settling) >
    fromEpochMilliseconds(readAt)
  ) {
    return change;
  }
  const unpaid = lowered(change);
  const sub = subscriptions.find((s) => s.id === change.subscription);
  const price = sub?.prices.find((id) => unpaid.has(id));
  return price ? renewingAt(change, price) : null;
}

export function keepPaidPlan(subscriptions: Subscriptions, change: PlanChange | null) {
  if (!change) {
    return subscriptions;
  }
  const unpaid = lowered(change);
  return subscriptions.map((sub) => {
    if (sub.id !== change.subscription) {
      return sub;
    }
    const { quantities } = sub;
    return {
      ...sub,
      prices: sub.prices.map((price) => (unpaid.has(price) ? change.from : price)),
      ...(quantities && {
        quantities: quantities.map((units, i) =>
          unpaid.has(sub.prices[i]!) ? (change.quantity ?? units) : units,
        ),
      }),
    };
  });
}

export function scheduledChange(
  sub: Subscriptions[number],
  change: PlanChange | null | undefined,
  now = Date.now(),
) {
  const lower =
    change?.subscription === sub.id &&
    !change.removedAt &&
    instant(change.at) > fromEpochMilliseconds(now)
      ? change
      : null;
  // Keeping the plan also restores its price, so a sold-out price makes a cancellation final too.
  const canKeep = lower?.canKeep ?? true;
  if (sub.cancelAtEnd && sub.endsAt && sub.status !== "canceled") {
    return { price: null, at: sub.endsAt, canKeep };
  }
  return lower && { price: lower.to, at: lower.at, canKeep };
}
