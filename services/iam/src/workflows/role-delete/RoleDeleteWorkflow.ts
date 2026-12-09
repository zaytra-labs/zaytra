import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { Inject, Injectable } from "@nestjs/common";
import { aggregateMutationAudit } from "@zaytra/event-contracts";
import {
  eventWorkflowContext,
  BrokerWorkflows,
  ChildWorkflowStep,
  DBOS,
  InjectBroker,
  Policy,
  ServiceBroker,
  Workflow,
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import { emitPlatformEvent } from "@zaytra/service-runtime/platform";
import { Kernel } from "../../kernel/Kernel.js";
import { TransactionalStep } from "../IamTransactionalStep.js";
import type { RoleDeleteResult, RoleDeleteWorkflowInput } from "./dto/index.js";
import { RoleDeleteScript } from "./scripts/index.js";

@Injectable()
export class RoleDeleteWorkflow extends BrokerWorkflows<RoleDeleteWorkflowInput, RoleDeleteResult> {
  constructor(
    @InjectBroker("iam") broker: ServiceBroker,
    @Inject(Kernel) private readonly kernel: Kernel,
  ) {
    super(broker);
  }

  get transactionKernel(): Kernel {
    return this.kernel;
  }

  @Workflow("roleDelete")
  @Policy<RoleDeleteWorkflowInput>({
    resource: "org.roles",
    action: "admin",
    organizationId: (_self, input) => input.organizationId,
  })
  run(
    input: RoleDeleteWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<RoleDeleteResult> {
    return this.kernel.runWithWorkflowContext(
      input.context,
      async () => {
        const result = await this.remove(input);
        if (!result.deletedRoleId || !result.deletedRoleName || result.userErrors.length > 0) {
          return result;
        }
        await this.emitDeleted(input, workflowContext);
        return result;
      },
      workflowContext,
    );
  }

  @TransactionalStep()
  private remove(input: RoleDeleteWorkflowInput): Promise<RoleDeleteResult> {
    return this.kernel.runScript(RoleDeleteScript, input, input.context);
  }

  @ChildWorkflowStep()
  private async emitDeleted(
    input: RoleDeleteWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    await emitPlatformEvent(
      this.broker,
      {
        eventType: "roleDeleted",
        payload: {
          projectId: input.organizationId,
          roleId: input.roleId,
          audit: lifecycleAudit(
            "roleDeleted",
            "DELETE",
            "roleDelete",
            input.organizationId,
            input.roleId,
          ),
        },
        context: { organizationId: input.organizationId, userId: input.context.userId },
        subject: { type: GlobalIdEntity.Role, id: input.roleId },
        actor: { type: "user", id: input.context.userId },
        emitKey: `role:${input.roleId}`,
      },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "emitRoleDeleted",
        callId: input.roleId,
        organizationId: input.organizationId,
      },
      { workflowContext: eventWorkflowContext(input.organizationId, workflowContext) },
    );
  }
}

function lifecycleAudit(
  eventType: "roleDeleted",
  action: "DELETE",
  command: string,
  organizationId: string,
  roleId: string,
) {
  return aggregateMutationAudit(eventType, {
    projectId: organizationId,
    action,
    command,
    aggregate: { type: GlobalIdEntity.Role, id: roleId },
    operations: [
      {
        position: 0,
        type: command,
        action,
        target: { type: GlobalIdEntity.Role, id: roleId },
        changes: [],
      },
    ],
  });
}
