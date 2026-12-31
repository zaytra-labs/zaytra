import { deletionOwnerInactive } from "../../lifecycle/deletionOwner.js";
import { Inject, Injectable } from "@nestjs/common";
import {
  BrokerWorkflows,
  ChildWorkflowStep,
  SideEffectStep,
  eventWorkflowContext,
  type WorkflowExecutionContext,
  Workflow,
  WorkflowStep,
  InjectBroker,
  ServiceBroker,
  DBOS,
} from "@zaytra/service-runtime";
import { Kernel } from "../../kernel/Kernel.js";
import { TransactionalStep } from "../MediaTransactionalStep.js";
import {
  storageAttempt,
  storageStep,
  type StorageOutcome,
} from "../../lifecycle/storageAttempt.js";
import type { DeleteAttempt, DeleteReceipt } from "../../types/deletion.js";
import type { FileHardDeleteOutput } from "./dto/index.js";
import type { FileDeleteCleanupOutput } from "../file-delete-cleanup/dto/index.js";

export type { FileHardDeleteOutput } from "./dto/index.js";
export interface FileHardDeleteInput {
  fileId: string;
  generation: string;
  context: { organizationId: string };
  previous?: DeleteAttempt;
  gcAt?: string;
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
    if (input.previous && !(await this.inactiveOwner(input.previous.workflowId))) {
      return { deleted: false, skipped: "unknown_or_running" };
    }
    const claim = await this.claim(input, DBOS.workflowID!);
    if (claim.kind === "skip") {
      return { deleted: false, skipped: claim.reason };
    }
    // A DBOS fork can inherit the claim checkpoint, never its authority.
    if (claim.kind === "claimed" && claim.token.workflowId !== DBOS.workflowID) {
      return { deleted: false, skipped: "lock_lost" };
    }
    let receipt: DeleteReceipt | null;
    if (claim.kind === "completed") {
      receipt = claim.receipt;
    } else {
      if (claim.object) {
        for (let attempt = 1; ; attempt++) {
          const outcome = await this.remove(claim.token, claim.object);
          if (outcome.kind === "lost") {
            return { deleted: false, skipped: "lock_lost" };
          }
          if (outcome.kind === "deleted") {
            break;
          }
          const retry = outcome.code === "RETRYABLE" && attempt < 3;
          if (outcome.requestId) {
            const recorded = await this.reject(claim.token, outcome.requestId, outcome.code, retry);
            if (!recorded) {
              return { deleted: false, skipped: "lock_lost" };
            }
          }
          if (!retry) {
            throw new Error("MEDIA_STORAGE_DELETE_REJECTED");
          }
          // Delay outside the external step. Re-entry always needs a new authorization.
          await DBOS.sleep(1000 * 2 ** (attempt - 1));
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

  @WorkflowStep()
  private async inactiveOwner(id: string) {
    try {
      return await deletionOwnerInactive(id);
    } catch {
      this.logger.warn({}, "Unable to inspect Media deletion owner");
      return false;
    }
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
    const token = await repo.fileDeletionState.claim(
      fileId,
      generation,
      workflowId,
      previous,
      input.gcAt,
    );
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

  @SideEffectStep(storageStep)
  private async remove(
    token: DeleteAttempt,
    object: { bucket: string; key: string },
  ): Promise<StorageOutcome> {
    if (DBOS.workflowID !== token.workflowId) {
      return { kind: "lost" };
    }
    const started = performance.now();
    const repo = this.repository;
    const authorization = await repo.txManager.run(async () => {
      await repo.file.lockById(token.fileId);
      if ((await repo.fileBackRef.activeUsage(token.fileId)).length) {
        return null;
      }
      const linked = await repo.s3Object.findByFileId(token.fileId);
      const bucket = linked && (await repo.bucket.findAnyById(linked.bucketId));
      if (linked?.objectKey !== object.key || bucket?.bucketName !== object.bucket) {
        return null;
      }
      return repo.fileDeletionState.authorizeStorage(token);
    });
    if (!authorization || DBOS.workflowID !== token.workflowId) {
      return { kind: "lost" };
    }
    return storageAttempt(this.transactionKernel.storage, object, authorization, started);
  }

  @TransactionalStep()
  private async reject(
    token: DeleteAttempt,
    requestId: string,
    code: "FATAL" | "RETRYABLE",
    retry: boolean,
  ) {
    if (DBOS.workflowID !== token.workflowId) {
      return false;
    }
    const states = this.repository.fileDeletionState;
    return retry
      ? states.retryRejected(token, requestId)
      : states.failClaim(token, "Storage rejected object deletion", code, requestId);
  }

  @TransactionalStep()
  private async finalize(token: DeleteAttempt, organizationId: string) {
    if (DBOS.workflowID !== token.workflowId) {
      return null;
    }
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
