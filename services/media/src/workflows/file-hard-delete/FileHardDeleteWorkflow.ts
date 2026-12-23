import { Inject, Injectable } from "@nestjs/common";
import {
  BrokerWorkflows,
  ChildWorkflowStep,
  SideEffectStep,
  eventWorkflowContext,
  type WorkflowExecutionContext,
  Workflow,
  InjectBroker,
  ServiceBroker,
  DBOS,
} from "@zaytra/service-runtime";
import { Kernel } from "../../kernel/Kernel.js";
import { TransactionalStep } from "../MediaTransactionalStep.js";
import { classifyError } from "../../utils/classifyError.js";
import type { DeleteAttempt, DeleteReceipt } from "../../types/deletion.js";
import type { FileHardDeleteOutput } from "./dto/index.js";
import type { FileDeleteCleanupOutput } from "../file-delete-cleanup/dto/index.js";

export type { FileHardDeleteOutput } from "./dto/index.js";
export interface FileHardDeleteInput {
  fileId: string;
  generation: string;
  context: { organizationId: string };
  previous?: DeleteAttempt;
}

type Claim =
  | { kind: "skip"; reason: string }
  | { kind: "completed"; receipt: DeleteReceipt }
  | { kind: "claimed"; token: DeleteAttempt; object: { bucket: string; key: string } | null };

@Injectable()
export class FileHardDeleteWorkflow extends BrokerWorkflows<
  FileHardDeleteInput,
  FileHardDeleteOutput
