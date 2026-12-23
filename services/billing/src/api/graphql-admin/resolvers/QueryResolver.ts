import type { QueryBillingCheckoutResultArgs } from "../generated/types.js";
import { ServiceResolver, runtimeOfContext } from "@zaytra/service-framework";
import { z } from "zod";
import { key } from "../../../domain.js";
import { billing } from "../../../billing.js";
import { store } from "../../../context.js";
import { owner } from "../owner.js";

export class QueryResolver extends ServiceResolver {
  async billingPricing() {
    owner(this.$ctx);
    const { config, provider } = billing(runtimeOfContext(this.$ctx));
    const plans = config.plans.filter((plan) => plan.availableForCheckout);
    return Promise.all(
      plans.map(async (plan) => ({
        price: plan.price,
        description: plan.description,
        features: plan.features,
        featured: plan.featured,
        quote: await provider.quote(plan).catch(() => null),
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

  async billingAccount() {
    const { org, email } = owner(this.$ctx);
    const runtime = runtimeOfContext(this.$ctx);
    if (!runtime.services.billing) {
      return null;
    }
    const { config } = billing(runtime);
    const { account, credits, purchases, checkoutMismatch } = await store(runtime).details(org);
    return {
      email: account?.billing_email ?? email,
      ownerName: this.$ctx.adminContext?.user.name,
      provider: config.provider,
      sandbox: config.environment === "sandbox",
      platform: config.platform,
      plans: config.plans,
      credits,
      connected: !!account?.customer,
      overdue: !!account?.overdue,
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
      syncedAt: account?.synced_at ? new Date(account.synced_at).toISOString() : null,
      subscriptions: account?.subscriptions ?? [],
      purchases: purchases.map((p) => ({
        ...p,
        paidAt: p.paidAt ? new Date(p.paidAt).toISOString() : null,
      })),
    };
  }
}
