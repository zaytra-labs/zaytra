import { ServiceWorkflow, runtimeOf, TransactionalStep } from "@zaytra/service-framework";
import { Workflow, ChildWorkflowStep } from "@zaytra/service-runtime";
import type { Event } from "../domain.js";
import { enqueue, local, store } from "../context.js";

import type { Fact } from "../lifecycle.js";
type Delivery = { scope: string; event: Event } | { scope: string; fact: Fact };
export class Receive extends ServiceWorkflow<Delivery, void> {
  @Workflow("receive", {
    execution: "direct",
    serviceAccess: { callers: ["billing"], scope: "instance" },
  })
  async run(input: Delivery) {
    const org = await this.persist(input);
    if (org) {
      await this.start(
        org,
        "fact" in input ? "platform:" + input.fact.eventId : input.event.id,
        "event" in input,
      );
    }
  }

  @ChildWorkflowStep()
  private async start(org: string, id: string, receiptsOnly: boolean) {
    await enqueue(runtimeOf(this), org, "event:" + id, false, receiptsOnly);
  }

  @TransactionalStep()
  private async persist(input: Delivery) {
    const runtime = runtimeOf(this);
    local(runtime, input.scope);
    if ("fact" in input) {
      const org = input.fact.payload.organizationId;
      return (await store(runtime).notice(org, input.fact)) ? org : null;
    }
    return store(runtime).receive(input.event);
  }
}
