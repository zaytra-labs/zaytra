import { instantSchema as instant } from "@zaytra/drizzle-query/validation";
import { createHash } from "node:crypto";
import { z } from "zod";

const id = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .refine((value) => !value.includes("${"), "Unresolved billing configuration variable");
const code = z.string().regex(/^[a-z][a-z0-9_-]{0,62}$/);
const unit = z.enum(["count", "bytes"]);
const amount = z.int().nonnegative();
const override = z.strictObject({
  key: id,
  projectId: z.uuid().optional(),
  expiresAt: instant.optional(),
  term: z.union([
    z.strictObject({ kind: z.literal("GATE"), value: z.boolean() }),
    z.strictObject({ kind: z.literal("MAX"), unit, mode: z.literal("HARD"), value: amount }),
    z.strictObject({ kind: z.literal("GAUGE"), unit, mode: z.literal("HARD"), value: amount }),
    z.strictObject({
      kind: z.literal("GAUGE"),
      unit,
      mode: z.literal("UNLIMITED"),
      value: z.null(),
    }),
  ]),
});
const loopback = ["localhost", "127.0.0.1", "[::1]"];
// A trusted browser destination. Requests may only select one of the configured values.
const address = z
  .string()
  .url()
  .refine((value) => {
    const url = new URL(value);
    return (
      url.protocol === "https:" || (url.protocol === "http:" && loopback.includes(url.hostname))
    );
  });
const presentation = {
  description: z.string().trim().min(1).max(400).optional(),
  features: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
  featured: z.boolean().default(false),
};
const plan = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("subscription"),
    ...presentation,
    availableForCheckout: z.boolean().default(true),
    price: id,
    label: id,
    profileCode: code.optional(),
    profileVersionId: z.uuid().optional(),
    overrides: z.array(override).optional(),
    effectiveAt: instant.optional(),
    priority: z.number().int().nonnegative(),
    // The product's quantityAction decides how many units an organization pays for.
    perSeat: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal("credits"),
    ...presentation,
    availableForCheckout: z.boolean().default(true),
    price: id,
    label: id,
    credits: z.number().int().positive(),
  }),
]);
export const settings = z
  .object({
    instance: id,
    account: id,
    // The name of an adapter in providers/index.ts.
    provider: code,
    environment: z.enum(["sandbox", "production"]),
    platform: z.enum(["detached", "broker"]).default("detached"),
    returnUrl: address,
    returnUrls: z
      .array(
        address.refine((value) => {
          const url = new URL(value);
          return !url.username && !url.password && !url.hash;
        }),
      )
      .max(20)
      .optional(),
    quantityAction: z
      .string()
      .regex(/^[a-z][a-z0-9-]*\.[A-Za-z][A-Za-z0-9]*$/)
      .optional(),
    overdue: z
      .strictObject({
        graceDays: z.int().min(0).max(60),
        action: z.enum(["hold", "free"]),
      })
      .optional(),
    automaticTax: z.boolean().optional(),
    freeProfileCode: code.optional(),
    freeProfileVersionId: z.uuid().optional(),
    plans: z.array(plan).min(1),
  })
  .superRefine((config, ctx) => {
    if (new Set(config.plans.map((p) => p.price)).size !== config.plans.length) {
      ctx.addIssue({ code: "custom", message: "Prices must be unique" });
    }
    if (
      !config.quantityAction &&
      config.plans.some((p) => p.kind === "subscription" && p.perSeat)
    ) {
      ctx.addIssue({ code: "custom", message: "A per-seat price requires quantityAction" });
    }
    // Replacing a price must not force a change to the profile or its precedence.
    if (!!config.freeProfileCode === !!config.freeProfileVersionId) {
      ctx.addIssue({ code: "custom", message: "Choose one free profile code or version UUID" });
    }
    const profiles = new Map<number, string>();
    const available = new Set<number>();
    for (const p of config.plans) {
      if (p.kind !== "subscription") {
        continue;
      }
      if (!!p.profileCode === !!p.profileVersionId) {
        ctx.addIssue({
          code: "custom",
          message: "Choose one profile code or version UUID per subscription",
        });
      }
      const terms = JSON.stringify([
        p.profileCode,
        p.profileVersionId,
        p.overrides ?? [],
        p.effectiveAt,
      ]);
      const profile = profiles.get(p.priority);
      if (
        (profile !== undefined && profile !== terms) ||
        (p.availableForCheckout && available.has(p.priority))
      ) {
        ctx.addIssue({
          code: "custom",
          message: "A subscription priority must select one profile and at most one current price",
        });
        break;
      }
      profiles.set(p.priority, terms);
      if (p.availableForCheckout) {
        available.add(p.priority);
      }
    }
  });
export type Config = z.infer<typeof settings>;
export type Plan = Config["plans"][number];
export type SubscriptionPlan = Extract<Plan, { kind: "subscription" }>;
export function subscriptionPlans(config: Config) {
  return new Map(
    config.plans.flatMap((p) => (p.kind === "subscription" ? [[p.price, p] as const] : [])),
  );
}
export function freeProfile(config: Config) {
  return config.freeProfileVersionId ?? config.freeProfileCode!;
}
export function checkoutPlan(config: Config, price: string) {
  return config.plans.find((p) => p.price === price && p.availableForCheckout);
}

