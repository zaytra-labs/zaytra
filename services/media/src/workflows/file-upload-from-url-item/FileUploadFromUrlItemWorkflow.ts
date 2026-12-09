import { createHash } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { aggregateMutationAudit } from "@zaytra/event-contracts";
import {
  BrokerWorkflows,
  eventWorkflowContext,
  isTransientOperationFailure,
  KernelError,
  retryDurableOperation,
  retryCheckpointedOperation,
  toOperationError,
  ChildWorkflowStep,
  DBOS,
  InjectBroker,
  Policy,
  ServiceBroker,
  SideEffectStep,
  Workflow,
  WorkflowStep,
  type WorkflowExecutionContext,
  emitEvent,
} from "@zaytra/service-runtime";
import { Kernel } from "../../kernel/Kernel.js";
import type { RunScriptContext } from "../../kernel/types.js";
import { TransactionalStep } from "../MediaTransactionalStep.js";
import { ALLOWED_IMAGE_UPLOAD_MIME_TYPES, analyzeMedia } from "../../infrastructure/media/index.js";
import { fetchRemoteImage } from "../../infrastructure/media/remoteImageFetch.js";
import { getBucketName, getS3Client } from "../../infrastructure/s3/index.js";
import { isImageSourceFailure } from "../../infrastructure/media/imageSourceErrors.js";
import type {
  FileUploadFromUrlItemInput,
  UrlUploadImageCommitInput,
  UrlUploadImageCommitResult,
  UrlUploadIngestResult,
  UrlUploadItemStateInput,
} from "./dto/index.js";
import { UrlUploadImageCommitScript } from "./scripts/UrlUploadImageCommitScript.js";
import { UrlUploadImageFindScript } from "./scripts/UrlUploadImageFindScript.js";
import { UrlUploadItemStateScript } from "./scripts/UrlUploadItemStateScript.js";

@Injectable()
export class FileUploadFromUrlItemWorkflow extends BrokerWorkflows {
  constructor(
    @InjectBroker("media") broker: ServiceBroker,
    @Inject(Kernel) private readonly kernel: Kernel,
  ) {
    super(broker);
  }
  get transactionKernel() {
    return this.kernel;
  }
  @Workflow("fileUploadFromUrlItem")
  @Policy<FileUploadFromUrlItemInput>({
    resource: "project.data",
    action: "write",
    organizationId: (_, input) => input.context.organizationId,
    domain: (_, input) => `project:${input.context.projectId}`,
  })
  async run(input: FileUploadFromUrlItemInput, workflowContext?: WorkflowExecutionContext) {
    await retryDurableOperation(() => this.state(input, "PROCESSING"));
    let fileId: string;
    try {
      const result = await this.kernel.runWithWorkflowContext(input.context, () =>
        this.ingest(input, workflowContext),
      );
      fileId = result.fileId;
    } catch (error) {
      // Only a source failure moves the item to FAILED; other errors remain workflow errors.
      if (!isImageSourceFailure(error)) {
        throw error;
      }
      await retryDurableOperation(() =>
        this.state(input, "FAILED", null, toOperationError(error).code!),
      );
      return;
    }
    // An error saving the result does not turn a successfully created File into FAILED.
    await retryDurableOperation(() => this.state(input, "SUCCEEDED", fileId));
  }

