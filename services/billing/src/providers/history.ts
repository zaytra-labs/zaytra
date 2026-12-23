import type { Change, Config, OwnershipReference, Purchase, Snapshot } from "../domain.js";

import { stripePlan, type StripeSource } from "./stripe-sync.js";
import { paddlePlan, type PaddleSource } from "./paddle-sync.js";

type Source = { kind: "subscriptions" | "purchases" | "debts" } | StripeSource | PaddleSource;
export type SyncPlan = {
  collect: (source: Source) => Promise<void>;
  changes: Change[] | undefined;
  targets: Set<string>;
  pending: Set<string>;
  purchases: Map<string, Purchase>;
};
const plans = { stripe: stripePlan, paddle: paddlePlan };
export type HistoryRequest = Source & { after?: string };

// Only normalized accounting fields and continuation identifiers cross the durable step boundary.
export type HistoryPage = {
  next?: string;
  follow?: Source[];
  overdue?: boolean;
  subscriptions?: Snapshot["subscriptions"];
  items?: { subscription: string; prices: string[]; endsAt: string | null };
  purchases?: Purchase[];
  lines?: { purchase: string; entries: Purchase["lines"] };
  refunds?: { purchase: string; id: string; amount: string }[];
  references?: OwnershipReference[];
};

// The workflow calls read once per SDK request. Rebuild the accumulator from checkpointed
// pages on replay. Never mutate the page objects themselves or publish a partial snapshot.
export async function collectHistory(
  provider: Config["provider"],
  read: (request: HistoryRequest) => Promise<HistoryPage>,
  openCheckouts: string[] = [],
  changes?: Change[],
): Promise<Snapshot> {
  const subscriptions = new Map<string, Snapshot["subscriptions"][number]>();
  const purchases = new Map<string, Purchase>();
  const pending = new Set(openCheckouts);
  const references: OwnershipReference[] = [];
  let overdue = false;
  let checkOwnership = false;
  async function collect(source: Source) {
    let after: string | undefined;
    do {
      const page = await read({ ...source, after });
      if (page.overdue) {
        overdue = true;
      }
      for (const sub of page.subscriptions ?? []) {
        subscriptions.set(sub.id, { ...sub, prices: [...sub.prices] });
      }
      if (page.items) {
        const sub = subscriptions.get(page.items.subscription);
        if (!sub) {
          throw Error("Missing subscription for billing items");
        }
        sub.prices.push(...page.items.prices);
        if (page.items.endsAt && (!sub.endsAt || page.items.endsAt > sub.endsAt)) {
          sub.endsAt = page.items.endsAt;
        }
      }
      for (const purchase of page.purchases ?? []) {
        purchases.set(purchase.id, { ...purchase, lines: [...purchase.lines], refunds: [] });
      }
      if (page.lines) {
        const purchase = purchases.get(page.lines.purchase);
        if (!purchase) {
          throw Error("Missing invoice for billing lines");
        }
        purchase.lines.push(...page.lines.entries);
      }
      for (const { purchase, id, amount } of page.refunds ?? []) {
        const original = purchases.get(purchase);
        if (original && !original.refunds.some((refund) => refund.id === id)) {
          original.refunds.push({ id, amount });
        }
      }
      if (page.references) {
        checkOwnership = true;
      }
      for (const ref of page.references ?? []) {
        references.push(ref);
        if (ref.transactionId) {
          pending.delete(ref.transactionId);
        }
      }
      for (const child of page.follow ?? []) {
        await collect(child);
      }
      if (page.next && page.next === after) {
        throw Error("Stalled billing page cursor");
      }
      after = page.next;
    } while (after);
  }
  const full = changes === undefined;
  await collect({ kind: full ? "purchases" : "debts" });
  const targets = new Set(changes?.flatMap((c) => (c.kind === "purchase" ? [c.id] : [])));
  await plans[provider]({ collect, changes, targets, pending, purchases });
  await collect({ kind: "subscriptions" });
  return {
    subscriptions: [...subscriptions.values()],
    purchases: [...purchases.values()],
    overdue,
    ...(checkOwnership ? { references } : {}),
  };
}
