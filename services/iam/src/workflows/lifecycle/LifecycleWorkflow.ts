import { Inject, Injectable } from "@nestjs/common";
import {
  BrokerWorkflows,
  ChildWorkflowStep,
  InjectBroker,
  ServiceBroker,
  retryDurableOperation,
  Workflow,
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import { Kernel } from "../../kernel/Kernel.js";
import { type Fact, type Decision } from "../../services/lifecycle/transitions.js";
import { applyLifecycle, settleLifecycle } from "../../services/lifecycle/application.js";
import type { LifecycleInput, LifecycleResult } from "../../services/lifecycle/contracts.js";
import { publishLifecycle } from "../../services/lifecycle/events.js";
import { CommandEffects } from "../CommandEffects.js";
import { TransactionalStep } from "../IamTransactionalStep.js";

// The only issuer is IAM. An authenticated broker action or GraphQL request binds the
// principal before enqueue. Steps retain the original binding through recovery.
export abstract class LifecycleWorkflow<
  TInput = LifecycleInput,
  TOutput = LifecycleResult,
> extends BrokerWorkflows<TInput, TOutput> {
  constructor(
    broker: ServiceBroker,
    readonly transactionKernel: Kernel,
  ) {
    super(broker);
  }

  protected async execute(input: LifecycleInput, ctx?: WorkflowExecutionContext) {
    if (
      ctx?.callerService !== "iam" ||
      ctx.scope.kind !== "instance" ||
      ctx.scope.instanceId !== this.transactionKernel.workflow.instanceId ||
      !ctx.commandId ||
      !ctx.requestHash ||
      ctx.authorization
    ) {
      throw Error("FORBIDDEN");
    }
    const { result, fact } = await this.apply(input, ctx);
    if (fact) {
      await this.complete(fact, ctx);
    }
    return result;
  }

  protected async complete(fact: Fact, ctx: WorkflowExecutionContext) {
    await new CommandEffects(this.transactionKernel, ctx).run("lifecycle", () =>
      retryDurableOperation(() => this.publish(fact, ctx.commandId!)),
    );
    await retryDurableOperation(() => this.settle(ctx.commandId!));
  }

  @TransactionalStep()
  private apply(input: LifecycleInput, ctx: WorkflowExecutionContext) {
    return applyLifecycle(this.transactionKernel, input, ctx);
  }

  @ChildWorkflowStep()
  private publish(fact: Fact, id: string) {
    return publishLifecycle(this.broker, this.transactionKernel.workflow.instanceId, id, fact);
  }

  @TransactionalStep()
  private async settle(commandId: string) {
    await settleLifecycle(this.transactionKernel, commandId);
  }
}

@Injectable()
export class TenantLifecycleWorkflow extends LifecycleWorkflow {
  constructor(@InjectBroker("iam") broker: ServiceBroker, @Inject(Kernel) kernel: Kernel) {
    super(broker, kernel);
  }
  @Workflow("tenantLifecycle")
  run(input: LifecycleInput, ctx?: WorkflowExecutionContext) {
    if (input.change.kind === "delete") {
      throw Error("Invalid lifecycle command");
    }
    return this.execute(input, ctx);
  }
}

/** Resume publication with the original command identity. Never repeat admission or mutation. */
@Injectable()
export class RecoverLifecycleWorkflow extends LifecycleWorkflow<
  { commandId: string; requestHash: string },
  void
> {
  constructor(@InjectBroker("iam") broker: ServiceBroker, @Inject(Kernel) kernel: Kernel) {
    super(broker, kernel);
  }

  @Workflow("recoverLifecycle")
  async run(original: { commandId: string; requestHash: string }, ctx?: WorkflowExecutionContext) {
    if (
      ctx?.callerService !== "iam" ||
      ctx.scope.kind !== "instance" ||
      ctx.scope.instanceId !== this.transactionKernel.workflow.instanceId ||
      ctx.authorization
    ) {
      throw Error("FORBIDDEN");
    }
    const binding = { ...ctx, commandId: original.commandId, requestHash: original.requestHash };
    const saved = await retryDurableOperation(() => this.saved(binding));
    if (saved?.value.fact) {
      await this.complete(saved.value.fact, binding);
    }
  }

  @TransactionalStep()
  private saved(ctx: WorkflowExecutionContext) {
    return this.transactionKernel.repository.commandResults.read<Decision>(ctx, "lifecycle");
  }
}
