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
  WorkflowStep,
  emitEvent,
} from "@zaytra/service-runtime";
import { Kernel } from "../../kernel/Kernel.js";
import type { RunScriptContext } from "../../kernel/types.js";
import { TransactionalStep } from "../MediaTransactionalStep.js";
import { FileDeleteReadScript, FileDeleteScript } from "./scripts/index.js";
import type { FileDeleteWorkflowInput, FileDeleteWorkflowResult } from "./dto/index.js";

@Injectable()
export class FileDeleteWorkflow extends BrokerWorkflows<
  FileDeleteWorkflowInput,
  FileDeleteWorkflowResult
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

  @Workflow("fileDelete")
  @Policy<FileDeleteWorkflowInput>({
    resource: "project.data",
    action: "write",
    organizationId: (_self, input) => input.context.organizationId,
    domain: (_self, input) => `project:${input.context.projectId}`,
  })
  run(
    input: FileDeleteWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<FileDeleteWorkflowResult> {
    const context: RunScriptContext = { ...input.context };
    return this.kernel.runWithWorkflowContext(context, async () => {
      const errors = await this.prevalidate(input, context);
      if (errors.length > 0) {
        return { deletedFileId: null, userErrors: errors };
      }
      const result = await this.deleteFile(input, context);
      if (!result.deletedFileId) {
        return result;
      }
      if (input.permanent) {
        await this.startHardDelete(input, workflowContext);
      }
      if (result.changed) {
        await this.emitDeleted(input, workflowContext);
      }
      return result;
    });
  }

  @WorkflowStep()
  private async prevalidate(input: FileDeleteWorkflowInput, context: RunScriptContext) {
    const file = await this.kernel.runScript(
      FileDeleteReadScript,
      { fileId: input.fileId },
      context,
    );
    return file.exists
      ? []
      : [{ message: "File not found", field: ["fileId"], code: "FILE_NOT_FOUND" }];
  }

  @TransactionalStep()
  private deleteFile(input: FileDeleteWorkflowInput, context: RunScriptContext) {
    return this.kernel.runScript(
      FileDeleteScript,
      { id: input.fileId, permanent: input.permanent },
      context,
    );
  }

  @ChildWorkflowStep()
  private async startHardDelete(
    input: FileDeleteWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    await this.broker.runWorkflow(
      "media.fileHardDelete",
      { fileId: input.fileId, context: { organizationId: input.context.organizationId } },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "startFileHardDelete",
        callId: input.fileId,
        organizationId: input.context.organizationId,
      },
      { workflowContext: eventWorkflowContext(input.context.organizationId, workflowContext) },
    );
  }

  @ChildWorkflowStep()
  private async emitDeleted(
    input: FileDeleteWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    await emitEvent(
      this.broker,
      {
        eventType: "fileDeleted",
        payload: {
          fileId: input.fileId,
          projectId: input.context.projectId,
          audit: aggregateMutationAudit("fileDeleted", {
            projectId: input.context.projectId,
            action: "DELETE",
            command: "fileDelete",
            aggregate: { type: GlobalIdEntity.File, id: input.fileId },
            operations: [
              {
                position: 0,
                type: "fileDelete",
                action: "DELETE",
                target: { type: GlobalIdEntity.File, id: input.fileId },
                changes: [],
              },
            ],
          }),
        },
        context: { organizationId: input.context.organizationId, userId: input.context.userId },
        subject: { type: GlobalIdEntity.File, id: input.fileId },
        actor: input.context.userId ? { type: "user", id: input.context.userId } : undefined,
        emitKey: `file:${input.fileId}`,
      },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "emitFileDeleted",
        callId: input.fileId,
        organizationId: input.context.organizationId,
      },
      { workflowContext: eventWorkflowContext(input.context.organizationId, workflowContext) },
    );
  }
}
