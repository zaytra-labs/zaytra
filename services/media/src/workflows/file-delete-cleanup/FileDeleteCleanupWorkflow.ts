import { Injectable } from "@nestjs/common";
import {
  eventWorkflowContext,
  type WorkflowExecutionContext,
  BrokerWorkflows,
  Workflow,
  InjectBroker,
  ServiceBroker,
  emitEvent,
} from "@zaytra/service-runtime";
import { DBOS } from "@dbos-inc/dbos-sdk";
import type { FileDeleteCleanupInput, FileDeleteCleanupOutput } from "./dto/index.js";

export type { FileDeleteCleanupInput, FileDeleteCleanupOutput } from "./dto/index.js";

@Injectable()
export class FileDeleteCleanupWorkflow extends BrokerWorkflows {
  constructor(@InjectBroker("media") broker: ServiceBroker) {
    super(broker);
  }

  /**
   * Deterministic workflow ID for deduplication.
   */
  static workflowID(input: FileDeleteCleanupInput): string {
    return `file:cleanup:${input.fileId}`;
  }

  @Workflow("fileDeleteCleanup")
  async run(
    input: FileDeleteCleanupInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<FileDeleteCleanupOutput> {
    try {
      await this.emitFileHardDeleted(input, workflowContext);
      return { success: true };
    } catch (error) {
      this.markNeedsAttention(input.fileId, error);
      return { success: false, needsAttention: true };
    }
  }

  private async emitFileHardDeleted(
    input: FileDeleteCleanupInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    const { fileId, organizationId, ownerType } = input;

    await emitEvent(
      this.broker,
      {
        eventType: "fileHardDeleted",
        payload: { fileId },
        context: {
          organizationId,
        },
        subject: { type: "file", id: fileId },
        actor: { type: "service" },
        emitKey: `file:hardDeleted:${fileId}`,
      },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "emitFileHardDeleted",
        callId: fileId,
      },
      { workflowContext: eventWorkflowContext(organizationId, workflowContext) },
    );

    this.logger.log({ fileId, ownerType, organizationId }, "FileHardDeleted event emitted");
  }

  private markNeedsAttention(fileId: string, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.logger.error({ fileId, error: message }, "File cleanup failed, needs manual attention");
  }
}
