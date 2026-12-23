import type { IAM } from "@zaytra/broker-contracts";
import { ServiceWorkflow, runtimeOf, TransactionalStep } from "@zaytra/service-framework";
import { Workflow, ChildWorkflowStep, SideEffectStep } from "@zaytra/service-runtime";
import { enqueue, local, store } from "../context.js";

type Input = { scope: string; bucket: string; broker: boolean };

export class RefreshGlobalWorkflow extends ServiceWorkflow<Input, void> {
  @Workflow("refreshGlobal", {
    execution: "queued",
    queue: "background_maintenance",
    partition: "global",
    group: "maintenance",
    serviceAccess: { callers: ["billing"], scope: "instance" },
  })
  async run(input: Input) {
    // Resume outstanding commands before continuing a scan. Detached mode sweeps all customers.
    let after = "";
    for (;;) {
      const customers = await this.customers(input, after);
      if (!customers.length) {
        break;
      }
      for (const { org } of customers) {
        await this.start(org, input.bucket);
        after = org;
      }
    }
    if (!input.broker) {
      return;
    }
    let cursor = await this.cursor(input);
    do {
      const page = await this.readPage(cursor);
      const linked = await this.save(input, page.items);
      for (const org of linked) {
        await this.start(org, "scan:" + input.bucket);
      }
      cursor = page.nextCursor;
      await this.advance(input, cursor);
    } while (cursor);
  }

  @ChildWorkflowStep()
  private async start(org: string, bucket: string) {
    await enqueue(runtimeOf(this), org, "refresh:" + bucket);
  }
  @TransactionalStep()
  private async customers(input: Input, after: string) {
    local(runtimeOf(this), input.scope);
    return store(runtimeOf(this)).page(after, input.broker);
  }
  @TransactionalStep()
  private async cursor(input: Input) {
    local(runtimeOf(this), input.scope);
    return store(runtimeOf(this)).cursor();
  }
  @SideEffectStep()
  private async readPage(cursor: string | null) {
    return this.broker.call<IAM.ListOrganizationStatesResult>("iam.listOrganizationStates", {
      ...(cursor ? { cursor } : {}),
      limit: 50,
    });
  }
  @TransactionalStep()
  private async save(input: Input, items: IAM.OrganizationState[]) {
    const runtime = runtimeOf(this);
    local(runtime, input.scope);
    const linked: string[] = [];
    for (const org of items) {
      if (await store(runtime).notice(org.organizationId, undefined, org)) {
        linked.push(org.organizationId);
      }
    }
    return linked;
  }
  @TransactionalStep()
  private async advance(input: Input, cursor: string | null) {
    local(runtimeOf(this), input.scope);
    await store(runtimeOf(this)).advance(cursor);
  }
}
