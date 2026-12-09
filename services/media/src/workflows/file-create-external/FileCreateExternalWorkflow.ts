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
      const result = await this.createFile(input, context);
      if (result.file) {
        await this.emitCreated(input, result.file.id, workflowContext);
      }
      return result;
    });
  }
  @TransactionalStep()
  private createFile(input: FileCreateExternalWorkflowInput, context: RunScriptContext) {
    return this.kernel.runScript(FileCreateExternalScript, input.params, context);
  }
  @ChildWorkflowStep()
  private async emitCreated(
    input: FileCreateExternalWorkflowInput,
    fileId: string,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    await emitEvent(
      this.broker,
      {
        eventType: "fileCreated",
        payload: {
          fileId,
          projectId: input.context.projectId,
          audit: aggregateMutationAudit("fileCreated", {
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
