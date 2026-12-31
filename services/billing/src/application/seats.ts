import { instant, fromEpochMilliseconds } from "@zaytra/drizzle-query";
import type { Billing } from "../billing.js";
import { subscriptionPlans, type Snapshot } from "../domain.js";
import type { Guard } from "./exclusive.js";

// Update the count shortly before renewal, so the account shows the paid number until
// then. Eight scheduled sweeps fall into this window.
const window = 2 * 60 * 60 * 1000;

export async function syncSeats(
  b: Pick<Billing, "config" | "provider" | "quantity">,
  org: string,
  customer: string,
  known: Snapshot["subscriptions"],
  guard: Guard,
  now = Date.now(),
) {
  const plans = subscriptionPlans(b.config);
  const renewing = (sub: { status: string; endsAt: string | null; cancelAtEnd: boolean }) => {
    const end = sub.endsAt && instant(sub.endsAt);
    return (
      ["active", "trialing"].includes(sub.status) &&
      !sub.cancelAtEnd &&
      end &&
      end > fromEpochMilliseconds(now + b.provider.renewalLockMs) &&
      end <= fromEpochMilliseconds(now + window)
    );
  };
  if (![...plans.values()].some((p) => p.perSeat) || !known.some(renewing)) {
    return;
  }
  for (const sub of (await b.provider.subscriptions(customer)).filter(renewing)) {
    // The next sweep updates the seats once the pending plan change is paid or dropped.
    if (sub.pendingUpdate || !sub.items.some((item) => plans.get(item.price)?.perSeat)) {
      continue;
    }
    const quantity = await b.quantity(org);
    const items = sub.items.map(({ id, price, quantity: paid }) => ({
      id,
      price,
      quantity: plans.get(price)?.perSeat ? quantity : paid,
      changed: false,
    }));
    if (items.some((item, i) => item.quantity !== sub.items[i]!.quantity)) {
      await guard();
      await b.provider.reprice(sub.id, items, "renewal", "");
    }
  }
}
