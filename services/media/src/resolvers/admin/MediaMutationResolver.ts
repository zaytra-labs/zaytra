import type {
  FileUploadFromUrlInput,
  FileUploadFromUrlResult,
} from "../../workflows/file-upload-from-url/dto/index.js";
import { validateUploadUrls } from "../../infrastructure/url-upload/validation.js";
import {
  decodeGlobalIdByType,
  encodeGlobalIdByType,
  GlobalIdEntity,
  type GlobalIdType,
} from "@zaytra/graphql-global-id";
import { TypePolicy } from "@zaytra/graphql-resolver";
import { MediaType } from "./MediaType.js";
import type {
  FileCreateExternalWorkflowInput,
  FileCreateExternalWorkflowResult,
} from "../../workflows/file-create-external/dto/index.js";
import type {
  MutationFileCreateArgs,
  MutationFileDeleteArgs,
  MutationFileUpdateArgs,
} from "../../api/graphql-admin/generated/types.js";
import type {
  FileOperationResult,
  FileFieldsParams,
  FileUpdateOperation,
  FileUpdateWorkflowInput,
  FileUpdateWorkflowResult,
} from "../../workflows/file-update/dto/index.js";
import type {
  FileDeleteWorkflowInput,
  FileDeleteWorkflowResult,
} from "../../workflows/file-delete/dto/index.js";
import {
  buildMediaAggregateQueuePartitionKey,
  MEDIA_AGGREGATE_MUTATIONS_QUEUE,
} from "../../workflows/mediaAggregateMutationQueue.js";
import { FileUploadScript } from "../../scripts/file/index.js";

interface UserError {
  readonly message: string;
  readonly field?: readonly string[];
  readonly code?: string;
}

