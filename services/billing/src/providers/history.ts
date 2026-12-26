import type { Change, OwnershipReference, Purchase, Snapshot } from "../domain.js";

// Every provider reads these. An adapter adds its own kinds and is the only one to read them.
type CommonSource = { kind: "subscriptions" | "purchases" | "debts" };
type OwnSource = { kind: string };
export type SyncPlan<Own extends OwnSource = OwnSource> = {
  collect: (source: CommonSource | Own) => Promise<void>;
  changes: Change[] | undefined;
  targets: Set<string>;
  pending: Set<string>;
  purchases: Map<string, Purchase>;
};
export type HistoryRequest<Own extends OwnSource = OwnSource> = (CommonSource | Own) & {
  after?: string;
};

// Only normalized accounting fields and continuation identifiers cross the durable step boundary.
export type HistoryPage<Own extends OwnSource = OwnSource> = {
  next?: string;
  follow?: (CommonSource | Own)[];
  overdue?: boolean;
  subscriptions?: Snapshot["subscriptions"];
  items?: {
    subscription: string;
    prices: string[];
    quantities: number[];
    endsAt: string | null;
  };
  purchases?: Purchase[];
  lines?: { purchase: string; entries: Purchase["lines"] };
  refunds?: { purchase: string; id: string; amount: string }[];
  references?: OwnershipReference[];
};

// The workflow calls read once per SDK request. Rebuild the accumulator from checkpointed
// pages on replay. Never mutate the page objects themselves or publish a partial snapshot.
export async function collectHistory(
  plan: (sync: SyncPlan) => Promise<void>,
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
  async function collect(source: CommonSource | OwnSource) {
    let after: string | undefined;
    do {
      const page = await read({ ...source, after });
      if (page.overdue) {
        overdue = true;
      }
      for (const sub of page.subscriptions ?? []) {
        subscriptions.set(sub.id, {
          ...sub,
          prices: [...sub.prices],
          quantities: [...(sub.quantities ?? sub.prices.map(() => 1))],
        });
      }
      if (page.items) {
        const sub = subscriptions.get(page.items.subscription);
        if (!sub) {
          throw Error("Missing subscription for billing items");
        }
        sub.prices.push(...page.items.prices);
        sub.quantities?.push(...page.items.quantities);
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
  await plan({ collect, changes, targets, pending, purchases });
  await collect({ kind: "subscriptions" });
  return {
    subscriptions: [...subscriptions.values()],
    purchases: [...purchases.values()],
    overdue,
    ...(checkOwnership ? { references } : {}),
  };
}
