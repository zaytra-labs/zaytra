import { apiTimestamp } from "@zaytra/graphql-admin-foundation";
import { instant } from "@zaytra/drizzle-query";
import type {
  QueryBillingCheckoutResultArgs,
  QueryBillingInvoiceArgs,
} from "../generated/types.js";
import { ServiceResolver, runtimeOfContext } from "@zaytra/service-framework";
import { z } from "zod";
import { key, subscriptionPlans } from "../../../domain.js";
import { hasSubscription } from "../../../application/checkout.js";
import { graceEnd } from "../../../application/reconciliation.js";
import { scheduledChange } from "../../../application/scheduled.js";
import { billing } from "../../../billing.js";
import { providerDefinition } from "../../../providers/index.js";
import { store } from "../../../context.js";
import { owner } from "../owner.js";

export class QueryResolver extends ServiceResolver {
  async billingPricing() {
    const { org } = owner(this.$ctx);
    const b = billing(runtimeOfContext(this.$ctx));
    const { config, provider } = b;
    const plans = config.plans.filter((plan) => plan.availableForCheckout);
    const perSeat = (plan: (typeof plans)[number]) =>
      plan.kind === "subscription" && !!plan.perSeat;
    // Without a seat count the total is unknown, so the offer has no quote.
    const seats = plans.some(perSeat) ? await b.quantity(org).catch(() => null) : null;
    return Promise.all(
      plans.map(async (plan) => ({
        price: plan.price,
        description: plan.description,
        features: plan.features,
        featured: plan.featured,
        perSeat: perSeat(plan),
        quantity: (perSeat(plan) && seats) || 1,
        quote:
          perSeat(plan) && seats === null ? null : await provider.quote(plan).catch(() => null),
      })),
    );
  }

  async billingCheckoutResult(args: QueryBillingCheckoutResultArgs) {
    const { org, actor } = owner(this.$ctx);
    const runtime = runtimeOfContext(this.$ctx);
    const { config, provider, scope } = billing(runtime);
    const customer = (await store(runtime).account(org))?.customer;
    const id = z
      .string()
      .max(255)
      .regex(/^[A-Za-z0-9_]+$/)
      .parse(args.checkoutId);
    if (!customer || !config.plans.some((p) => p.price === args.price)) {
      throw Error("Unknown checkout");
    }
    const checkoutKey = key(scope, org, actor, args.price, z.uuid().parse(args.requestId));
    if (
      provider.checkoutMode === "embedded" &&
      !(await store(runtime).checkouts.matches(customer, id, checkoutKey))
    ) {
      throw Error("Unknown checkout");
    }
    return provider.checkoutStatus(customer, id, checkoutKey);
  }

  async billingPendingCheckout() {
    const { org, actor } = owner(this.$ctx);
    const runtime = runtimeOfContext(this.$ctx);
    if (!runtime.services.billing) {
      return null;
    }
    const { config, provider, scope } = billing(runtime);
    const repo = store(runtime);
    const customer = (await repo.account(org))?.customer;
    if (!customer) {
      return null;
    }
    const catalog = subscriptionPlans(config);
    let subscribed: boolean | undefined;
    for (const row of await repo.checkouts.recent(customer)) {
      // A previous owner's attempt stays private to that owner.
      if (!row.requestId || row.key !== key(scope, org, actor, row.price, row.requestId)) {
        continue;
      }
      // Paying this attempt would add a second subscription.
      if (catalog.has(row.price) && (subscribed ??= await hasSubscription(provider, customer))) {
        continue;
      }
      const session = await provider.resume(customer, row.id, row.key);
      if (session) {
        return {
          requestId: row.requestId,
          price: row.price,
          quantity: row.quantity,
          createdAt: apiTimestamp(row.createdAt),
          session,
        };
      }
    }
    return null;
  }

