import { Injectable, Inject } from "@nestjs/common";
import {
  BrokerWorkflows,
  InjectBroker,
  ServiceBroker,
  Workflow,
  ChildWorkflowStep,
  SideEffectStep,
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import { publishPolicy } from "../../kernel/policyPublication.js";
import { readCommand } from "../../kernel/Delivery.js";
import { publishAssignment } from "../../kernel/assignmentPublication.js";
import {
  Kernel,
  changeCapability,
  type AssignmentEvent,
  type PolicyFact,
} from "../../kernel/Kernel.js";
import type { TargetStatus } from "../../kernel/TargetStatus.js";
import { TransactionalStep, CommandEffects } from "../OperationsTransactionalStep.js";
import type {
  ApplyEntitlementsInput as Request,
  ApplyEntitlementsResult as Result,
} from "./dto/index.js";

@Injectable()
export class ApplyEntitlementsWorkflow extends BrokerWorkflows<Request, Result> {
  constructor(
    @InjectBroker("operations") broker: ServiceBroker,
    @Inject(Kernel) readonly transactionKernel: Kernel,
  ) {
    super(broker);
  }
  @Workflow("applyEntitlements")
  async run(input: Request, ctx?: WorkflowExecutionContext) {
    if (
      !ctx?.commandId ||
      ctx.scope.kind !== "instance" ||
      ctx.scope.instanceId !== this.transactionKernel.instance
    ) {
      throw Error("Missing execution");
    }
    const { change, operator, principal } = input;
    if (ctx.callerService === "iam") {
      if (!["cancel", "provision"].includes(change.kind) || operator || principal !== "iam") {
        throw Error("FORBIDDEN");
      }
    } else if (
      ctx.callerService !== "operations" ||
      (!operator &&
        (!this.transactionKernel.config.integrations.includes(principal) ||
          change.kind !== "assign"))
    ) {
      throw Error("FORBIDDEN");
    }
    const stored = await this.read(ctx);
    const proof = stored ? undefined : await this.authorize(input);
    const result = stored?.value ?? (await this.apply(input, ctx, proof));
    if ("state" in result) {
      return result;
    }
    const effects = new CommandEffects(this.transactionKernel, ctx);
    const { initial, event, fact } = result;
    if (fact) {
      await effects.run("policyAudit", () => this.publishPolicy(fact, ctx.commandId!));
    }
    if (initial) {
      await effects.run("publishInitial", async () => {
        await this.publish(initial);
        await this.initialPublished(initial);
      });
    }
    if (event) {
      await effects.run("publish", () => this.publish(event));
    }

    return result;
  }
  @TransactionalStep()
  private read(ctx: WorkflowExecutionContext) {
    return readCommand<Result>(this.transactionKernel, ctx);
  }
  @SideEffectStep()
  private async authorize({ operator, change: c }: Request) {
    if (operator) {
      const capability = changeCapability(c.kind);
      if (
        !(await this.broker.call<boolean>("iam.checkOperationsOperator", { operator, capability }))
      ) {
        throw Error("FORBIDDEN");
      }
    }
    if (c.kind === "assign") {
      const projectIds = c.overrides?.flatMap((o) => (o.projectId ? [o.projectId] : [])) ?? [];
      const result = await this.broker.call<TargetStatus>("iam.entitlementTarget", {
        target: c.target,
        projectIds,
      });
      if (result.status !== "active") {
        throw Error("INVALID_TARGET");
      }
      return result.provision;
    }
    return undefined;
  }
  @TransactionalStep()
  private apply(request: Request, ctx: WorkflowExecutionContext, proof?: string | null) {
    return this.transactionKernel.apply(request, ctx, proof);
  }
  @ChildWorkflowStep()
  private async publishPolicy(fact: PolicyFact, commandId: string) {
    const instanceId = this.transactionKernel.instance;
    return publishPolicy(this.broker, instanceId, fact, commandId);
  }
  @ChildWorkflowStep()
  private publish(event: AssignmentEvent) {
    return publishAssignment(this.broker, event);
  }
  @TransactionalStep()
  private initialPublished(event: AssignmentEvent) {
    return this.transactionKernel.initialPublished(event);
  }
}
