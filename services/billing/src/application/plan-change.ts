import { instant, fromEpochMilliseconds } from "@zaytra/drizzle-query";
import type { Billing } from "../billing.js";
import { checkoutPlan, subscriptionPlans } from "../domain.js";
import type { LiveSubscription, Units } from "../providers/contract.js";
import { refuse } from "../refusal.js";
import type { Guard } from "./exclusive.js";
import { lowered, renewingAt, type PlanChange } from "./scheduled.js";

type Accounts = {
  account(org: string): Promise<{ plan_change: PlanChange | null } | undefined>;
  planChange(org: string, change: PlanChange): Promise<void>;
};
type Target = { org: string; customer: string };
type Integration = Pick<Billing, "config" | "provider" | "quantity">;
export type PlanChangeResult = {
  status: "APPLIED" | "SCHEDULED" | "PENDING" | "FAILED";
  effectiveAt: string | null;
  url: string | null;
};
const applied: PlanChangeResult = { status: "APPLIED", effectiveAt: null, url: null };

// Read the provider rather than the last reconciled copy before changing what it will charge.
async function current(b: Integration, repo: Accounts, { org, customer }: Target, now: number) {
  const plans = subscriptionPlans(b.config);
  const open = (await b.provider.subscriptions(customer)).filter(
    (sub) => sub.status !== "canceled" && sub.status !== "pending",
  );
  const [sub] = open;
  const items = sub?.items.filter((item) => plans.has(item.price)) ?? [];
  const [item] = items;
  if (open.length !== 1 || !sub || sub.status !== "active" || items.length !== 1 || !item) {
    return refuse("PLAN_CHANGE_UNAVAILABLE");
  }
  const saved = (await repo.account(org))?.plan_change;
  const previous =
    saved?.subscription === sub.id && instant(saved.at) > fromEpochMilliseconds(now) ? saved : null;
  // The provider decides whether a change is scheduled. It may have applied a request that seemed
  // to fail, and a removed change stays saved until older history reads are over.
  const change =
    previous && lowered(previous).has(item.price) ? renewingAt(previous, item.price) : null;
  return { plans, sub, item, change, previous };
}

function withItem(sub: LiveSubscription, id: string, price: string, quantity: number): Units[] {
  return sub.items.map((item) =>
    item.id === id
      ? { id, price, quantity, changed: true }
      : { id: item.id, price: item.price, quantity: item.quantity, changed: false },
  );
}

function units(
  b: Integration,
  org: string,
  { plans, item }: Awaited<ReturnType<typeof current>>,
  price: string,
) {
  if (!plans.get(price)?.perSeat) {
    return 1;
  }
  return plans.get(item.price)?.perSeat ? item.quantity : b.quantity(org);
}

// A higher plan starts once its prorated difference is paid. A lower one starts at renewal.
// A null price ends the subscription with the current period. Run under the organization lease.
export async function changePlan(
  b: Integration,
  repo: Accounts,
  target: Target,
  price: string | null,
  key: string,
  guard: Guard,
  now = Date.now(),
): Promise<PlanChangeResult> {
  const state = await current(b, repo, target, now);
  const { plans, sub, item, change, previous } = state;
  const at = sub.endsAt;
  const scheduled: PlanChangeResult = { status: "SCHEDULED", effectiveAt: at, url: null };
  // Another update would replace the upgrade and could leave its invoice payable.
  if (sub.pendingUpdate) {
    const unpaid = sub.unpaidUpgrade;
    if (!unpaid || unpaid.price !== price) {
      return refuse("UPGRADE_UNPAID");
    }
    const url = await b.provider.invoice(target.customer, unpaid.invoice);
    return { status: "PENDING", effectiveAt: null, url };
  }
  if (sub.cancelAtEnd || change) {
    const repeated = sub.cancelAtEnd ? price === null : price === change?.to;
    if (!repeated) {
      return refuse("PLAN_CHANGE_SCHEDULED");
    }
    if (change && change !== previous) {
      await guard();
      await repo.planChange(target.org, change);
    }
    return scheduled;
  }
  if (price === item.price) {
    return applied;
  }
  if (price === null) {
    await guard();
    await b.provider.cancelAtEnd(sub.id, true);
    return scheduled;
  }
  const plan = checkoutPlan(b.config, price);
  const from = plans.get(item.price);
  if (plan?.kind !== "subscription" || !from) {
    return refuse("PLAN_CHANGE_UNAVAILABLE");
  }
  // Another billing period would restart the cycle and charge at once.
  const quote = await b.provider.quote(plan);
  if (
    !quote ||
    quote.interval !== item.interval ||
    quote.frequency !== item.frequency ||
    quote.currency !== item.currency
  ) {
    return refuse("PLAN_PERIOD_DIFFERS");
  }
  const items = withItem(sub, item.id, price, await units(b, target.org, state, price));
  if (plan.priority > from.priority) {
    await guard();
    const { status, url } = await b.provider.reprice(sub.id, items, "now", key);
    return { status, url, effectiveAt: null };
  }
  if (!at || instant(at) <= fromEpochMilliseconds(now)) {
    return refuse("PLAN_CHANGE_UNAVAILABLE");
  }
  const next: PlanChange = {
    subscription: sub.id,
    from: item.price,
    to: price,
    at,
    requestedAt: fromEpochMilliseconds(now),
    quantity: item.quantity,
    // The provider does not accept an archived price again, so such a change is final.
    canKeep: !!(await b.provider.quote(from)),
    removed: previous ? [...lowered(previous)] : [],
  };
  // Save the paid plan first. Reconciliation may see the new price before this call returns.
  await guard();
  await repo.planChange(target.org, next);
  try {
    await b.provider.reprice(sub.id, items, "renewal", key);
  } catch (error) {
    const latest = (await b.provider.subscriptions(target.customer)).find((s) => s.id === sub.id);
    if (!latest?.items.some((i) => i.price === price)) {
      // The provider may still apply a request that timed out, so keep the paid plan for a while.
      await guard();
      await repo.planChange(target.org, { ...next, removedAt: fromEpochMilliseconds(Date.now()) });
      throw error;
    }
  }
  return scheduled;
}

export async function keepPlan(
  b: Integration,
  repo: Accounts,
  target: Target,
  key: string,
  guard: Guard,
  now = Date.now(),
) {
  const state = await current(b, repo, target, now);
  const { plans, sub, item, change } = state;
  if (!sub.cancelAtEnd && !change) {
    return false;
  }
  if (sub.pendingUpdate) {
    return refuse("UPGRADE_UNPAID");
  }
  // Check the price first. A refusal must leave the subscription as it was.
  const from = change && plans.get(change.from);
  if (change && !(from && (await b.provider.quote(from)))) {
    return refuse("PLAN_CHANGE_UNAVAILABLE");
  }
  if (sub.cancelAtEnd) {
    await guard();
    await b.provider.cancelAtEnd(sub.id, false);
  }
  if (!change || !from) {
    return true;
  }
  const quantity =
    from.perSeat && !plans.get(item.price)?.perSeat && change.quantity
      ? change.quantity
      : await units(b, target.org, state, change.from);
  const items = withItem(sub, item.id, change.from, quantity);
  await guard();
  await b.provider.reprice(sub.id, items, "renewal", key);
  // A history read that started earlier still contains the lower price.
  await repo.planChange(target.org, { ...change, removedAt: fromEpochMilliseconds(now) });
  return true;
}
