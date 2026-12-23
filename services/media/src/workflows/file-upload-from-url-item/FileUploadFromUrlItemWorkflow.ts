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
import {
  fetchRemoteImage,
  REMOTE_IMAGE_MAX_BYTES,
} from "../../infrastructure/media/remoteImageFetch.js";
import { ManagedUpload } from "../../repositories/ManagedUpload.js";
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
      if (toOperationError(error).message.includes("MEDIA_OWNER_CLOSED")) {
        await retryDurableOperation(() => this.state(input, "FAILED", null, "MEDIA_OWNER_CLOSED"));
        return;
      }
      // Transient policy outages remain retryable. A definite refusal affects only this item.
      const code = toOperationError(error).code;
      if (!isImageSourceFailure(error) && code !== "LIMIT_EXCEEDED" && code !== "FILE_TOO_LARGE") {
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
    let commit: Awaited<ReturnType<FileUploadFromUrlItemWorkflow["commit"]>>;
    try {
      commit = await retryDurableOperation(() => this.commit(stored, input.context));
    } catch (error) {
      if (toOperationError(error).message.includes("MEDIA_OWNER_CLOSED")) {
        await this.abandon(stored.attemptId);
      }
      throw error;
    }
    const { result: committed, application } = commit;
    if (!committed.reused) {
      await this.emitCreated(input, committed, application!, workflowContext);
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
    const managed = new ManagedUpload(this.kernel.repository, this.kernel.storage);
    const owner = {
      ownerType: "project" as const,
      ownerId: input.context.projectId,
      organizationId: input.context.organizationId,
    };
    try {
      return await managed.withStream(
        owner,
        REMOTE_IMAGE_MAX_BYTES,
        async (stream) => {
          const remote = await fetchRemoteImage(input.sourceUrl, stream);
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
          const originalName = remote.originalName ?? `${contentHash}.${metadata.ext}`;
          const stored = await managed.store(
            owner,
            remote.content,
            { mimeType: metadata.mimeType, ext: metadata.ext, originalName },
            DBOS.workflowID!,
            stream,
          );
          return {
            ...stored,
            sourceUrl: input.sourceUrl,
            mimeType: metadata.mimeType,
            ext: metadata.ext,
            width: metadata.width,
            height: metadata.height,
            originalName,
          };
        },
        DBOS.workflowID!,
      );
    } catch (error) {
      throw { ...toOperationError(error), retryable: isTransientOperationFailure(error) };
    }
  }

  @TransactionalStep()
  private abandon(attemptId: string) {
    return new ManagedUpload(this.kernel.repository, this.kernel.storage).abandon(attemptId);
  }

  @TransactionalStep()
  private async commit(input: UrlUploadImageCommitInput, context: RunScriptContext) {
    const result = await this.kernel.runScript(UrlUploadImageCommitScript, input, context);
    const application =
      !result.reused && result.fileId
        ? await this.kernel.repository.commandResults.application(
            { type: GlobalIdEntity.File, id: result.fileId },
            [0],
          )
        : undefined;
    return { result, application };
  }

  @ChildWorkflowStep()
  private async emitCreated(
    input: FileUploadFromUrlItemInput,
    result: UrlUploadImageCommitResult,
    application: import("@zaytra/event-contracts").CommandApplicationFact,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    await retryCheckpointedOperation(() =>
      emitEvent(
        this.broker,
        {
          eventType: "fileCreated",
          audit: aggregateMutationAudit("fileCreated", {
            applications: [application],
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
          payload: {
            fileId: result.fileId,
            projectId: input.context.projectId,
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
  private async state(
    input: FileUploadFromUrlItemInput,
    status: UrlUploadItemStateInput["status"],
    fileId: string | null = null,
    error: string | null = null,
  ) {
    if (status === "FAILED") {
      await new ManagedUpload(this.kernel.repository, this.kernel.storage).abandonWorkflow(
        DBOS.workflowID!,
      );
    }
    return this.kernel.runScript(
      UrlUploadItemStateScript,
      {
        jobId: input.jobId,
        position: input.position,
        workerId: DBOS.workflowID!,
        status,
        fileId,
        errorCode: error,
      },
      input.context,
    );
  }
}