@TypePolicy<MediaMutationResolver>({
  resource: "project.data",
  action: "write",
  organizationId: (resolver) => resolver.$ctx.project.organizationId,
  domain: (resolver) => `project:${resolver.$ctx.project.id}`,
})
export class MediaMutationResolver extends MediaType<Record<string, never>> {
  async fileUploadFromUrl({ input }: { input: { requestKey: string; urls: string[] } }) {
    const { urls, userErrors } = validateUploadUrls(input.urls);
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(input.requestKey)) {
      userErrors.push({
        code: "INVALID_REQUEST_KEY",
        message: "Invalid request key",
        field: ["input", "requestKey"],
      });
    }
    if (userErrors.length) {
      return { job: null, userErrors };
    }
    const context = this.mutationWorkflowContext();
    const result = await this.$ctx.kernel
      .getServices()
      .broker.runWorkflow<FileUploadFromUrlResult, FileUploadFromUrlInput>(
        "media.fileUploadFromUrl",
        { urls, requestKey: input.requestKey, context },
        {
          source: "content",
          organizationId: context.organizationId,
          resourceId: context.projectId,
          operation: "fileUploadFromUrl",
          // Admission keeps the staff member's authorization; the job is deduplicated
          // by project and requestKey in UrlUploadJobRepository.
          content: { requestKey: input.requestKey, urls, actorId: this.$ctx.user.id },
        },
        { adminContext: this.$ctx.adminContext },
      );
    const job = result.jobId
      ? await this.$ctx.kernel.repository.urlUploadJob.read(context, result.jobId)
      : null;
    return {
      job: job ? this.resolvers.fileUploadFromUrlJob(job) : null,
      userErrors: result.userErrors,
    };
  }

  async fileCreate({ input }: MutationFileCreateArgs) {
    const { upload, external } = input;
    if (Object.keys(input).length !== 1 || (!upload && !external)) {
      return {
        file: null,
        userErrors: [invalidOperationError(["input"], "Choose exactly one file source")],
      };
    }

    if (upload) {
      const result = await this.$ctx.kernel.runScript(FileUploadScript, {
        file: upload.file,
        altText: upload.altText ?? undefined,
      });
      return {
        file: result.file ? this.resolvers.file(result.file.id) : null,
        userErrors: result.userErrors.map((error) => sourceError("upload", error)),
      };
    }

    const { provider, externalId, url, ...optional } = external!;
    const workflowInput: FileCreateExternalWorkflowInput = {
      params: {
        provider,
        externalId,
        url,
        thumbnailUrl: optional.thumbnailUrl ?? undefined,
        originalName: optional.originalName ?? undefined,
        width: optional.width ?? undefined,
        height: optional.height ?? undefined,
        durationMs: optional.durationMs ?? undefined,
        altText: optional.altText ?? undefined,
        providerMeta: optional.providerMeta ?? undefined,
      },
      context: this.mutationWorkflowContext(),
    };
    const result = (await this.runCreateWorkflow(
      "media.fileCreateExternal",
      "fileCreateExternal",
      workflowInput,
      workflowInput.params,
    )) as FileCreateExternalWorkflowResult;
    return {
      file: result.file ? this.resolvers.file(result.file.id) : null,
      userErrors: result.userErrors.map((error) => sourceError("external", error)),
    };
  }

  async fileUpdate(args: MutationFileUpdateArgs) {
    const fileId = safeDecodeGlobalId(args.fileId, GlobalIdEntity.File);
    if (!fileId) {
      return { file: null, operationResults: [], userErrors: [invalidIdError("fileId")] };
    }
    const mapped = mapFileUpdateOperations(args.operations);
    if (mapped.userErrors.length || mapped.operations.length === 0) {
      return {
        file: null,
        operationResults: [],
        userErrors: mapped.userErrors.length ? mapped.userErrors : [emptyOperationsError("File")],
      };
    }
    const input: FileUpdateWorkflowInput = {
      fileId,
      operations: mapped.operations,
      context: this.mutationWorkflowContext(),
    };
    const result = (await this.runAggregateWorkflow(
      "media.fileUpdate",
      "fileUpdate",
      "file",
      fileId,
      input,
      input.operations,
    )) as FileUpdateWorkflowResult;
    this.$ctx.loaders.invalidate();
    const row =
      result.file &&
      (await this.$ctx.kernel.repository.file.findLibraryFile(
        result.file.id,
        this.$ctx.project.id,
        this.$ctx.project.organizationId,
        args.operations.lifecycle?.action === "CLEAR_ERROR",
      ));
    if (row) {
      this.$ctx.loaders.fileAny.prime(row.id, row);
    }
    return {
      file: row ? this.resolvers.fileAny(row.id) : null,
      operationResults: result.operationResults.map((operation) =>
        this.mapFileOperationResult(operation),
      ),
      userErrors: result.userErrors,
    };
  }

  async fileDelete(args: MutationFileDeleteArgs) {
    const fileId = safeDecodeGlobalId(args.fileId, GlobalIdEntity.File);
    if (!fileId) {
      return { deletedFileId: null, userErrors: [invalidIdError("fileId")] };
    }
    const input: FileDeleteWorkflowInput = {
      fileId,
      permanent: args.permanent ?? false,
      context: this.mutationWorkflowContext(),
    };
    const result = (await this.runAggregateWorkflow(
      "media.fileDelete",
      "fileDelete",
      "file",
      fileId,
      input,
      { permanent: input.permanent },
    )) as FileDeleteWorkflowResult;
    this.$ctx.loaders.invalidate();
    return {
      usage: result.usage ? { ...result.usage, fileActive: true } : null,
      deletedFileId: result.deletedFileId
        ? encodeGlobalIdByType(result.deletedFileId, GlobalIdEntity.File)
        : null,
      userErrors: result.userErrors,
    };
  }

  private mutationWorkflowContext() {
    return {
      projectId: this.$ctx.project.id,
      organizationId: this.$ctx.project.organizationId,
      userId: this.$ctx.hasUser ? this.$ctx.user.id : undefined,
      requestId: this.$ctx.requestId,
      locale: this.$ctx.locale ?? "en",
    };
  }

  private runAggregateWorkflow(
    workflowName: string,
    operation: string,
    entityType: string,
    entityId: string,
    input: unknown,
    content: unknown,
  ) {
    return this.$ctx.kernel.getServices().broker.runWorkflow(
      workflowName,
      input,
      {
        source: "time-window",
        organizationId: this.$ctx.project.organizationId,
        resourceId: entityId,
        operation,
        content,
        requestTimestamp: this.$ctx.requestTimestamp,
        windowMs: 5_000,
      },
      {
        adminContext: this.$ctx.adminContext,
        queueName: MEDIA_AGGREGATE_MUTATIONS_QUEUE,
        enqueueOptions: {
          queuePartitionKey: buildMediaAggregateQueuePartitionKey({
            projectId: this.$ctx.project.id,
            entityType,
            entityId,
          }),
        },
      },
    );
  }

  private runCreateWorkflow(
    workflowName: string,
    operation: string,
    input: unknown,
    content: unknown,
  ) {
    return this.$ctx.kernel.getServices().broker.runWorkflow(
      workflowName,
      input,
      {
        source: "time-window",
        organizationId: this.$ctx.project.organizationId,
        resourceId: this.$ctx.project.id,
        operation,
        content,
        requestTimestamp: this.$ctx.requestTimestamp,
        windowMs: 5_000,
      },
      { adminContext: this.$ctx.adminContext },
    );
  }

  private mapFileOperationResult(result: FileOperationResult) {
    return {
      ...result,
      type: result.type.toUpperCase(),
      entityId: result.entityId ? encodeGlobalIdByType(result.entityId, GlobalIdEntity.File) : null,
      source: result.source ? this.resolvers.mediaSource(result.source) : null,
    };
  }
}

