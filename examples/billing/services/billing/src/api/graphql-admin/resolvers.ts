import { z } from "zod";
import { tenant } from "../access.js";
import type { ServiceContext } from "zaytra/service";
import { assertOwner } from "../../provider/owner.js";
import { billing } from "../view.js";

function session(purpose: "checkout" | "portal") {
  return async (_: unknown, { commandKey }: { commandKey: string }, ctx: ServiceContext) => {
    const { org, user, owner } = tenant(ctx);
    if (!owner) throw Error("FORBIDDEN");
    const { broker, provider, instance } = billing(ctx);
    const key = z.uuid().parse(commandKey);
    await assertOwner(broker, org, user, purpose);
    const { url } = await provider.issue({ instance, org }, user, purpose, key);
    return url;
  };
}

export default {
  Query: {
    async myBilling(_: unknown, _args: unknown, ctx: ServiceContext) {
      const { org, owner } = tenant(ctx);
      const account = await billing(ctx).view(org);
      return account && { ...account, canManage: owner && account.providerStatus === "active" };
    },
  },
  Mutation: { billingCheckout: session("checkout"), billingPortal: session("portal") },
};
