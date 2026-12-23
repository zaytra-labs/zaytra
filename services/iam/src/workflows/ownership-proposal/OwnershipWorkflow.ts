import { Injectable, Inject } from "@nestjs/common";
import {
  BrokerWorkflows,
  ChildWorkflowStep,
  InjectBroker,
  ServiceBroker,
  Workflow,
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import { Kernel } from "../../kernel/Kernel.js";
import { TransactionalStep } from "../IamTransactionalStep.js";
import { publishOperatorFact, type Applied } from "../../services/OperatorFacts.js";
import { CommandEffects } from "../CommandEffects.js";
import { applyOwnershipRequest } from "../../services/ownershipRequest.js";
import type { OwnershipReply as Reply, OwnershipInput as Input } from "./dto/index.js";

@Injectable()
export class OwnershipWorkflow extends BrokerWorkflows<Input, Reply> {
  constructor(
    @InjectBroker("iam") broker: ServiceBroker,
    @Inject(Kernel) readonly transactionKernel: Kernel,
  ) {
    super(broker);
  }
  @Workflow("ownershipProposal")
  async run(input: Input, ctx?: WorkflowExecutionContext) {
    if (ctx?.callerService !== "iam" || ctx.scope.kind !== "instance" || !ctx.commandId) {
      throw Error("FORBIDDEN");
    }
    const result = await this.apply(input, ctx);
    if ("rejection" in result) {
      return result;
    }
    const { id, fact } = result;
    await new CommandEffects(this.transactionKernel, ctx).run("ownershipAudit", () =>
      this.publish(fact, ctx.commandId!),
    );
    return { id };
  }
  @ChildWorkflowStep()
  private publish(fact: Applied, commandId: string) {
    return publishOperatorFact(
      fact,
      this.broker,
      this.transactionKernel.workflow.instanceId,
      commandId,
    );
  }
  @TransactionalStep()
  private async apply({ auth, request }: Input, ctx: WorkflowExecutionContext) {
    return applyOwnershipRequest(this.transactionKernel, ctx, auth, request);
  }
}
