import { dateTimeColumn } from "@zaytra/drizzle-query";
import { sql } from "drizzle-orm";
import {
  pgSchema,
  text,
  jsonb,
  boolean,
  bigint,
  integer,
  numeric,
  primaryKey,
  unique,
  index,
  foreignKey,
  check,
} from "drizzle-orm/pg-core";
import type { Snapshot, Purchase, PurchaseReviews, Change } from "../domain.js";
import type { Command } from "../platform.js";
import type { PlanChange } from "../application/scheduled.js";

export const billingSchema = pgSchema("billing");
const time = (name: string) => dateTimeColumn(name);
const orgColumns = () => ({ scope: text("scope").notNull(), org: text("org").notNull() });
const purchaseColumns = () => ({ ...orgColumns(), purchase: text("purchase").notNull() });
const amount = () => numeric("amount", { precision: 24, scale: 0 }).notNull();

export const accounts = billingSchema.table(
  "accounts",
  {
    ...orgColumns(),
    binding: text("binding").notNull().unique(),
    customer: text("customer"),
    billingEmail: text("billing_email"),
    auditedAt: time("audited_at"),
    ledgerContext: text("ledger_context"),
    purchaseReviews: jsonb("purchase_reviews").$type<PurchaseReviews>().notNull().default({}),
    subscriptions: jsonb("subscriptions").$type<Snapshot["subscriptions"]>().notNull().default([]),
    review: jsonb("review").$type<string[]>().notNull().default([]),
    history: jsonb("history"),
    managed: jsonb("managed").notNull().default([]),
    rejection: jsonb("rejection"),
    synchronized: boolean("synchronized").notNull().default(false),
    desiredProfile: text("desired_profile"),
    overdue: boolean("overdue").notNull().default(false),
    overdueSince: time("overdue_since"),
    planChange: jsonb("plan_change").$type<PlanChange>(),
    lease: text("lease"),
    leaseUntil: time("lease_until"),
    revision: bigint("revision", { mode: "bigint" }).notNull().default(0n),
    pending: jsonb("pending").$type<Command>(),
    syncedAt: time("synced_at"),
  },
  (t) => [
    primaryKey({ columns: [t.scope, t.org] }),
    unique().on(t.scope, t.customer),
    check("accounts_pending_check", sql`jsonb_typeof(${t.pending}) = 'object'`),
  ],
);

export const checkouts = billingSchema.table(
  "checkouts",
  {
    scope: text("scope").notNull(),
    // The checkout at the provider: a hosted session or, for Paddle, a transaction.
    transactionId: text("transaction_id"),
    price: text("price").notNull(),
    checkoutKey: text("checkout_key").notNull(),
    customer: text("customer").notNull(),
    closed: boolean("closed").notNull().default(false),
    mismatch: boolean("mismatch").notNull().default(false),
    requestId: text("request_id"),
    quantity: integer("quantity").notNull().default(1),
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.scope, t.checkoutKey] }),
    unique().on(t.scope, t.transactionId),
    foreignKey({
      columns: [t.scope, t.customer],
      foreignColumns: [accounts.scope, accounts.customer],
    }),
    index("checkouts_by_customer").on(t.scope, t.customer),
    check("checkouts_quantity_check", sql`${t.quantity} > 0`),
  ],
);

export const receipts = billingSchema.table(
  "receipts",
  {
    scope: text("scope").notNull(),
    eventId: text("event_id").notNull(),
    customer: text("customer").notNull(),
    reportedCustomer: text("reported_customer").notNull(),
    transactionId: text("transaction_id"),
    kind: text("kind").notNull(),
    target: jsonb("target").$type<Change>(),
    receivedAt: time("received_at").notNull().defaultNow(),
    reconciledAt: time("reconciled_at"),
  },
  (t) => [
    primaryKey({ columns: [t.scope, t.eventId] }),
    index("receipts_unresolved")
      .on(t.scope, t.customer)
      .where(sql`${t.reconciledAt} is null`),
  ],
);

export const purchases = billingSchema.table(
  "purchases",
  {
    ...purchaseColumns(),
    currency: text("currency").notNull(),
    amount: amount(),
    createdAt: time("created_at").notNull(),
    paidAt: time("paid_at"),
    lines: jsonb("lines").$type<Purchase["lines"]>().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.scope, t.purchase] }),
    unique().on(t.scope, t.org, t.purchase),
    check("purchases_amount_check", sql`${t.amount} >= 0`),
    foreignKey({ columns: [t.scope, t.org], foreignColumns: [accounts.scope, accounts.org] }),
  ],
);

export const refunds = billingSchema.table(
  "refunds",
  {
    ...purchaseColumns(),
    refund: text("refund").notNull(),
    amount: amount(),
  },
  (t) => [
    primaryKey({ columns: [t.scope, t.refund] }),
    check("refunds_amount_check", sql`${t.amount} >= 0`),
    foreignKey({
      columns: [t.scope, t.org, t.purchase],
      foreignColumns: [purchases.scope, purchases.org, purchases.purchase],
    }),
  ],
);

export const creditEntries = billingSchema.table(
  "credit_entries",
  {
    ...purchaseColumns(),
    line: text("line").notNull(),
    kind: text("kind").$type<"grant" | "reversal">().notNull(),
    delta: numeric("delta", { precision: 30, scale: 0 }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.scope, t.purchase, t.line, t.kind] }),
    index("credits_by_account").on(t.scope, t.org),
    check("credit_entries_kind_check", sql`${t.kind} in ('grant','reversal')`),
    check(
      "credit_entries_check",
      sql`(${t.kind}='grant' and ${t.delta}>0) or (${t.kind}='reversal' and ${t.delta}<0)`,
    ),
    foreignKey({
      columns: [t.scope, t.org, t.purchase],
      foreignColumns: [purchases.scope, purchases.org, purchases.purchase],
    }),
  ],
);

export const notices = billingSchema.table(
  "notices",
  {
    ...orgColumns(),
    eventId: text("event_id").notNull(),
    digest: text("digest").notNull(),
  },
  (t) => [primaryKey({ columns: [t.scope, t.eventId] })],
);

export const scan = billingSchema.table("scan", {
  scope: text("scope").primaryKey(),
  cursor: text("cursor"),
});

export const recovery = billingSchema.table("recovery", {
  tokenHash: text("token_hash").primaryKey(),
  ...orgColumns(),
  ownerId: text("owner_id").notNull(),
  debtHash: text("debt_hash").notNull(),
  expiresAt: time("expires_at").notNull(),
});
