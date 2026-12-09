import { Inject, Injectable } from "@nestjs/common";
import {
  BrokerWorkflows,
  eventWorkflowContext,
  type WorkflowExecutionContext,
  Workflow,
  WorkflowStep,
  InjectBroker,
  ServiceBroker,
} from "@zaytra/service-runtime";
import { DBOS } from "@dbos-inc/dbos-sdk";
import { Kernel } from "../../kernel/Kernel.js";
import {
  classifyError,
  DeletionBlockedError,
  MissingMetadataError,
} from "../../utils/classifyError.js";
import { S3Client, S3_CLIENT } from "../../infrastructure/S3Client.js";
import type { FileHardDeleteOutput } from "./dto/index.js";

export type { FileHardDeleteOutput } from "./dto/index.js";

export interface FileHardDeleteInput {
  fileId: string;
  context: { organizationId: string };
}

@Injectable()
export class FileHardDeleteWorkflow extends BrokerWorkflows<
  FileHardDeleteInput,
  FileHardDeleteOutput
> {
  constructor(
    @InjectBroker("media") broker: ServiceBroker,
    @Inject(S3_CLIENT) private readonly s3Client: S3Client,
    @Inject(Kernel) private readonly kernel: Kernel,
  ) {
    super(broker);
  }

  private get repository() {
    return this.kernel.getServices().repository;
  }

  @Workflow("fileHardDelete")
  async run(
    input: FileHardDeleteInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<FileHardDeleteOutput> {
    const { fileId } = input;
    const fileRepo = this.repository.file;
    const fileDeletionStateRepo = this.repository.fileDeletionState;
    const s3ObjectRepo = this.repository.s3Object;
    const bucketRepo = this.repository.bucket;
    const assetGroupRepo = this.repository.assetGroup;
    const mediaSourceRepo = this.repository.mediaSource;

    // Get file and its deletion state
    const file = await fileRepo.findAnyById(fileId);
    if (!file) {
      this.logger.debug(`File ${fileId} not found, skipping`);
      return { deleted: false, skipped: "file_not_found" };
    }

    // Get asset group for event context (must be done before file deletion)
    const assetGroup = await assetGroupRepo.findById(file.assetGroupId);
    if (!assetGroup) {
      this.logger.debug(`Asset group ${file.assetGroupId} not found, skipping`);
      return { deleted: false, skipped: "asset_group_not_found" };
    }

    const deletionState = await fileDeletionStateRepo.findByFileId(fileId);
    if (!deletionState) {
      this.logger.debug(`File ${fileId} has no deletion state, skipping`);
      return { deleted: false, skipped: "no_deletion_state" };
    }

    if (deletionState.deletionState !== "SOFT_DELETED") {
      this.logger.debug(
        `File ${fileId} not in SOFT_DELETED (state=${deletionState.deletionState}), skipping`,
      );
      return { deleted: false, skipped: `wrong_state:${deletionState.deletionState}` };
    }
    if (deletionState.deletionErrorCode === "FATAL") {
      this.logger.debug(
        `File ${fileId} has FATAL error, admin must clear first via fileClearError`,
      );
      return { deleted: false, skipped: "fatal_error" };
    }

    // Lock: transition SOFT_DELETED -> DELETING
    const lockResult = await fileDeletionStateRepo.markDeletingReturningStartedAt(fileId);
    if (!lockResult) {
      this.logger.debug(`markDeleting skipped: file ${fileId} not in SOFT_DELETED`);
      return { deleted: false, skipped: "lock_failed" };
    }

    const { startedAt } = lockResult;

    try {
      let bucketName: string | null = null;
      let objectKey: string | null = null;

      const preparedSourceReferences = await mediaSourceRepo.getReferencingMediaFileIds(fileId);
      if (preparedSourceReferences.length > 0) {
        throw new DeletionBlockedError(
          `File ${fileId} is still used by ${preparedSourceReferences.length} prepared media source relation(s)`,
        );
      }

      if (file.provider === "S3") {
        const s3Object = await s3ObjectRepo.findByFileId(fileId);
        if (!s3Object) {
          throw new MissingMetadataError(`File ${fileId} has no S3 metadata`);
        }
        const bucket = await bucketRepo.findAnyById(s3Object.bucketId);
        if (!bucket) {
          throw new MissingMetadataError(`Bucket ${s3Object.bucketId} not found`);
        }

        bucketName = bucket.bucketName;
        objectKey = s3Object.objectKey;
      }

      // Verify lock is still valid before S3 delete
      const isLockValid = await fileDeletionStateRepo.isDeletionLockValid(fileId, startedAt);
      if (!isLockValid) {
        const currentState = await fileDeletionStateRepo.findByFileId(fileId);
        const reason = !currentState
          ? "row_missing"
          : currentState.deletionState !== "DELETING"
            ? `state_changed:${currentState.deletionState}`
            : "startedAt_mismatch";
        this.logger.log(
          `Lock lost before S3 delete, aborting safely: fileId=${fileId}, reason=${reason}`,
        );
        return { deleted: false, skipped: `lock_lost:${reason}` };
      }

      // Delete from S3
      if (bucketName && objectKey) {
        await this.deleteFromS3(bucketName, objectKey);
      }

      // Hard delete file row (cascades to file_deletion_states via FK)
      const deleted = await fileRepo.hardDelete(fileId);
      if (!deleted) {
        this.logger.log(`hardDelete skipped: file ${fileId} already deleted`);
      }

      await this.startCleanupWorkflow(
        {
          fileId,
          organizationId: input.context.organizationId,
          ownerType: assetGroup.ownerType,
        },
        workflowContext,
      );

      return { deleted: true };
    } catch (error: unknown) {
      // Rollback: DELETING -> SOFT_DELETED with error
      const errorCode = classifyError(error);
      const errorMessage = error instanceof Error ? error.message : String(error);
      await fileDeletionStateRepo.markErrorAndRollback(fileId, errorCode, errorMessage);
      throw error;
    }
  }

  @WorkflowStep()
  private async deleteFromS3(bucket: string, key: string): Promise<void> {
    await this.s3Client.deleteObject({ bucket, key });
  }

  private async startCleanupWorkflow(
    input: FileDeleteCleanupInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    await this.broker.runWorkflow(
      "media.fileDeleteCleanup",
      input,
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "startCleanup",
        callId: input.fileId,
      },
      { workflowContext: eventWorkflowContext(input.organizationId, workflowContext) },
    );
  }

  static workflowID(fileId: string): string {
    return `file:hardDelete:${fileId}`;
  }
}

// Import at the end to avoid circular dependency
import { type FileDeleteCleanupInput } from "../file-delete-cleanup/FileDeleteCleanupWorkflow.js";
