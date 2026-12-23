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
import { CdnConfigurationCreateScript } from "./scripts/index.js";
import type {
  CdnConfigurationCreateWorkflowInput,
  CdnConfigurationCreateWorkflowResult,
} from "./dto/index.js";

@Injectable()
export class CdnConfigurationCreateWorkflow extends BrokerWorkflows<
  CdnConfigurationCreateWorkflowInput,
  CdnConfigurationCreateWorkflowResult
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

  @Workflow("cdnConfigurationCreate")
  @Policy<CdnConfigurationCreateWorkflowInput>({
    resource: "project.data",
    action: "write",
    organizationId: (_self, input) => input.context.organizationId,
    domain: (_self, input) => `project:${input.context.projectId}`,
  })
  run(
    input: CdnConfigurationCreateWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<CdnConfigurationCreateWorkflowResult> {
    const context: RunScriptContext = { ...input.context };
    return this.kernel.runWithWorkflowContext(context, async () => {
      const { result, application } = await this.createConfiguration(input, context);
      if (result.configuration) {
        await this.emitCreated(input, result.configuration.id, application!, workflowContext);
      }
      return result;
    });
  }

  @TransactionalStep()
  private async createConfiguration(
    input: CdnConfigurationCreateWorkflowInput,
    context: RunScriptContext,
  ) {
    const result = await this.kernel.runScript(CdnConfigurationCreateScript, input.params, context);
    const application = result.configuration
      ? await this.kernel.repository.commandResults.application(
          { type: GlobalIdEntity.CdnConfiguration, id: result.configuration.id },
          [0],
        )
      : undefined;
    return { result, application };
  }

  @ChildWorkflowStep()
  private async emitCreated(
    input: CdnConfigurationCreateWorkflowInput,
    id: string,
    application: import("@zaytra/event-contracts").CommandApplicationFact,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    await emitPlatformEvent(
      this.broker,
      {
        eventType: "cdnConfigurationCreated",
        audit: aggregateMutationAudit("cdnConfigurationCreated", {
          applications: [application],
          projectId: input.context.projectId,
          action: "CREATE",
          command: "cdnConfigurationCreate",
          aggregate: { type: GlobalIdEntity.CdnConfiguration, id },
          operations: [
            {
              position: 0,
              type: "cdnConfigurationCreate",
              action: "CREATE",
              target: { type: GlobalIdEntity.CdnConfiguration, id },
              changes: [],
            },
          ],
        }),
        payload: {
          cdnConfigurationId: id,
          projectId: input.context.projectId,
        },
        context: { organizationId: input.context.organizationId, userId: input.context.userId },
        subject: { type: GlobalIdEntity.CdnConfiguration, id },
        actor: input.context.userId ? { type: "user", id: input.context.userId } : undefined,
        emitKey: `cdnConfiguration:${id}`,
      },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "emitCdnConfigurationCreated",
        callId: id,
        organizationId: input.context.organizationId,
      },
      { workflowContext: eventWorkflowContext(input.context.organizationId, workflowContext) },
    );
  }
}