export type Change = { kind: "state" } | { kind: "purchase" | "payment"; id: string };
export type Event = {
  change?: Change;
  id: string;
  type: string;
  customer: string;
  transactionId?: string;
  checkoutKey?: string;
};
export type Delivery = { event: Event | null; status: number };
export type OwnershipReference = {
  transactionId?: string;
  subscriptionId?: string;
  checkoutKey?: string;
  customer: string | null;
  settlement?: "paid" | "void" | "overdue";
};
export type Purchase = {
  id: string;
  currency: string;
  amount: string;
  createdAt: string;
  paidAt: string | null;
  lines: { id: string; price: string; quantity: number }[];
  refunds: { id: string; amount: string }[];
};
export type Snapshot = {
  subscriptions: {
    id: string;
    status: "active" | "trialing" | "past_due" | "unpaid" | "paused" | "canceled" | "pending";
    prices: string[];
    // Same order as prices.
    quantities?: number[];
    endsAt: string | null;
    cancelAtEnd: boolean;
    // The provider applies this upgrade once its invoice is paid.
    unpaidUpgrade?: { price: string; invoice: string };
  }[];
  overdue: boolean;
  purchases: Purchase[];
  references?: OwnershipReference[];
};
export type Quote = {
  amount: string;
  currency: string;
  interval: string | null;
  frequency: number | null;
};
export type CheckoutStatus = "SUCCESS" | "PENDING" | "CANCELED" | "FAILED";
export type Session =
  | { url: string; checkoutId: string }
  | { checkoutId: string; transactionId: string; clientToken: string; sandbox: boolean };
export type Debt = {
  id: string;
  amountMinor: number;
  currency: string;
  createdAt: string;
  url: string | null;
  checkoutKey?: string;
};
export function key(...parts: string[]) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}
export function namespace(c: Config) {
  return key(c.instance, c.provider, c.environment, c.account);
}

export type PurchaseReviews = Record<
  string,
  { scope: "credits" | "subscription" | "lifecycle"; reasons: string[] }
>;
export function creditReviews(issues: PurchaseReviews) {
  return Object.values(issues).flatMap((i) => (i.scope === "credits" ? i.reasons : []));
}
export function evaluate(c: Config, snapshot: Snapshot, previous: PurchaseReviews = {}) {
  const purchaseReviews = { ...previous };
  const plans = new Map(c.plans.map((p) => [p.price, p]));
  const review = new Set<string>();
  let priority = -1;
  let selected: SubscriptionPlan | undefined;
  let managed = false;
  for (const sub of snapshot.subscriptions) {
    if (["canceled", "paused"].includes(sub.status)) {
      if (sub.prices.some((price) => plans.get(price)?.kind === "subscription")) {
        managed = true;
      }
      continue;
    }
    if (!["trialing", "active", "past_due", "unpaid"].includes(sub.status)) {
      continue;
    }
    managed = true;
    if (!sub.prices.length) {
      review.add("MISSING_SUBSCRIPTION_PRICE");
    }
    for (const price of sub.prices) {
      const match = plans.get(price);
      if (match?.kind !== "subscription") {
        review.add(price);
      } else if (match.priority > priority) {
        priority = match.priority;
        selected = match;
      }
    }
  }
  const grants: { purchase: string; line: string; credits: string }[] = [];
  const fullRefunds: string[] = [];
  for (const purchase of snapshot.purchases) {
    delete purchaseReviews[purchase.id];
    const reasons: string[] = [];
    const refunded = purchase.refunds.reduce((sum, r) => sum + BigInt(r.amount), 0n);
    const reverse = refunded > 0n && refunded >= BigInt(purchase.amount);
    if (reverse) {
      fullRefunds.push(purchase.id);
    } else if (refunded > 0n) {
      reasons.push("partial-refund:" + purchase.id);
    }
    for (const line of purchase.lines) {
      const match = plans.get(line.price);
      if (!match) {
        reasons.push(line.price);
      }
      if (match?.kind === "credits" && BigInt(purchase.amount) > 0n) {
        if (!Number.isSafeInteger(line.quantity) || line.quantity < 1) {
          throw Error("Invalid quantity");
        }
        grants.push({
          purchase: purchase.id,
          line: line.id,
          credits: String(BigInt(match.credits) * BigInt(line.quantity)),
        });
      }
    }
    if (reasons.length) {
      const credits =
        purchase.lines.length > 0 &&
        purchase.lines.every((l) => plans.get(l.price)?.kind === "credits");
      purchaseReviews[purchase.id] = { scope: credits ? "credits" : "subscription", reasons };
    }
  }

  for (const issue of Object.values(purchaseReviews)) {
    if (issue.scope !== "credits") {
      for (const reason of issue.reasons) {
        review.add(reason);
      }
    }
  }
  return {
    purchaseReviews,
    managed,
    selected,
    profile: selected ? (selected.profileVersionId ?? selected.profileCode!) : freeProfile(c),
    hold: snapshot.overdue || snapshot.subscriptions.some((s) => s.status === "past_due"),
    review: [...review],
    grants,
    fullRefunds,
  };
}
