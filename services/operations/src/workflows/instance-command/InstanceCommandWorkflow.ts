import { Inject, Injectable } from "@nestjs/common";
import {
  BrokerWorkflows,
  ChildWorkflowStep,
  InjectBroker,
  KernelError,
  ServiceBroker,
  SideEffectStep,
  Workflow,
  retryDurableOperation,
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import { Kernel, type PolicyFact } from "../../kernel/Kernel.js";
import {
  applyInstance,
  instanceChange,
  permission,
  type InstanceInput,
  type InstanceResult,
} from "../../kernel/Instance.js";
import { publishPolicy } from "../../kernel/policyPublication.js";
import { CommandEffects, TransactionalStep } from "../OperationsTransactionalStep.js";

@Injectable()
export class InstanceCommandWorkflow extends BrokerWorkflows<InstanceInput, InstanceResult> {
  constructor(
    @InjectBroker("operations") broker: ServiceBroker,
    @Inject(Kernel) readonly transactionKernel: Kernel,
  ) {
    super(broker);
  }

  @Workflow("instanceCommand")
  async run(input: InstanceInput, ctx?: WorkflowExecutionContext) {
    if (
      !ctx?.commandId ||
      ctx.callerService !== "operations" ||
      ctx.scope.kind !== "instance" ||
      ctx.scope.instanceId !== this.transactionKernel.instance ||
      ctx.authorization ||
      input.operator.service !== "operations" ||
      input.operator.target
    ) {
      throw new KernelError("FORBIDDEN", "FORBIDDEN");
    }
    const stored = await this.read(ctx);
    if (!stored) {
      await this.authorize(input);
    }
    const result = stored?.value ?? (await this.apply(ctx, input));
    await new CommandEffects(this.transactionKernel, ctx).run("policyAudit", () =>
      retryDurableOperation(() => this.publish(result.fact, ctx.commandId!)),
    );
    return result;
  }

  @TransactionalStep()
  private read(ctx: WorkflowExecutionContext) {
    return this.transactionKernel.commandResults.read<InstanceResult>(ctx, "instance");
  }
  @SideEffectStep()
  private async authorize({ operator, change }: InstanceInput) {
    if (
      !(await this.broker.call<boolean>("iam.checkOperationsOperator", {
        operator,
        capability: permission(instanceChange.parse(change)),
      }))
    ) {
      throw new KernelError("FORBIDDEN", "FORBIDDEN");
    }
  }
  @TransactionalStep()
  private apply(ctx: WorkflowExecutionContext, input: InstanceInput) {
    return applyInstance(this.transactionKernel, ctx, input);
  }
  @ChildWorkflowStep()
  private publish(fact: PolicyFact, id: string) {
    return publishPolicy(this.broker, this.transactionKernel.instance, fact, id);
  }
}
