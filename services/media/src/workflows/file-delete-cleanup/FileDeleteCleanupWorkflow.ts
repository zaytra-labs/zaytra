import { aggregateMutationAudit } from "@zaytra/event-contracts";
import { emitPlatformEvent } from "@zaytra/service-runtime/platform";
import type { DeleteReceipt } from "../../types/deletion.js";
import { Kernel } from "../../kernel/Kernel.js";
import { Inject, Injectable } from "@nestjs/common";
import {
  eventWorkflowContext,
  type WorkflowExecutionContext,
  BrokerWorkflows,
  Workflow,
  InjectBroker,
  ServiceBroker,
  emitEvent,
  isTransientOperationFailure,
  ChildWorkflowStep,
  WorkflowStep,
} from "@zaytra/service-runtime";
import { DBOS } from "@dbos-inc/dbos-sdk";
import type { FileDeleteCleanupInput, FileDeleteCleanupOutput } from "./dto/index.js";

export type { FileDeleteCleanupInput, FileDeleteCleanupOutput } from "./dto/index.js";

@Injectable()
export class FileDeleteCleanupWorkflow extends BrokerWorkflows {
  constructor(
    @InjectBroker("media") broker: ServiceBroker,
    @Inject(Kernel) private readonly kernel: Kernel,
  ) {
    super(broker);
  }

  @Workflow("fileDeleteCleanup")
  async run(
    input: FileDeleteCleanupInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<FileDeleteCleanupOutput> {
    try {
      const receipt = await this.readReceipt(input);
      if (!receipt || receipt.ownerId !== input.ownerId || receipt.ownerType !== input.ownerType) {
        throw new Error("MEDIA_CLEANUP_OWNER_MISMATCH");
      }
      if (receipt.accepted) {
        return { success: true };
      }
      for (let attempt = 0; ; attempt++) {
        try {
          await this.emitFileHardDeleted(receipt, workflowContext);
          break;
        } catch (error) {
          if (attempt >= 3 || !isTransientOperationFailure(error)) {
            throw error;
          }
          await DBOS.sleep(1000 * 2 ** attempt);
        }
      }
      return { success: true };
    } catch (error) {
      this.markNeedsAttention(input.fileId, error);
      return { success: false, needsAttention: true };
    }
  }

  @WorkflowStep()
  private readReceipt(input: FileDeleteCleanupInput) {
    return this.kernel.repository.fileDeletionState.receipt(
      input.fileId,
      input.generation,
      input.organizationId,
    );
  }
  @ChildWorkflowStep()
  private async emitFileHardDeleted(
    input: DeleteReceipt,
    workflowContext: WorkflowExecutionContext | undefined,
  ): Promise<void> {
    const { fileId, organizationId, ownerType } = input;

    // Validate the caller, then use the same service identity for Admin and GC replays.
    eventWorkflowContext(organizationId, workflowContext);
    const workflowId = `media:hard-delete:${fileId}:${input.generation}`;
    if (ownerType === "project") {
      const { ownerId: projectId, appliedAt, applicationSequence } = input;
      if (!applicationSequence) {
        throw new Error("MEDIA_PURGE_APPLICATION_MISSING");
      }
      const subject = { type: "File", id: fileId };
      const application = {
        subject,
        positions: [0],
        groupId: "aggregate",
        appliedAt,
        applicationSequence,
      };
      const eventType = "projectFilePurged";
      const auditResult = await emitPlatformEvent(
        this.broker,
        {
          eventType,
          subject,
          payload: { projectId },
          context: { organizationId },
          actor: { type: "service", id: "media" },
          emitKey: fileId,
          audit: aggregateMutationAudit(eventType, {
            projectId,
            command: "fileHardDelete",
            action: "DELETE",
            aggregate: subject,
            applications: [application],
            operations: [
              {
                position: 0,
                type: "fileHardDelete",
                action: "DELETE",
                target: subject,
                changes: [],
              },
            ],
          }),
        },
        {
          source: "workflow",
          workflowId,
          stepId: "purgeAudit",
          callId: fileId,
          organizationId,
        },
        { workflowContext: eventWorkflowContext(organizationId) },
      );
      if (!auditResult?.eventId || auditResult.status !== "pending") {
        throw new Error("MEDIA_AUDIT_NOT_ACCEPTED");
      }
    }
    const result = await emitEvent(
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
        organizationId,
        workflowId,
        stepId: "emitFileHardDeleted",
        callId: fileId,
      },
      { workflowContext: eventWorkflowContext(organizationId) },
    );

    if (!result?.eventId || result.status !== "pending") {
      throw new Error("MEDIA_EVENT_NOT_ACCEPTED");
    }
    this.logger.log({ fileId, ownerType, organizationId }, "FileHardDeleted event emitted");
  }

  private markNeedsAttention(fileId: string, error: unknown): void {
    const message = isTransientOperationFailure(error)
      ? "Publication temporarily unavailable"
      : "Cleanup rejected";
    this.logger.error(
      { fileId, workflowId: DBOS.workflowID, error: message },
      "File cleanup failed, needs manual attention",
    );
  }
}
