import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { aggregateMutationAudit } from "@zaytra/event-contracts";
import { Inject, Injectable } from "@nestjs/common";
import {
  eventWorkflowContext,
  type WorkflowExecutionContext,
  BrokerWorkflows,
  ChildWorkflowStep,
  DBOS,
  InjectBroker,
  Policy,
  ServiceBroker,
  Workflow,
} from "@zaytra/service-runtime";
import { emitPlatformEvent } from "@zaytra/service-runtime/platform";
import { Kernel } from "../../kernel/Kernel.js";
import type { RunScriptContext } from "../../kernel/types.js";
import { TransactionalStep } from "../MediaTransactionalStep.js";
import { CdnConfigurationDeleteScript } from "./scripts/index.js";
import type {
  CdnConfigurationDeleteWorkflowInput,
  CdnConfigurationDeleteWorkflowResult,
} from "./dto/index.js";

@Injectable()
export class CdnConfigurationDeleteWorkflow extends BrokerWorkflows<
  CdnConfigurationDeleteWorkflowInput,
  CdnConfigurationDeleteWorkflowResult
> {
  constructor(
    @InjectBroker("media") broker: ServiceBroker,
    @Inject(Kernel) private readonly kernel: Kernel,
  ) {
    super(broker);
  }

  get transactionKernel(): Kernel {
    return this.kernel;
  }

  @Workflow("cdnConfigurationDelete")
  @Policy<CdnConfigurationDeleteWorkflowInput>({
    resource: "project.data",
    action: "write",
    organizationId: (_self, input) => input.context.organizationId,
    domain: (_self, input) => `project:${input.context.projectId}`,
  })
  run(
    input: CdnConfigurationDeleteWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<CdnConfigurationDeleteWorkflowResult> {
    const context: RunScriptContext = { ...input.context };
    return this.kernel.runWithWorkflowContext(context, async () => {
      const { result, application } = await this.deleteConfiguration(input, context);
      if (result.deletedConfigurationId) {
        await this.emitDeleted(input, application!, workflowContext);
      }
      return result;
    });
  }

  @TransactionalStep()
  private async deleteConfiguration(
    input: CdnConfigurationDeleteWorkflowInput,
    context: RunScriptContext,
  ) {
    const result = await this.kernel.runScript(
      CdnConfigurationDeleteScript,
      { id: input.cdnConfigurationId },
      context,
    );
    const application = result.deletedConfigurationId
      ? await this.kernel.repository.commandResults.application(
          { type: GlobalIdEntity.CdnConfiguration, id: input.cdnConfigurationId },
          [0],
        )
      : undefined;
    return { result, application };
  }

  @ChildWorkflowStep()
  private async emitDeleted(
    input: CdnConfigurationDeleteWorkflowInput,
    application: import("@zaytra/event-contracts").CommandApplicationFact,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    await emitPlatformEvent(
      this.broker,
      {
        eventType: "cdnConfigurationDeleted",
        audit: aggregateMutationAudit("cdnConfigurationDeleted", {
          applications: [application],
          projectId: input.context.projectId,
          action: "DELETE",
          command: "cdnConfigurationDelete",
          aggregate: { type: GlobalIdEntity.CdnConfiguration, id: input.cdnConfigurationId },
          operations: [
            {
              position: 0,
              type: "cdnConfigurationDelete",
              action: "DELETE",
              target: { type: GlobalIdEntity.CdnConfiguration, id: input.cdnConfigurationId },
              changes: [],
            },
          ],
        }),
        payload: {
          cdnConfigurationId: input.cdnConfigurationId,
          projectId: input.context.projectId,
        },
        context: { organizationId: input.context.organizationId, userId: input.context.userId },
        subject: { type: GlobalIdEntity.CdnConfiguration, id: input.cdnConfigurationId },
        actor: input.context.userId ? { type: "user", id: input.context.userId } : undefined,
        emitKey: `cdnConfiguration:${input.cdnConfigurationId}`,
      },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "emitCdnConfigurationDeleted",
        callId: input.cdnConfigurationId,
        organizationId: input.context.organizationId,
      },
      { workflowContext: eventWorkflowContext(input.context.organizationId, workflowContext) },
    );
  }
}
