import { z } from "zod";
import type { ServiceContext } from "zaytra/service";
import { receive } from "../../intake.js";
import { billing } from "../view.js";
import { requireOperator } from "../access.js";

function operator(ctx: ServiceContext, capability: "read" | "sync", targeted: boolean) {
  const services = billing(ctx);
  const actor = requireOperator(ctx, services.instance, capability, targeted);
  return { ...services, actor };
}

export default {
  Query: {
    billingOverview(_: unknown, _args: unknown, ctx: ServiceContext) {
      const { instance, ledger } = operator(ctx, "read", false);
      return ledger.dashboard(instance);
    },
    billingAccount(_: unknown, _args: unknown, ctx: ServiceContext) {
      const { view, actor } = operator(ctx, "read", true);
      return view(actor.target!.organizationId);
    },
    async billingDirectory(_: unknown, args: { cursor?: string | null }, ctx: ServiceContext) {
      const { ledger, instance, view } = operator(ctx, "read", false);
      const page = await ledger.page(
        instance,
        z
          .uuid()
          .nullable()
          .parse(args.cursor ?? null),
      );
      const items = await Promise.all(page.slice(0, 20).map((row) => view(row.org)));
      return {
        items: items.filter((item) => item !== null),
        next: page.length > 20 ? page[19]!.org : null,
      };
    },
  },
  Mutation: {
    async billingReconcile(
      _: unknown,
      { commandKey }: { commandKey: string },
      ctx: ServiceContext,
    ) {
      const { broker, instance, actor } = operator(ctx, "sync", true);
      const org = actor.target!.organizationId;
      await receive(broker, {
        instance,
        org,
        source: "operator",
        id: [actor.subject, org, z.uuid().parse(commandKey)].join("/"),
      });
      return true;
    },
  },
};
