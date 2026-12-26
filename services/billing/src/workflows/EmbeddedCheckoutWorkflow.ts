import { ServiceWorkflow, runtimeOf, TransactionalStep } from "@zaytra/service-framework";
import { Workflow } from "@zaytra/service-runtime";
import { SideEffectStep } from "@zaytra/workflow-runtime";
import { local, store } from "../context.js";
import { checkoutPlan, type Session } from "../domain.js";

type Input = {
  organizationId: string;
  scope: string;
  price: string;
  checkoutKey: string;
  requestId?: string;
  // Confirmed by the owner. The first claim of the attempt keeps it.
  quantity: number;
};
export class EmbeddedCheckout extends ServiceWorkflow<Input, Session> {
  @Workflow("embeddedCheckout", {
    execution: "queued",
    queue: "background_operations",
    partition: "organization",
    group: "operations",
    serviceAccess: { callers: ["billing"], scope: "organization" },
  })
  async run(input: Input) {
    const { session, customer } = await this.create(input);
    await this.link(input, customer, session.checkoutId);
    return session;
  }

  @SideEffectStep()
  private async create(input: Input) {
    const runtime = runtimeOf(this);
    const b = local(runtime, input.scope);
    const account = await store(runtime).account(input.organizationId);
    const plan = checkoutPlan(b.config, input.price);
    if (!account?.customer || !plan || b.provider.checkoutMode !== "embedded") {
      throw Error("Checkout unavailable");
    }
    const { attempt, quantity } = await store(runtime).checkouts.claim(
      input.organizationId,
      account.customer,
      input.checkoutKey,
      input.price,
      input.quantity,
      input.requestId ?? null,
    );
    if (quantity !== input.quantity) {
      throw Error("Checkout quantity changed");
    }
    const session = await b.provider.checkout(
      account.customer,
      plan,
      input.checkoutKey,
      attempt,
      quantity,
    );
    return { session, customer: account.customer };
  }

  @TransactionalStep()
  private async link(input: Input, customer: string, checkoutId: string) {
    const runtime = runtimeOf(this);
    local(runtime, input.scope);
    await store(runtime).checkouts.link(
      input.organizationId,
      customer,
      input.checkoutKey,
      checkoutId,
    );
  }
}
