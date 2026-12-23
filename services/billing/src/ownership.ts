import type { Snapshot } from "./domain.js";

export type Checkout = {
  id: string | null;
  key: string;
  customer: string;
  closed: boolean;
  mismatch: boolean;
};

// Subscriptions and renewals may inherit a checkout key. The local checkout determines
// the expected customer even if the original transaction loses its custom data.
export function reconcileOwnership(customer: string, data: Snapshot, bindings: Checkout[]) {
  const transactions = new Map(bindings.map((row) => [row.id, row]));
  const keys = new Map(bindings.map((row) => [row.key, row]));
  const excluded = new Set<string>();
  const subscriptions = new Set<string>();
  const conflicts = new Set<string>();
  const closed = new Set<string>();
  let mismatch = bindings.some((row) => row.customer === customer && row.mismatch);
  for (const ref of data.references ?? []) {
    const original = ref.transactionId && transactions.get(ref.transactionId);
    const binding = original || (ref.checkoutKey ? keys.get(ref.checkoutKey) : undefined);
    if (
      original &&
      original.id &&
      !original.closed &&
      (ref.settlement === "paid" || ref.settlement === "void")
    ) {
      closed.add(original.id);
    }
    if (ref.settlement === "void" && ref.transactionId) {
      continue;
    }
    if (
      ref.customer !== customer ||
      binding?.mismatch ||
      (binding && binding.customer !== ref.customer) ||
      (ref.checkoutKey && binding?.key !== ref.checkoutKey)
    ) {
      mismatch = true;
      if (binding?.id && !binding.mismatch) {
        conflicts.add(binding.id);
      }
      if (ref.transactionId) {
        excluded.add(ref.transactionId);
      }
      if (ref.subscriptionId) {
        subscriptions.add(ref.subscriptionId);
      }
    }
  }
  // A conflicting subscription may also have renewals without the original metadata.
  for (const ref of data.references ?? []) {
    if (ref.transactionId && ref.subscriptionId && subscriptions.has(ref.subscriptionId)) {
      excluded.add(ref.transactionId);
    }
  }
  return {
    mismatch,
    closed: [...closed],
    conflicts: [...conflicts],
    snapshot: {
      purchases: data.purchases.filter((p) => !excluded.has(p.id)),
      subscriptions: data.subscriptions.filter((s) => !subscriptions.has(s.id)),
      overdue:
        data.overdue ||
        !!data.references?.some(
          (ref) =>
            ref.transactionId && !excluded.has(ref.transactionId) && ref.settlement === "overdue",
        ),
    },
  };
}
