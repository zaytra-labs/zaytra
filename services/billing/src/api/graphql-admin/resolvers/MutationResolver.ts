import type { MutationBillingCheckoutArgs, MutationBillingPortalArgs } from "../generated/types.js";
import { ServiceResolver, runtimeOfContext } from "@zaytra/service-framework";
import { z } from "zod";
import { billing } from "../../../billing.js";
import { checkoutPlan, key } from "../../../domain.js";
import { orgContext, identity, enqueue, store } from "../../../context.js";
import { billingReturnUrl, owner } from "../owner.js";

export class MutationResolver extends ServiceResolver {
  async billingCheckout({ price, requestId, orgName, billingEmail }: MutationBillingCheckoutArgs) {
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
    const returnUrl =
      b.provider.checkoutMode === "redirect"
        ? billingReturnUrl(b.config.returnUrl, orgName) + "?billingRequest=" + requestId
        : b.config.returnUrl;
    if (b.platform) {
      const current = await b.platform.observe(org);
      if (!current.active || current.org.ownerUserId !== actor || current.org.effectiveSuspended) {
        throw Error("Organization is unavailable");
      }
    }
    const customer = await runtime.broker.runWorkflow<string>(
      "billing.customer",
      { organizationId: org, scope: b.scope, email: contact },
      identity(b.scope, "customer", { org, actor, contact: key(contact) }),
      orgContext(org),
    );
    const checkoutKey = key(b.scope, org, actor, price, requestId);
    // Hosted links are returned only to this request, outside durable workflow history.
    if (b.provider.checkoutMode === "redirect") {
      return b.provider.checkout(customer, plan, checkoutKey, returnUrl);
    }
    return runtime.broker.runWorkflow(
      "billing.embeddedCheckout",
      { organizationId: org, scope: b.scope, price, checkoutKey },
      identity(b.scope, "embeddedCheckout", { org, checkoutKey }),
      orgContext(org),
    );
  }

  async billingPortal({ orgName }: MutationBillingPortalArgs) {
    const { org, actor } = owner(this.$ctx);
    const runtime = runtimeOfContext(this.$ctx);
    const b = billing(runtime);
    const account = await store(runtime).account(org);
    if (!account?.customer) {
      throw Error("No billing account");
    }
    if (b.platform) {
      const current = await b.platform.observe(org);
      if (!current.active || current.org.ownerUserId !== actor || current.org.effectiveSuspended) {
        throw Error("Management unavailable");
      }
    }
    const returnUrl =
      b.provider.checkoutMode === "redirect"
        ? billingReturnUrl(b.config.returnUrl, orgName)
        : b.config.returnUrl;
    return { url: await b.provider.portal(account.customer, returnUrl) };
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
