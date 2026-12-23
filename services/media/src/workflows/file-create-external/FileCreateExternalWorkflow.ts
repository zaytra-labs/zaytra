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
  emitEvent,
} from "@zaytra/service-runtime";
import { Kernel } from "../../kernel/Kernel.js";
import type { RunScriptContext } from "../../kernel/types.js";
import { TransactionalStep } from "../MediaTransactionalStep.js";
import { FileCreateExternalScript } from "./scripts/index.js";
import type {
  FileCreateExternalWorkflowInput,
  FileCreateExternalWorkflowResult,
} from "./dto/index.js";

@Injectable()
export class FileCreateExternalWorkflow extends BrokerWorkflows<
  FileCreateExternalWorkflowInput,
  FileCreateExternalWorkflowResult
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
  @Workflow("fileCreateExternal")
  @Policy<FileCreateExternalWorkflowInput>({
    resource: "project.data",
    action: "write",
    organizationId: (_self, input) => input.context.organizationId,
    domain: (_self, input) => `project:${input.context.projectId}`,
  })
  run(
    input: FileCreateExternalWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<FileCreateExternalWorkflowResult> {
    const context: RunScriptContext = { ...input.context };
    return this.kernel.runWithWorkflowContext(context, async () => {
      const { result, application } = await this.createFile(input, context);
      if (result.file && application) {
        await this.emitCreated(input, result.file.id, application, workflowContext);
      }
      return result;
    });
  }
  @TransactionalStep()
  private async createFile(input: FileCreateExternalWorkflowInput, context: RunScriptContext) {
    const { created, ...result } = await this.kernel.runScript(
      FileCreateExternalScript,
      input.params,
      context,
    );
    const application = created
      ? await this.kernel.repository.commandResults.application(
          { type: GlobalIdEntity.File, id: result.file!.id },
          [0],
        )
      : undefined;
    return { result, application };
  }
  @ChildWorkflowStep()
  private async emitCreated(
    input: FileCreateExternalWorkflowInput,
    fileId: string,
    application: import("@zaytra/event-contracts").CommandApplicationFact,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    await emitEvent(
      this.broker,
      {
        eventType: "fileCreated",
        audit: aggregateMutationAudit("fileCreated", {
          applications: [application],
          projectId: input.context.projectId,
          action: "CREATE",
          command: "fileCreateExternal",
          aggregate: { type: GlobalIdEntity.File, id: fileId },
          operations: [
            {
              position: 0,
              type: "fileCreateExternal",
              action: "CREATE",
              target: { type: GlobalIdEntity.File, id: fileId },
              changes: [],
            },
          ],
        }),
        payload: {
          fileId,
          projectId: input.context.projectId,
        },
        context: { organizationId: input.context.organizationId, userId: input.context.userId },
        subject: { type: GlobalIdEntity.File, id: fileId },
        actor: input.context.userId ? { type: "user", id: input.context.userId } : undefined,
        emitKey: `file:${fileId}`,
      },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "emitFileCreated",
        callId: fileId,
        organizationId: input.context.organizationId,
      },
      { workflowContext: eventWorkflowContext(input.context.organizationId, workflowContext) },
    );
  }
}
