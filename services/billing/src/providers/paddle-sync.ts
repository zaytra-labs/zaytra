import { instant } from "@zaytra/drizzle-query";
import type { Paddle, SubscriptionItem } from "@paddle/paddle-node-sdk";
import type { OwnershipReference, Snapshot, Purchase } from "../domain.js";
import type { Provider } from "./contract.js";
import { nextCursor } from "./cursor.js";
import type { HistoryRequest, SyncPlan } from "./history.js";

const settlementStates = new Map<string, OwnershipReference["settlement"]>([
  ["completed", "paid"],
  ["past_due", "overdue"],
  ["canceled", "void"],
]);

type PaddleSource = { kind: "adjustments"; ids?: string[] } | { kind: "checkouts"; ids: string[] };

export async function paddlePlan({
  pending,
  targets,
  changes,
  collect,
  purchases,
}: SyncPlan<PaddleSource>) {
  const full = changes === undefined;
  // An ID lookup also detects a transaction moved out of the original account.
  for (const id of targets) {
    pending.add(id);
  }
  const ids = [...pending];
  for (let i = 0; i < ids.length; i += 20) {
    await collect({ kind: "checkouts", ids: ids.slice(i, i + 20) });
  }
  if (full) {
    await collect({ kind: "adjustments" });
  } else {
    const paid = [...purchases.keys()];
    for (let i = 0; i < paid.length; i += 20) {
      await collect({ kind: "adjustments", ids: paid.slice(i, i + 20) });
    }
  }
}

export function checkoutReference(value: unknown) {
  return typeof value === "string" && value ? { checkoutKey: value } : {};
}

export function recurringItems(items: SubscriptionItem[]) {
  return items.filter((i) => i.recurring && i.status !== "inactive");
}

export function paddleReader(paddle: Paddle): Provider["readPage"] {
  return async (customer, request: HistoryRequest<PaddleSource>) => {
    const cursor = request.after ? { after: request.after } : {};
    const filter = { ...cursor, customerId: [customer] };
    if (request.kind === "subscriptions") {
      const collection = paddle.subscriptions.list(filter);
      const rows = await collection.next();
      const subscriptions: Snapshot["subscriptions"] = [];
      const references: OwnershipReference[] = [];
      for (const sub of rows) {
        const items = recurringItems(sub.items);
        references.push({
          subscriptionId: sub.id,
          customer: sub.customerId,
          ...checkoutReference(sub.customData?.zaytraCheckout),
        });
        subscriptions.push({
          id: sub.id,
          status: sub.status,
          prices: items.map((i) => i.price.id),
          quantities: items.map((i) => i.quantity ?? 1),
          endsAt: sub.currentBillingPeriod?.endsAt
            ? instant(sub.currentBillingPeriod.endsAt)
            : null,
          cancelAtEnd: sub.scheduledChange?.action === "cancel",
        });
      }
      return { subscriptions, references, next: nextCursor(collection.hasMore, rows) };
    }
    if (request.kind === "adjustments") {
      const collection = paddle.adjustments.list({
        ...filter,
        ...(request.ids ? { transactionId: request.ids } : {}),
        action: "refund",
        status: ["approved"],
      });
      const rows = await collection.next();
      return {
        refunds: rows.map((r) => ({
          purchase: r.transactionId,
          id: r.id,
          amount: r.totals.total,
        })),
        next: nextCursor(collection.hasMore, rows),
      };
    }
    if (request.kind !== "purchases" && request.kind !== "checkouts" && request.kind !== "debts") {
      throw Error("Unexpected Paddle history request");
    }
    const collection = paddle.transactions.list(
      request.kind === "checkouts"
        ? { ...cursor, id: request.ids }
        : {
            ...filter,
            status: request.kind === "debts" ? ["past_due"] : ["completed", "past_due"],
          },
    );
    const rows = await collection.next();
    const references: OwnershipReference[] = [];
    const purchases: Purchase[] = [];
    for (const tx of rows) {
      if (tx.origin === "subscription_payment_method_change") {
        continue;
      }
      const settlement = settlementStates.get(tx.status);
      if (!settlement) {
        continue;
      }
      references.push({
        transactionId: tx.id,
        customer: tx.customerId,
        settlement,
        ...(tx.subscriptionId ? { subscriptionId: tx.subscriptionId } : {}),
        ...checkoutReference(tx.customData?.zaytraCheckout),
      });
      // Never import another customer's financial details during an ID lookup.
      if (tx.customerId !== customer || tx.status !== "completed") {
        continue;
      }
      if (!tx.details?.totals) {
        throw Error("Incomplete Paddle transaction");
      }
      const captures = tx.payments.flatMap((p) =>
        p.status === "captured" && p.capturedAt ? [instant(p.capturedAt)] : [],
      );
      purchases.push({
        id: tx.id,
        // A customer's Paddle balance can cover the entire purchase before card collection.
        amount: tx.details.totals.total,
        currency: tx.currencyCode,
        createdAt: instant(tx.createdAt),
        paidAt: captures.sort().at(-1) ?? null,
        refunds: [],
        lines: tx.details.lineItems.map((i) => ({
          id: i.id,
          price: i.priceId,
          quantity: i.quantity,
        })),
      });
    }
    return { purchases, references, next: nextCursor(collection.hasMore, rows) };
  };
}
