import { Injectable } from "@nestjs/common";
import {
  BrokerWorkflows,
  ChildWorkflowStep,
  retryDurableOperation,
  InjectBroker,
  ServiceBroker,
  Workflow,
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import { Kernel } from "../kernel/Kernel.js";
import { TransactionalStep } from "./IamTransactionalStep.js";

import { CommandEffects } from "./CommandEffects.js";
import { applyOperatorCommand, type OperatorCommand } from "../services/OperatorCommand.js";
import {
  publishOperatorFact,
  checkpointOperatorCommand,
  type Applied,
  type Result,
} from "../services/OperatorFacts.js";
import {
  bootstrapOperator,
  acceptOperatorInvitation,
} from "../repositories/user/operatorAccess.js";

type Bootstrap = { userId: string; operatorId: string; digest: string };
type Acceptance = { invitationId: string };

@Injectable()
export class OperatorCommandWorkflow extends BrokerWorkflows<OperatorCommand, boolean> {
  constructor(@InjectBroker("iam") broker: ServiceBroker) {
    super(broker);
  }
  get transactionKernel() {
    return Kernel.getInstance();
  }

  @Workflow("operatorCommand")
  async run(input: OperatorCommand, execution?: WorkflowExecutionContext): Promise<boolean> {
    if (
      execution?.callerService !== "iam" ||
      execution.scope.kind !== "instance" ||
      execution.scope.instanceId !== this.transactionKernel.workflow.instanceId ||
      execution.authorization?.kind !== "operator"
    ) {
      throw new Error("OPERATOR_ACCESS_DENIED");
    }
    const result = await this.apply(input, execution, execution.authorization);
    const fact = result.fact;
    if (fact) {
      await new CommandEffects(this.transactionKernel, execution).run("operatorAccess", () =>
        retryDurableOperation(() => this.publish(fact, execution.commandId!)),
      );
    }
    return result.changed;
  }

  @TransactionalStep()
  private async apply(
    input: OperatorCommand,
    execution: WorkflowExecutionContext,
    auth: Extract<WorkflowExecutionContext["authorization"], { kind: "operator" }>,
  ): Promise<Result> {
    const repo = this.transactionKernel.repository;
    return checkpointOperatorCommand(repo.commandResults, execution, (capture) =>
      applyOperatorCommand(repo, auth, input, capture),
    );
  }

  @ChildWorkflowStep()
  private async publish(fact: Applied, commandId: string) {
    await publishOperatorFact(
      fact,
      this.broker,
      this.transactionKernel.workflow.instanceId,
      commandId,
    );
  }
}

@Injectable()
export class OperatorInvitationAcceptWorkflow extends BrokerWorkflows<Acceptance, boolean> {
  constructor(@InjectBroker("iam") broker: ServiceBroker) {
    super(broker);
  }
  get transactionKernel() {
    return Kernel.getInstance();
  }

  @Workflow("operatorInvitationAccept")
  async run(input: Acceptance, execution?: WorkflowExecutionContext): Promise<boolean> {
    if (
      execution?.callerService !== "iam" ||
      execution.scope.kind !== "instance" ||
      execution.scope.instanceId !== this.transactionKernel.workflow.instanceId ||
      execution.authorization?.kind !== "account"
    ) {
      throw new Error("OPERATOR_ACCESS_DENIED");
    }
    const result = await this.apply(input, execution, execution.authorization);
    const fact = result.fact;
    if (fact) {
      await new CommandEffects(this.transactionKernel, execution).run("operatorAccess", () =>
        retryDurableOperation(() => this.publish(fact, execution.commandId!)),
      );
    }
    return result.changed;
  }

  @TransactionalStep()
  private async apply(
    input: Acceptance,
    execution: WorkflowExecutionContext,
    auth: Extract<WorkflowExecutionContext["authorization"], { kind: "account" }>,
  ): Promise<Result> {
    const repo = this.transactionKernel.repository;
    return checkpointOperatorCommand(repo.commandResults, execution, async (capture) => {
      await acceptOperatorInvitation(repo.txManager, auth, input.invitationId, capture);
      return true;
    });
  }

  @ChildWorkflowStep()
  private async publish(fact: Applied, commandId: string) {
    await publishOperatorFact(
      fact,
      this.broker,
      this.transactionKernel.workflow.instanceId,
      commandId,
    );
  }
}

@Injectable()
export class OperatorBootstrapWorkflow extends BrokerWorkflows<Bootstrap, boolean> {
  constructor(@InjectBroker("iam") broker: ServiceBroker) {
    super(broker);
  }
  get transactionKernel() {
    return Kernel.getInstance();
  }

  @Workflow("operatorBootstrap")
  async run(input: Bootstrap, execution?: WorkflowExecutionContext): Promise<boolean> {
    if (
      execution?.callerService !== "iam" ||
      execution.scope.kind !== "instance" ||
      execution.scope.instanceId !== this.transactionKernel.workflow.instanceId ||
      execution.authorization ||
      !input.digest
    ) {
      throw new Error("OPERATOR_ACCESS_DENIED");
    }
    const result = await this.apply(input, execution);
    const fact = result.fact;
    if (fact) {
      await new CommandEffects(this.transactionKernel, execution).run("operatorAccess", () =>
        retryDurableOperation(() => this.publish(fact, execution.commandId!)),
      );
    }
    return result.changed;
  }

  @TransactionalStep()
  private async apply(input: Bootstrap, execution: WorkflowExecutionContext): Promise<Result> {
    const repo = this.transactionKernel.repository;
    return checkpointOperatorCommand(repo.commandResults, execution, (capture) =>
      bootstrapOperator(repo.txManager, input.userId, input.operatorId, capture, input.digest),
    );
  }

  @ChildWorkflowStep()
  private async publish(fact: Applied, commandId: string) {
    await publishOperatorFact(
      fact,
      this.broker,
      this.transactionKernel.workflow.instanceId,
      commandId,
    );
  }
}
