import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
import type Stripe from "stripe";
import type { Snapshot, Purchase } from "../domain.js";
import type { Provider } from "./contract.js";
import { nextCursor } from "./cursor.js";
import type { HistoryPage, HistoryRequest, SyncPlan } from "./history.js";

type StripeSource =
  | { kind: "invoice" | "payment"; id: string }
  | { kind: "items"; subscription: string }
  | { kind: "lines" | "payments"; purchase: string }
  | { kind: "refunds"; purchase: string; payment: { payment_intent: string } | { charge: string } };

type Follow = NonNullable<HistoryPage<StripeSource>["follow"]>;

export async function stripePlan({ targets, changes, collect }: SyncPlan<StripeSource>) {
  for (const id of targets) {
    await collect({ kind: "invoice", id });
  }
  const payments = new Set(changes?.flatMap((c) => (c.kind === "payment" ? [c.id] : [])));
  for (const id of payments) {
    await collect({ kind: "payment", id });
  }
}

export const idOf = (value: string | { id?: string } | null | undefined) =>
  typeof value === "string" ? value : value?.id;

function line(item: Stripe.InvoiceLineItem): Purchase["lines"][number] {
  return {
    id: item.id,
    price: item.pricing?.price_details?.price ?? "unknown",
    quantity: item.quantity ?? 1,
  };
}

function refundPages(purchase: string, payments: Stripe.InvoicePayment[]) {
  const follow: Follow = [];
  for (const { payment } of payments) {
    const intent = idOf(payment.payment_intent);
    const charge = idOf(payment.charge);
    if (intent) {
      follow.push({ kind: "refunds", purchase, payment: { payment_intent: intent } });
    } else if (charge) {
      follow.push({ kind: "refunds", purchase, payment: { charge } });
    }
  }
  return follow;
}

export function periodEnd(rows: Stripe.SubscriptionItem[]) {
  const end = rows.reduce((max, row) => Math.max(max, row.current_period_end), 0);
  return end ? fromEpochMilliseconds(end * 1000) : null;
}

export function statusOf({ status }: Stripe.Subscription) {
  return status === "incomplete" || status === "incomplete_expired" ? "pending" : status;
}

function items(rows: Stripe.SubscriptionItem[]) {
  return {
    prices: rows.map((row) => row.price.id),
    quantities: rows.map((row) => row.quantity ?? 1),
    endsAt: periodEnd(rows),
  };
}

// Stripe keeps an upgrade aside until its latest invoice is paid.
export function unpaidUpgrade(sub: Stripe.Subscription) {
  const current = new Set(sub.items.data.map((item) => item.price.id));
  const next = sub.pending_update?.subscription_items?.find((item) => !current.has(item.price.id));
  const invoice = idOf(sub.latest_invoice);
  return next && invoice ? { price: next.price.id, invoice } : undefined;
}

export function stripeReader(stripe: Stripe): Provider["readPage"] {
  return async (customer, request: HistoryRequest<StripeSource>) => {
    const page = { limit: 100, ...(request.after ? { starting_after: request.after } : {}) };
    const follow: Follow = [];
    switch (request.kind) {
      case "subscriptions": {
        const rows = await stripe.subscriptions.list({ ...page, customer, status: "all" });
        const subscriptions: Snapshot["subscriptions"] = [];
        let overdue = false;
        for (const sub of rows.data) {
          if (sub.status === "past_due" || sub.status === "unpaid") {
            overdue = true;
          }
          if (sub.items.has_more) {
            follow.push({ kind: "items", subscription: sub.id });
          }
          subscriptions.push({
            id: sub.id,
            status: statusOf(sub),
            ...items(sub.items.has_more ? [] : sub.items.data),
            cancelAtEnd: sub.cancel_at_period_end,
            unpaidUpgrade: unpaidUpgrade(sub),
          });
        }
        return { subscriptions, overdue, follow, next: nextCursor(rows.has_more, rows.data) };
      }
      case "items": {
        const { subscription } = request;
        const rows = await stripe.subscriptionItems.list({ ...page, subscription });
        return {
          items: { subscription, ...items(rows.data) },
          next: nextCursor(rows.has_more, rows.data),
        };
      }
      case "payment": {
        const rows = await stripe.invoicePayments.list({
          ...page,
          payment: { type: "payment_intent", payment_intent: request.id },
        });
        for (const row of rows.data) {
          const id = idOf(row.invoice);
          if (id) {
            follow.push({ kind: "invoice", id });
          }
        }
        return { follow, next: nextCursor(rows.has_more, rows.data) };
      }
      case "invoice":
      case "debts":
      case "purchases": {
        const rows =
          request.kind === "invoice"
            ? { data: [await stripe.invoices.retrieve(request.id)], has_more: false }
            : await stripe.invoices.list({
                ...page,
                customer,
                ...(request.kind === "debts" ? { status: "open" as const } : {}),
              });
        const purchases: Purchase[] = [];
        const now = Date.now() / 1000;
        let overdue = false;
        for (const invoice of rows.data) {
          if (request.kind === "invoice" && idOf(invoice.customer) !== customer) {
            throw Error("Invoice does not belong to this customer");
          }
          // A first attempt can still be awaiting authentication or settlement. Automatic
          // renewals use the subscription's past_due/unpaid state, never the retry counter.
          if (
            invoice.status === "open" &&
            invoice.amount_remaining > 0 &&
            invoice.due_date != null &&
            invoice.due_date < now
          ) {
            overdue = true;
          }
          if (invoice.status !== "paid") {
            continue;
          }
          const purchase = invoice.id;
          const paidAt = invoice.status_transitions.paid_at;
          if (!purchase || !paidAt) {
            throw Error("Incomplete paid invoice");
          }
          const completeLines = invoice.lines && !invoice.lines.has_more;
          if (!completeLines) {
            follow.push({ kind: "lines", purchase });
          }
          if (invoice.payments && !invoice.payments.has_more) {
            const paid = invoice.payments.data.filter((payment) => payment.status === "paid");
            follow.push(...refundPages(purchase, paid));
          } else {
            follow.push({ kind: "payments", purchase });
          }
          purchases.push({
            id: purchase,
            amount: String(invoice.amount_paid),
            currency: invoice.currency.toUpperCase(),
            createdAt: fromEpochMilliseconds(invoice.created * 1000),
            paidAt: fromEpochMilliseconds(paidAt * 1000),
            lines: completeLines ? invoice.lines.data.map(line) : [],
            refunds: [],
          });
        }
        return { purchases, overdue, follow, next: nextCursor(rows.has_more, rows.data) };
      }
      case "lines": {
        const rows = await stripe.invoices.listLineItems(request.purchase, page);
        return {
          lines: { purchase: request.purchase, entries: rows.data.map(line) },
          next: nextCursor(rows.has_more, rows.data),
        };
      }
      case "payments": {
        const rows = await stripe.invoicePayments.list({
          ...page,
          invoice: request.purchase,
          status: "paid",
        });
        return {
          follow: refundPages(request.purchase, rows.data),
          next: nextCursor(rows.has_more, rows.data),
        };
      }
      case "refunds": {
        const rows = await stripe.refunds.list({ ...page, ...request.payment });
        return {
          refunds: rows.data
            .filter((r) => r.status === "succeeded")
            .map((r) => ({ purchase: request.purchase, id: r.id, amount: String(r.amount) })),
          next: nextCursor(rows.has_more, rows.data),
        };
      }
      default:
        throw Error("Unexpected Stripe history request");
    }
  };
}
