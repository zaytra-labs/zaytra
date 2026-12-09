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
import { FileResolver } from "./FileResolver.js";
import { BucketResolver } from "./BucketResolver.js";
import { CdnConfigurationResolver } from "./CdnConfigurationResolver.js";
import { CdnRoutingRuleResolver } from "./CdnRoutingRuleResolver.js";
import { CdnDeliveryPreviewResolver } from "./CdnDeliveryPreviewResolver.js";
import { MediaSourceResolver } from "./MediaSourceResolver.js";
import type { ImageTransformOptions } from "../../infrastructure/cdn/index.js";
import { CdnConfigurationTestScript } from "../../scripts/index.js";
import type {
  BucketCreateWorkflowInput,
  BucketCreateWorkflowResult,
} from "../../workflows/bucket-create/dto/index.js";
import type {
  FileCreateExternalWorkflowInput,
  FileCreateExternalWorkflowResult,
} from "../../workflows/file-create-external/dto/index.js";
import type {
  CdnConfigurationCreateWorkflowInput,
  CdnConfigurationCreateWorkflowResult,
} from "../../workflows/cdn-configuration-create/dto/index.js";
import type {
  MediaMutationCdnConfigurationDeleteArgs,
  MediaMutationCdnConfigurationUpdateArgs,
  MediaMutationFileDeleteArgs,
  MediaMutationFileUpdateArgs,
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
import type {
  CdnConfigurationUpdateOperation,
  CdnConfigurationUpdateWorkflowInput,
  CdnConfigurationUpdateWorkflowResult,
} from "../../workflows/cdn-configuration-update/dto/index.js";
import type {
  CdnConfigurationDeleteWorkflowInput,
  CdnConfigurationDeleteWorkflowResult,
} from "../../workflows/cdn-configuration-delete/dto/index.js";
import { FileUploadScript } from "../../scripts/file/index.js";
import type { FileUpload } from "graphql-upload-minimal";

interface UserError {
  readonly message: string;
  readonly field?: readonly string[];
  readonly code?: string;
}

interface CdnConfigurationMutationInput {
  name?: string;
  provider?: string;
  baseUrl?: string;
  pathPrefix?: string;
  enabled?: boolean;
  isDefault?: boolean;
  signingMode?: string;
  secretRef?: string | null;
  transformStrategy?: string;
  urlTemplate?: string | null;
  providerConfig?: Record<string, unknown>;
  transformConfig?: Record<string, unknown>;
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
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(input.requestKey))
      userErrors.push({
        code: "INVALID_REQUEST_KEY",
        message: "Invalid request key",
        field: ["input", "requestKey"],
      });
    if (userErrors.length) return { job: null, userErrors };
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

  async fileUpload({ input }: { input: { file: Promise<FileUpload>; altText?: string } }) {
    const result = await this.$ctx.kernel.runScript(FileUploadScript, input);
    return {
      file: result.file ? this.resolvers.file(result.file.id) : null,
      userErrors: result.userErrors,
    };
  }
  async fileUploadPrivateEvidence({
    input,
  }: {
    input: { file: Promise<FileUpload>; altText?: string };
  }) {
    const result = await this.$ctx.kernel.runScript(FileUploadScript, {
      ...input,
      privateEvidence: true,
    });
    return {
      fileId: result.file ? encodeGlobalIdByType(result.file.id, GlobalIdEntity.File) : null,
      userErrors: result.userErrors,
    };
  }

  async bucketCreate({
    input,
  }: {
    input: {
      bucketName: string;
      region?: string;
      status?: string;
      priority?: number;
      endpointUrl?: string;
    };
  }) {
    const workflowInput: BucketCreateWorkflowInput = {
      params: input,
      context: this.mutationWorkflowContext(),
    };
    const result = (await this.runCreateWorkflow(
      "media.bucketCreate",
      "bucketCreate",
      workflowInput,
      workflowInput.params,
    )) as BucketCreateWorkflowResult;
    return {
      bucket: result.bucket ? this.resolvers.bucket(result.bucket.id) : null,
      userErrors: result.userErrors,
    };
  }

  async cdnConfigurationCreate({
    input,
  }: {
    input: CdnConfigurationMutationInput & { name: string; provider: string; baseUrl: string };
  }) {
    const workflowInput: CdnConfigurationCreateWorkflowInput = {
      params: input,
      context: this.mutationWorkflowContext(),
    };
    const result = (await this.$ctx.kernel.getServices().broker.runWorkflow(
      "media.cdnConfigurationCreate",
      workflowInput,
      {
        source: "time-window",
        organizationId: workflowInput.context.organizationId,
        resourceId: workflowInput.context.projectId,
        operation: "cdnConfigurationCreate",
        content: workflowInput.params,
        requestTimestamp: this.$ctx.requestTimestamp,
        windowMs: 5_000,
      },
      { adminContext: this.$ctx.adminContext },
    )) as CdnConfigurationCreateWorkflowResult;
    return {
      configuration: result.configuration
        ? this.resolvers.cdnConfiguration(result.configuration.id)
        : null,
      userErrors: result.userErrors,
    };
  }

  async cdnConfigurationUpdate(args: MediaMutationCdnConfigurationUpdateArgs) {
    const id = safeDecodeGlobalId(args.cdnConfigurationId, GlobalIdEntity.CdnConfiguration);
    if (!id) {
      return {
        configuration: null,
        operationResults: [],
        userErrors: [invalidIdError("cdnConfigurationId")],
      };
    }
    const mapped = mapCdnConfigurationOperations(args.operations);
    if (mapped.userErrors.length || mapped.operations.length === 0) {
      return {
        configuration: null,
        operationResults: [],
        userErrors: mapped.userErrors.length
          ? mapped.userErrors
          : [emptyOperationsError("CDN configuration")],
      };
    }
    const input: CdnConfigurationUpdateWorkflowInput = {
      cdnConfigurationId: id,
      operations: mapped.operations,
      context: this.mutationWorkflowContext(),
    };
    const result = (await this.runAggregateWorkflow(
      "media.cdnConfigurationUpdate",
      "cdnConfigurationUpdate",
      "cdnConfiguration",
      id,
      input,
      input.operations,
    )) as CdnConfigurationUpdateWorkflowResult;
    return {
      configuration: result.configuration
        ? this.resolvers.cdnConfiguration(result.configuration.id)
        : null,
      operationResults: result.operationResults.map((operation) => ({
        ...operation,
        type: operation.type.toUpperCase(),
        entityId: operation.entityId
          ? encodeGlobalIdByType(operation.entityId, GlobalIdEntity.CdnRoutingRule)
          : null,
        routingRule: operation.routingRule
          ? this.resolvers.cdnRoutingRule(operation.routingRule.id)
          : null,
      })),
      userErrors: result.userErrors,
    };
  }

  async cdnConfigurationDelete(args: MediaMutationCdnConfigurationDeleteArgs) {
    const id = safeDecodeGlobalId(args.cdnConfigurationId, GlobalIdEntity.CdnConfiguration);
    if (!id) {
      return { deletedConfigurationId: null, userErrors: [invalidIdError("cdnConfigurationId")] };
    }
    const input: CdnConfigurationDeleteWorkflowInput = {
      cdnConfigurationId: id,
      context: this.mutationWorkflowContext(),
    };
    const result = (await this.runAggregateWorkflow(
      "media.cdnConfigurationDelete",
      "cdnConfigurationDelete",
      "cdnConfiguration",
      id,
      input,
      {},
    )) as CdnConfigurationDeleteWorkflowResult;
    return {
      deletedConfigurationId: result.deletedConfigurationId
        ? encodeGlobalIdByType(result.deletedConfigurationId, GlobalIdEntity.CdnConfiguration)
        : null,
      userErrors: result.userErrors,
    };
  }

  async cdnConfigurationTest({
    input,
  }: {
    input: {
      configuration: CdnConfigurationMutationInput & {
        name: string;
        provider: string;
        baseUrl: string;
      };
      objectPath: string;
      transform?: ImageTransformOptions | null;
    };
  }) {
    const result = await this.$ctx.kernel.runScript(CdnConfigurationTestScript, {
      ...input.configuration,
      objectPath: input.objectPath,
      transform: input.transform,
    });
    return {
      preview: result.preview ? this.resolvers.cdnDeliveryPreview(result.preview) : null,
      userErrors: result.userErrors,
    };
  }

  async fileCreateExternal({
    input,
  }: {
    input: {
      provider: string;
      externalId: string;
      url: string;
      thumbnailUrl?: string;
      originalName?: string;
      width?: number;
      height?: number;
      durationMs?: number;
      altText?: string;
      providerMeta?: Record<string, unknown>;
    };
  }) {
    const workflowInput: FileCreateExternalWorkflowInput = {
      params: input,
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
      userErrors: result.userErrors,
    };
  }

  async fileUpdate(args: MediaMutationFileUpdateArgs) {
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
    return {
      file: result.file ? this.resolvers.file(result.file.id) : null,
      operationResults: result.operationResults.map((operation) =>
        this.mapFileOperationResult(operation),
      ),
      userErrors: result.userErrors,
    };
  }

  async fileDelete(args: MediaMutationFileDeleteArgs) {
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
    return {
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
      locale: this.$ctx.locale ?? this.$ctx.project.defaultLocale,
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

function mapFileUpdateOperations(input: MediaMutationFileUpdateArgs["operations"]): {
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

function mapCdnConfigurationOperations(
  input: MediaMutationCdnConfigurationUpdateArgs["operations"],
): { operations: CdnConfigurationUpdateOperation[]; userErrors: UserError[] } {
  const operations: CdnConfigurationUpdateOperation[] = [];
  const userErrors: UserError[] = [];
  if (input.fields) {
    const params = compactObject(input.fields);
    if (Object.keys(params).length === 0) {
      userErrors.push(invalidOperationError(["operations", "fields"], "fields cannot be empty"));
    } else {
      operations.push({
        type: "fields",
        params,
        meta: { fieldPrefix: ["operations", "fields"] },
      });
    }
  }
  if (input.lifecycle) {
    operations.push({
      type: "lifecycle",
      action: "setDefault",
      meta: { fieldPrefix: ["operations", "lifecycle"] },
    });
  }
  for (const [index, rule] of (input.routingRules ?? []).entries()) {
    const prefix = ["operations", "routingRules", String(index)];
    const routingRuleId = rule.routingRuleId
      ? safeDecodeGlobalId(rule.routingRuleId, GlobalIdEntity.CdnRoutingRule)
      : null;
    if (rule.routingRuleId && !routingRuleId) {
      userErrors.push(invalidIdError(...prefix, "routingRuleId"));
      continue;
    }
    if (rule.action === "CREATE" && !rule.create) {
      userErrors.push(invalidOperationError(prefix, "CREATE requires create values"));
      continue;
    }
    if (rule.action !== "CREATE" && !routingRuleId) {
      userErrors.push(invalidOperationError(prefix, `${rule.action} requires routingRuleId`));
      continue;
    }
    const params = compactObject(rule.action === "CREATE" ? rule.create! : (rule.update ?? {}));
    if (params.targetCdnConfigurationId) {
      const targetId = safeDecodeGlobalId(
        params.targetCdnConfigurationId as string,
        GlobalIdEntity.CdnConfiguration,
      );
      if (!targetId) {
        userErrors.push(invalidIdError(...prefix, "update", "targetCdnConfigurationId"));
        continue;
      }
      params.cdnConfigurationId = targetId;
      delete params.targetCdnConfigurationId;
    }
    operations.push({
      type:
        rule.action === "CREATE"
          ? "routingRuleCreate"
          : rule.action === "UPDATE"
            ? "routingRuleUpdate"
            : "routingRuleDelete",
      routingRuleId: routingRuleId ?? undefined,
      params,
      meta: { fieldPrefix: prefix },
    });
  }
  if (input.routingRules && input.routingRules.length === 0) {
    userErrors.push({
      message: "routingRules cannot be empty",
      field: ["operations", "routingRules"],
      code: "EMPTY_OPERATION_LIST",
    });
  }
  return { operations, userErrors };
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
