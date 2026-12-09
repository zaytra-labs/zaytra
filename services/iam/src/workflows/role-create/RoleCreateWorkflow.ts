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
import type { RoleCreateResult, RoleCreateWorkflowInput } from "./dto/index.js";
import { RoleCreateScript } from "./scripts/index.js";

@Injectable()
export class RoleCreateWorkflow extends BrokerWorkflows<RoleCreateWorkflowInput, RoleCreateResult> {
  constructor(
    @InjectBroker("iam") broker: ServiceBroker,
    @Inject(Kernel) private readonly kernel: Kernel,
  ) {
    super(broker);
  }

  get transactionKernel(): Kernel {
    return this.kernel;
  }

  @Workflow("roleCreate")
  @Policy<RoleCreateWorkflowInput>({
    resource: "org.roles",
    action: "write",
    organizationId: (_self, input) => input.organizationId,
  })
  run(
    input: RoleCreateWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<RoleCreateResult> {
    return this.kernel.runWithWorkflowContext(
      input.context,
      async () => {
        const result = await this.create(input);
        if (!result.role || result.userErrors.length > 0) {
          return result;
        }
        await this.emitCreated(input, result.role.id, workflowContext);
        return result;
      },
      workflowContext,
    );
  }

  @TransactionalStep()
  private create(input: RoleCreateWorkflowInput): Promise<RoleCreateResult> {
    return this.kernel.runScript(RoleCreateScript, input, input.context);
  }

  @ChildWorkflowStep()
  private async emitCreated(
    input: RoleCreateWorkflowInput,
    roleId: string,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    await emitPlatformEvent(
      this.broker,
      {
        eventType: "roleCreated",
        payload: {
          projectId: input.organizationId,
          roleId,
          audit: lifecycleAudit(
            "roleCreated",
            "CREATE",
            "roleCreate",
            input.organizationId,
            roleId,
          ),
        },
        context: { organizationId: input.organizationId, userId: input.context.userId },
        subject: { type: GlobalIdEntity.Role, id: roleId },
        actor: { type: "user", id: input.context.userId },
        emitKey: `role:${roleId}`,
      },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "emitRoleCreated",
        callId: roleId,
        organizationId: input.organizationId,
      },
      { workflowContext: eventWorkflowContext(input.organizationId, workflowContext) },
    );
  }
}

function lifecycleAudit(
  eventType: "roleCreated",
  action: "CREATE",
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