  async billingDebts() {
    const { org } = owner(this.$ctx);
    const runtime = runtimeOfContext(this.$ctx);
    if (!runtime.services.billing) {
      return [];
    }
    const { provider } = billing(runtime);
    const repo = store(runtime);
    const customer = (await repo.account(org))?.customer;
    if (!customer) {
      return [];
    }
    const debts = [];
    for (const debt of await provider.debts(customer)) {
      if (
        provider.checkoutMode === "embedded" &&
        !(await repo.checkouts.matches(customer, debt.id, debt.checkoutKey))
      ) {
        continue;
      }
      debts.push({
        id: debt.id,
        amount: String(debt.amountMinor),
        currency: debt.currency,
        createdAt: debt.createdAt,
        url: debt.url,
      });
    }
    return debts
      .sort((a, b) => instant(a.createdAt).localeCompare(instant(b.createdAt)))
      .map((debt) => ({ ...debt, createdAt: apiTimestamp(debt.createdAt) }));
  }

  async billingInvoice({ purchaseId }: QueryBillingInvoiceArgs) {
    const { org } = owner(this.$ctx);
    const runtime = runtimeOfContext(this.$ctx);
    const repo = store(runtime);
    const account = await repo.account(org);
    const unpaid = account?.subscriptions.some((sub) => sub.unpaidUpgrade?.invoice === purchaseId);
    if (!account?.customer || !(unpaid || (await repo.hasPurchase(org, purchaseId)))) {
      throw Error("Unknown invoice");
    }
    return billing(runtime).provider.invoice(account.customer, purchaseId);
  }

  async billingAccount() {
    const { org, email } = owner(this.$ctx);
    const runtime = runtimeOfContext(this.$ctx);
    if (!runtime.services.billing) {
      return null;
    }
    const { config } = billing(runtime);
    const { account, credits, purchases, checkoutMismatch } = await store(runtime).details(org);
    const { name: providerName, uniqueEmail } = providerDefinition(config.provider);
    const catalog = subscriptionPlans(config);
    const labels = new Map(config.plans.map((plan) => [plan.price, plan.label]));
    const overdueSince = account?.overdue_since ?? null;
    return {
      email: account?.billing_email ?? email,
      ownerName: this.$ctx.adminContext?.user.name,
      provider: config.provider,
      providerName,
      uniqueEmail,
      sandbox: config.environment === "sandbox",
      platform: config.platform,
      plans: config.plans.map((plan) => ({
        ...plan,
        priority: plan.kind === "subscription" ? plan.priority : null,
        perSeat: plan.kind === "subscription" && !!plan.perSeat,
      })),
      credits,
      connected: !!account?.customer,
      overdue: !!account?.overdue,
      overdueSince: apiTimestamp(overdueSince),
      graceEndsAt:
        overdueSince && config.overdue ? apiTimestamp(graceEnd(config, overdueSince)) : null,
      needsReview:
        checkoutMismatch ||
        !!account?.review.length ||
        !!Object.keys(account?.purchase_reviews ?? {}).length,
      checkoutMismatch,
      awaitingDelivery:
        !!account?.pending ||
        (config.platform === "broker" &&
          !!account?.customer &&
          !account.synchronized &&
          !account.review.length),
      syncedAt: apiTimestamp(account?.synced_at),
      subscriptions: (account?.subscriptions ?? []).map((sub) => {
        const item = Math.max(
          sub.prices.findIndex((price) => catalog.has(price)),
          0,
        );
        const scheduled = scheduledChange(sub, account?.plan_change);
        return {
          ...sub,
          endsAt: apiTimestamp(sub.endsAt),
          quantity: sub.quantities?.[item] ?? 1,
          scheduled: scheduled && { ...scheduled, at: apiTimestamp(scheduled.at) },
          unpaidUpgrade: sub.unpaidUpgrade ?? null,
        };
      }),
      purchases: purchases.map((p) => ({
        ...p,
        paidAt: apiTimestamp(p.paidAt),
        lines: p.lines.map(({ price, quantity }) => ({
          price,
          quantity,
          label: labels.get(price) ?? null,
        })),
      })),
    };
  }
}
