import { apiTimestamp } from "@zaytra/graphql-admin-foundation";
import type {
  MutationBillingCheckoutArgs,
  MutationBillingPlanChangeArgs,
  MutationBillingPlanKeepArgs,
  MutationBillingPortalArgs,
} from "../generated/types.js";
import { ServiceResolver, runtimeOfContext } from "@zaytra/service-framework";
import { z } from "zod";
import { hostedCheckout, startCheckout } from "../../../application/checkout.js";
import { exclusive } from "../../../application/exclusive.js";
import { changePlan, keepPlan } from "../../../application/plan-change.js";
import { billing, type Billing } from "../../../billing.js";
import { checkoutPlan, key, subscriptionPlans, type Session } from "../../../domain.js";
import { orgContext, identity, enqueue, store } from "../../../context.js";
import { refuse } from "../../../refusal.js";
import { owner, returnAddress } from "../owner.js";

async function requireAvailable(b: Billing, org: string, actor: string, message: string) {
  if (!b.platform) {
    return;
  }
  const current = await b.platform.observe(org);
  if (!current.active || current.org.ownerUserId !== actor || current.org.effectiveSuspended) {
    throw Error(message);
  }
}

export class MutationResolver extends ServiceResolver {
  async billingCheckout({
    price,
    requestId,
    orgName,
    billingEmail,
    returnTo,
    expectedQuantity,
  }: MutationBillingCheckoutArgs) {
    const { org, email, actor } = owner(this.$ctx);
    const runtime = runtimeOfContext(this.$ctx);
    const b = billing(runtime);
    const plan = checkoutPlan(b.config, price);
    const contact = z
      .string()
      .trim()
      .max(254)
      .email()
      .parse(billingEmail ?? email);
    if (!plan || !z.string().uuid().safeParse(requestId).success) {
      throw Error("Invalid checkout");
    }
    // An embedded checkout stays on the page that opened it.
    const returnUrl =
      b.provider.checkoutMode === "redirect"
        ? new URL(returnAddress(b.config, returnTo, orgName))
        : new URL(b.config.returnUrl);
    returnUrl.searchParams.set("billingRequest", requestId);
    await requireAvailable(b, org, actor, "Organization is unavailable");
    const customer = await runtime.broker.runWorkflow<string>(
      "billing.customer",
      { organizationId: org, scope: b.scope, email: contact },
      identity(b.scope, "customer", { org, actor, contact: key(contact) }),
      orgContext(org),
    );
    const checkoutKey = key(b.scope, org, actor, price, requestId);
    const repo = store(runtime);
    const { provider } = b;
    // Hosted links are returned only to this request, outside durable workflow history.
    const create = (quantity: number): Promise<Session> =>
      provider.checkoutMode === "redirect"
        ? hostedCheckout(provider, repo.checkouts, {
            org,
            customer,
            plan,
            key: checkoutKey,
            requestId,
            returnUrl: returnUrl.href,
            quantity,
          })
        : runtime.broker.runWorkflow<Session>(
            "billing.embeddedCheckout",
            { organizationId: org, scope: b.scope, price, checkoutKey, requestId, quantity },
            identity(b.scope, "embeddedCheckout", { org, checkoutKey, quantity }),
            orgContext(org),
          );
    const session = await exclusive(repo, org, (guard) =>
      startCheckout(
        provider,
        repo.checkouts,
        {
          customer,
          plan,
          key: checkoutKey,
          expectedQuantity: expectedQuantity ?? null,
          subscriptionPrices: [...subscriptionPlans(b.config).keys()],
        },
        guard,
        async () => (plan.kind === "subscription" && plan.perSeat ? b.quantity(org) : 1),
        create,
      ),
    );
    return session ?? refuse("BILLING_BUSY");
  }

  async billingPortal({ orgName, returnTo }: MutationBillingPortalArgs) {
    const { org, actor } = owner(this.$ctx);
    const runtime = runtimeOfContext(this.$ctx);
    const b = billing(runtime);
    const account = await store(runtime).account(org);
    if (!account?.customer) {
      throw Error("No billing account");
    }
    await requireAvailable(b, org, actor, "Management unavailable");
    const returnUrl =
      b.provider.checkoutMode === "redirect"
        ? returnAddress(b.config, returnTo, orgName)
        : b.config.returnUrl;
    return { url: await b.provider.portal(account.customer, returnUrl) };
  }

  private async planTarget() {
    const { org, actor } = owner(this.$ctx);
    const runtime = runtimeOfContext(this.$ctx);
    const b = billing(runtime);
    await requireAvailable(b, org, actor, "Management unavailable");
    const repo = store(runtime);
    const customer = (await repo.account(org))?.customer;
    if (!customer) {
      return refuse("PLAN_CHANGE_UNAVAILABLE");
    }
    return { runtime, b, repo, org, actor, customer };
  }

  async billingPlanChange({ price, requestId }: MutationBillingPlanChangeArgs) {
    const request = z.uuid().parse(requestId);
    const { runtime, b, repo, org, actor, customer } = await this.planTarget();
    const operation = key(b.scope, org, actor, "plan-change", price ?? "", request);
    const result = await exclusive(repo, org, (guard) =>
      changePlan(b, repo, { org, customer }, price ?? null, operation, guard),
    );
    if (!result) {
      return refuse("BILLING_BUSY");
    }
    await enqueue(runtime, org, "plan-change:" + request);
    return { ...result, effectiveAt: apiTimestamp(result.effectiveAt) };
  }

  async billingPlanKeep({ requestId }: MutationBillingPlanKeepArgs) {
    const request = z.uuid().parse(requestId);
    const { runtime, b, repo, org, actor, customer } = await this.planTarget();
    const operation = key(b.scope, org, actor, "plan-keep", request);
    const result = await exclusive(repo, org, async (guard) => ({
      changed: await keepPlan(b, repo, { org, customer }, operation, guard),
    }));
    if (!result) {
      return refuse("BILLING_BUSY");
    }
    await enqueue(runtime, org, "plan-keep:" + request);
    return result.changed;
  }

  async billingRefresh() {
    const { org } = owner(this.$ctx);
    const runtime = runtimeOfContext(this.$ctx);
    const account = await store(runtime).account(org);
    if (!account?.customer) {
      return false;
    }
    await enqueue(runtime, org, "manual:" + Math.floor(this.$ctx.requestTimestamp / 30000));
    return true;
  }
}