  private async ingest(
    input: FileUploadFromUrlItemInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<UrlUploadIngestResult> {
    const existing = await retryDurableOperation(() => this.findExisting(input));
    if (existing) {
      return existing;
    }
    const stored = await retryDurableOperation(() => this.fetchAndStore(input));
    const committed = await retryDurableOperation(() => this.commit(stored, input.context));
    if (!committed.reused) {
      await this.emitCreated(input, committed, workflowContext);
    }
    return {
      fileId: committed.fileId,
      contentHash: committed.contentHash,
      reused: committed.reused,
    };
  }

  @WorkflowStep()
  private async findExisting(input: FileUploadFromUrlItemInput) {
    try {
      return await this.kernel.runScript(
        UrlUploadImageFindScript,
        { sourceUrl: input.sourceUrl },
        input.context,
      );
    } catch (error) {
      throw { ...toOperationError(error), retryable: isTransientOperationFailure(error) };
    }
  }

  @SideEffectStep()
  private async fetchAndStore(
    input: FileUploadFromUrlItemInput,
  ): Promise<UrlUploadImageCommitInput> {
    const remote = await fetchRemoteImage(input.sourceUrl);
    let metadata: Awaited<ReturnType<typeof analyzeMedia>>;
    try {
      metadata = await analyzeMedia(remote.content, remote.declaredMimeType);
    } catch {
      throw new KernelError("Invalid image content", "REMOTE_IMAGE_TYPE_UNSUPPORTED");
    }
    if (!ALLOWED_IMAGE_UPLOAD_MIME_TYPES.has(metadata.mimeType)) {
      throw new KernelError("Image type is not supported", "REMOTE_IMAGE_TYPE_UNSUPPORTED");
    }
    const contentHash = createHash("sha256").update(remote.content).digest("hex");
    const sourceKey = createHash("sha256").update(input.sourceUrl).digest("hex");
    const objectKey = `${input.context.projectId}/url-uploads/${sourceKey}/${contentHash}.${metadata.ext}`;
    const originalName = remote.originalName ?? `${contentHash}.${metadata.ext}`;
    let stored: { etag?: string };
    try {
      stored = await getS3Client().putObject(
        getBucketName(),
        objectKey,
        remote.content,
        remote.content.length,
        {
          "Content-Type": metadata.mimeType,
          "x-amz-meta-content-hash": contentHash,
          "x-amz-meta-original-name": encodeURIComponent(originalName),
        },
      );
    } catch (error) {
      throw { ...toOperationError(error), retryable: isTransientOperationFailure(error) };
    }
    return {
      sourceUrl: input.sourceUrl,
      contentHash,
      sizeBytes: remote.content.length,
      mimeType: metadata.mimeType,
      ext: metadata.ext,
      width: metadata.width,
      height: metadata.height,
      originalName,
      objectKey,
      etag: stored.etag,
    };
  }

  @TransactionalStep()
  private commit(input: UrlUploadImageCommitInput, context: RunScriptContext) {
    return this.kernel.runScript(UrlUploadImageCommitScript, input, context);
  }

  @ChildWorkflowStep()
  private async emitCreated(
    input: FileUploadFromUrlItemInput,
    result: UrlUploadImageCommitResult,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    await retryCheckpointedOperation(() =>
      emitEvent(
        this.broker,
        {
          eventType: "fileCreated",
          payload: {
            fileId: result.fileId,
            projectId: input.context.projectId,
            audit: aggregateMutationAudit("fileCreated", {
              projectId: input.context.projectId,
              action: "CREATE",
              command: "fileUploadFromUrl",
              aggregate: { type: GlobalIdEntity.File, id: result.fileId },
              operations: [
                {
                  position: 0,
                  type: "fileUploadFromUrl",
                  action: "CREATE",
                  target: { type: GlobalIdEntity.File, id: result.fileId },
                  changes: [...result.auditChanges],
                },
              ],
            }),
          },
          context: { organizationId: input.context.organizationId, userId: input.context.userId },
          subject: { type: GlobalIdEntity.File, id: result.fileId },
          actor: input.context.userId ? { type: "user", id: input.context.userId } : undefined,
          emitKey: `file:${result.fileId}`,
        },
        {
          source: "workflow",
          workflowId: DBOS.workflowID!,
          stepId: "emitFileCreated",
          callId: result.fileId,
          organizationId: input.context.organizationId,
        },
        { workflowContext: eventWorkflowContext(input.context.organizationId, workflowContext) },
      ),
    );
  }

  @TransactionalStep()
  private state(
    input: FileUploadFromUrlItemInput,
    status: UrlUploadItemStateInput["status"],
    fileId: string | null = null,
    error: string | null = null,
  ) {
    return this.kernel.runScript(
      UrlUploadItemStateScript,
      {
        jobId: input.jobId,
        position: input.position,
        status,
        fileId,
        errorCode: error,
      },
      input.context,
    );
  }
}