function mapFileUpdateOperations(input: MutationFileUpdateArgs["operations"]): {
  operations: FileUpdateOperation[];
  userErrors: UserError[];
} {
  const operations: FileUpdateOperation[] = [];
  const userErrors: UserError[] = [];
  if (input.fields) {
    const params = compactObject(input.fields);
    if (Object.keys(params).length === 0) {
      userErrors.push(invalidOperationError(["operations", "fields"], "fields cannot be empty"));
    } else {
      if (input.fields.previewFileId) {
        const id = safeDecodeGlobalId(input.fields.previewFileId, GlobalIdEntity.File);
        if (!id) {
          userErrors.push(invalidIdError("operations", "fields", "previewFileId"));
        } else {
          params.previewFileId = id;
        }
      }
      operations.push({
        type: "fields",
        params: params as FileFieldsParams,
        meta: { fieldPrefix: ["operations", "fields"] },
      });
    }
  }
  if (input.lifecycle) {
    operations.push({
      type: "lifecycle",
      action: input.lifecycle.action === "RESTORE" ? "restore" : "clearError",
      meta: { fieldPrefix: ["operations", "lifecycle"] },
    });
  }
  for (const [index, source] of (input.sources ?? []).entries()) {
    const prefix = ["operations", "sources", String(index)];
    const sourceFileId = safeDecodeGlobalId(source.sourceFileId, GlobalIdEntity.File);
    if (!sourceFileId) {
      userErrors.push(invalidIdError(...prefix, "sourceFileId"));
      continue;
    }
    if (source.action === "CREATE") {
      if (!source.values?.kind || !source.values.format) {
        userErrors.push(
          invalidOperationError(prefix, "CREATE requires values.kind and values.format"),
        );
        continue;
      }
      operations.push({
        type: "sourceCreate",
        sourceFileId,
        values: {
          kind: source.values.kind,
          format: source.values.format,
          ...(source.values.sortOrder == null ? {} : { sortOrder: source.values.sortOrder }),
        },
        meta: { fieldPrefix: prefix },
      });
    } else if (source.action === "UPDATE") {
      if (!source.values || Object.keys(source.values).length === 0) {
        userErrors.push(invalidOperationError(prefix, "UPDATE requires non-empty values"));
        continue;
      }
      operations.push({
        type: "sourceUpdate",
        sourceFileId,
        values: compactObject(source.values) as {
          kind?: string;
          format?: string;
          sortOrder?: number;
        },
        meta: { fieldPrefix: prefix },
      });
    } else {
      operations.push({ type: "sourceDelete", sourceFileId, meta: { fieldPrefix: prefix } });
    }
  }
  if (input.sources && input.sources.length === 0) {
    userErrors.push({
      message: "sources cannot be empty",
      field: ["operations", "sources"],
      code: "EMPTY_OPERATION_LIST",
    });
  }
  return { operations, userErrors };
}

function sourceError(
  source: "upload" | "external",
  error: { message: string; field?: readonly string[] | null; code?: string | null },
) {
  return { ...error, field: ["input", source, ...(error.field ?? [])] };
}

function compactObject(value: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined));
}

function safeDecodeGlobalId(globalId: string, expectedType: GlobalIdType): string | null {
  try {
    return decodeGlobalIdByType(globalId, expectedType);
  } catch {
    return null;
  }
}

function invalidIdError(...field: string[]): UserError {
  return { message: "Invalid global ID", field, code: "INVALID_ID" };
}

function invalidOperationError(field: string[], message: string): UserError {
  return { message, field, code: "INVALID_OPERATION" };
}

function emptyOperationsError(entity: string): UserError {
  return {
    message: `${entity} update requires at least one operation`,
    field: ["operations"],
    code: "EMPTY_OPERATIONS",
  };
}
