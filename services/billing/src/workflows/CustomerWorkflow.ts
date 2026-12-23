import { ServiceWorkflow, runtimeOf, TransactionalStep } from "@zaytra/service-framework";
import { Workflow } from "@zaytra/service-runtime";
import { SideEffectStep } from "@zaytra/workflow-runtime";
import { local, store } from "../context.js";
type Input = { organizationId: string; scope: string; email: string };

export class Customer extends ServiceWorkflow<Input, string> {
  @Workflow("customer", {
    execution: "queued",
    queue: "background_operations",
    partition: "organization",
    group: "operations",
    serviceAccess: { callers: ["billing"], scope: "organization" },
  })
  async run(input: Input) {
    const account = await this.reserve(input);
    if (account.customer) {
      return account.customer;
    }
    const customer = await this.provision(input, account.binding);
    await this.bind(input, customer);
    return customer;
  }
  @TransactionalStep()
  private async reserve(input: Input) {
    const runtime = runtimeOf(this);
    local(runtime, input.scope);
    const { binding, customer } = await store(runtime).reserve(input.organizationId);
    return { binding, customer };
  }
  @SideEffectStep()
  private async provision(input: Input, binding: string) {
    return local(runtimeOf(this), input.scope).provider.customer(binding, input.email);
  }
  @TransactionalStep()
  private async bind(input: Input, customer: string) {
    const runtime = runtimeOf(this);
    local(runtime, input.scope);
    await store(runtime).bind(input.organizationId, customer, input.email);
  }
}
