import { apiTimestamp } from "@zaytra/graphql-admin-foundation";
import { creditReviews } from "../../domain.js";
import { z } from "zod";
import { runtimeOfContext, type ServiceContext } from "@zaytra/service-framework";
import { billing } from "../../billing.js";
import { enqueue, store } from "../../context.js";

function target(ctx: ServiceContext, capability: "read" | "sync") {
  const runtime = runtimeOfContext(ctx);
  const actor = ctx.operatorContext;
  if (
    !actor ||
    actor.service !== "billing" ||
    actor.instanceId !== runtime.broker.getWorkflowRegistry().instanceId ||
    !actor.capabilities.includes("billing.accounts:" + capability) ||
    !actor.target?.organizationId ||
    actor.target.projectId
  ) {
    throw Error("FORBIDDEN");
  }
  return { runtime, actor: actor.subject, org: actor.target.organizationId };
}
export default {
  Query: {
    async operatorBillingAccount(_: unknown, _args: unknown, ctx: ServiceContext) {
      const { runtime, org } = target(ctx, "read");
      if (!runtime.services.billing) {
        return null;
      }
      const row = await store(runtime).account(org);
      if (!row) {
        return null;
      }
      return {
        provider: billing(runtime).config.provider,
        connected: !!row.customer,
        desiredProfile: row.desired_profile,
        synchronized: !!billing(runtime).platform && row.synchronized && !row.pending,
        pending: !!row.pending,
        overdue: row.overdue,
        review: [...row.review, ...creditReviews(row.purchase_reviews)],
        syncedAt: apiTimestamp(row.synced_at),
      };
    },
  },
  Mutation: {
    async billingReconcile(_: unknown, args: { commandKey: string }, ctx: ServiceContext) {
      const { runtime, org, actor } = target(ctx, "sync");
      const cause = "operator:" + actor + ":" + z.uuid().parse(args.commandKey);
      await enqueue(runtime, org, cause, true);
      return true;
    },
  },
};