> {
  constructor(
    @InjectBroker("media") broker: ServiceBroker,
    @Inject(Kernel) readonly transactionKernel: Kernel,
  ) {
    super(broker);
  }
  private get repository() {
    return this.transactionKernel.repository;
  }

  @Workflow("fileHardDelete")
  async run(
    input: FileHardDeleteInput,
    context?: WorkflowExecutionContext,
  ): Promise<FileHardDeleteOutput> {
    if (input.previous) {
      const status = (await DBOS.getWorkflowStatus(input.previous.workflowId))?.status;
      if (
        !status ||
        !["SUCCESS", "ERROR", "CANCELLED", "MAX_RECOVERY_ATTEMPTS_EXCEEDED"].includes(status)
      ) {
        return { deleted: false, skipped: "unknown_or_running" };
      }
    }
    const claim = await this.claim(input, DBOS.workflowID!);
    if (claim.kind === "skip") {
      return { deleted: false, skipped: claim.reason };
    }
    let receipt: DeleteReceipt | null;
    if (claim.kind === "completed") {
      receipt = claim.receipt;
    } else {
      if (claim.object) {
        const outcome = await this.remove(claim.token, claim.object);
        if (outcome === "lost") {
          return { deleted: false, skipped: "lock_lost" };
        }
        if (outcome === "fatal" || outcome === "retryable") {
          if (!input.previous) {
            await this.reject(claim.token, outcome === "fatal" ? "FATAL" : "RETRYABLE");
          }
          throw new Error("MEDIA_STORAGE_DELETE_REJECTED");
        }
      }
      receipt = await this.finalize(claim.token, input.context.organizationId);
    }
    if (!receipt) {
      return { deleted: false, skipped: "lock_lost" };
    }
    if (!receipt.accepted) {
      const result = await this.publish(receipt, context);
      if (!result?.success || result.needsAttention) {
        throw new Error("MEDIA_CLEANUP_PENDING");
      }
      await this.acknowledge(receipt);
    }
    return { deleted: true };
  }

  @TransactionalStep()
  private async claim(input: FileHardDeleteInput, workflowId: string): Promise<Claim> {
    const { fileId, generation, context, previous } = input;
    const repo = this.repository;
    await repo.file.lockById(fileId);
    const file = await repo.file.findAnyById(fileId);
    if (!file) {
      const receipt = await repo.fileDeletionState.receipt(
        fileId,
        generation,
        context.organizationId,
      );
      return receipt ? { kind: "completed", receipt } : { kind: "skip", reason: "file_not_found" };
    }
    const group = await repo.assetGroup.findById(file.assetGroupId);
    if (!group) {
      return { kind: "skip", reason: "asset_group_not_found" };
    }
    if (
      !group.organizationId ||
      group.organizationId !== context.organizationId ||
      (group.ownerType !== "organization" && group.ownerId === group.organizationId)
    ) {
      return { kind: "skip", reason: "unverified_owner" };
    }
    const state = await repo.fileDeletionState.findByFileId(fileId);
    if (!state) {
      return { kind: "skip", reason: "no_deletion_state" };
    }
    if (state.deletionErrorCode === "FATAL") {
      return { kind: "skip", reason: "fatal_error" };
    }
    if (!file.deletedAt || state.deletionState === "ACTIVE") {
      return { kind: "skip", reason: "wrong_state:" + state.deletionState };
    }
    if (state.deletionState === "DELETING" && !previous) {
      return { kind: "skip", reason: "busy" };
    }
    const token = await repo.fileDeletionState.claim(fileId, generation, workflowId, previous);
    if (!token) {
      return { kind: "skip", reason: "busy" };
    }
    if ((await repo.fileBackRef.activeUsage(fileId)).length) {
      await repo.fileDeletionState.failClaim(token, "FILE_IN_USE");
      return { kind: "skip", reason: "in_use" };
    }
    if (file.provider !== "S3") {
      return { kind: "claimed", token, object: null };
    }
    const object = await repo.s3Object.findByFileId(fileId);
    const bucket = object && (await repo.bucket.findAnyById(object.bucketId));
    if (!object?.objectKey || !bucket) {
      await repo.fileDeletionState.failClaim(token, "Storage metadata missing");
      return { kind: "skip", reason: "missing_metadata" };
    }
    return { kind: "claimed", token, object: { bucket: bucket.bucketName, key: object.objectKey } };
  }

  @SideEffectStep()
  private async remove(token: DeleteAttempt, object: { bucket: string; key: string }) {
    // Repeat this check even when a worker re-enters a failed side effect.
    const repo = this.repository;
    const allowed = await repo.txManager.run(async () => {
      await repo.file.lockById(token.fileId);
      if ((await repo.fileBackRef.activeUsage(token.fileId)).length) {
        return null;
      }
      const previous = await repo.fileDeletionState.findByFileId(token.fileId);
      if (!previous || !(await repo.fileDeletionState.authorizeStorage(token))) {
        return null;
      }
      return { uncertain: previous.storagePending };
    });
    if (!allowed) {
      return "lost";
    }
    try {
      await this.transactionKernel.storage.deleteObject(object);
      return "deleted";
    } catch (error) {
      if (allowed.uncertain) {
        throw error;
      }
      if (classifyError(error) === "FATAL") {
        return "fatal";
      }
      const code = (error as { code?: string })?.code;
      if (code && ["SlowDown", "Throttling", "ServiceUnavailable"].includes(code)) {
        return "retryable";
      }
      // Transport failures have an unknown outcome. Reconciliation may retry the
      // same address, but the object must never become restorable again.
      throw error;
    }
  }

  @TransactionalStep()
  private async reject(token: DeleteAttempt, code: "FATAL" | "RETRYABLE") {
    await this.repository.fileDeletionState.failClaim(
      token,
      "Storage rejected object deletion",
      true,
      code,
    );
  }

  @TransactionalStep()
  private async finalize(token: DeleteAttempt, organizationId: string) {
    await this.repository.file.lockById(token.fileId);
    if ((await this.repository.fileBackRef.activeUsage(token.fileId)).length) {
      throw new Error("MEDIA_FILE_IN_USE");
    }
    return this.repository.fileDeletionState.finalize(token, organizationId);
  }

  @ChildWorkflowStep()
  private publish(receipt: DeleteReceipt, context?: WorkflowExecutionContext) {
    const { fileId, generation, ownerId, ownerType, organizationId } = receipt;
    return this.broker.runWorkflow<FileDeleteCleanupOutput>(
      "media.fileDeleteCleanup",
      { fileId, generation, ownerId, ownerType, organizationId },
      { source: "workflow", workflowId: DBOS.workflowID!, stepId: "startCleanup", callId: fileId },
      { workflowContext: eventWorkflowContext(organizationId, context) },
    );
  }
  @TransactionalStep()
  private async acknowledge(receipt: DeleteReceipt) {
    await this.repository.fileDeletionState.acknowledge(receipt);
  }
}
