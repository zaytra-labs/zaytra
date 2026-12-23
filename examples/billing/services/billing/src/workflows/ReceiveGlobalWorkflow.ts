import { ServiceWorkflow, TransactionalStep } from "zaytra/service";
import { Workflow, ChildWorkflowStep } from "zaytra/runtime";
import type { Notice } from "../contracts.js";
import { enqueue } from "../intake.js";

export class ReceiveGlobalWorkflow extends ServiceWorkflow<Notice, void> {
  @Workflow("receiveGlobal", {
    queue: "background_operations",
    partition: "global",
    partitionDiscriminatorPath: "org",
    serviceAccess: { callers: ["billing"], scope: "instance" },
  })
  async run(notice: Notice) {
    if (notice.instance !== this.ctx.scope.instanceId) throw Error("Instance mismatch");
    if (await this.store(notice)) await this.start(notice);
  }
  @TransactionalStep()
  private async store(notice: Notice) {
    return (await this.repos.ledger.receive([notice])).length > 0;
  }
  @ChildWorkflowStep()
  private async start(notice: Notice) {
    await enqueue(this.broker, notice);
  }
}
