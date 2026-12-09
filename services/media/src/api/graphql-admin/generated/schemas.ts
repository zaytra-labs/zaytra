import * as z from 'zod'
import * as types from './types.js'


type definedNonNullAny = {};

export const isDefinedNonNullAny = (v: any): v is definedNonNullAny => v !== undefined && v !== null;

export const definedNonNullAnySchema = z.any().refine((v) => isDefinedNonNullAny(v));

export const CdnConfigurationLifecycleActionSchema: z.ZodType<types.CdnConfigurationLifecycleAction, types.CdnConfigurationLifecycleAction> = z.enum(types.CdnConfigurationLifecycleAction);

export const CdnConfigurationOperationTypeSchema: z.ZodType<types.CdnConfigurationOperationType, types.CdnConfigurationOperationType> = z.enum(types.CdnConfigurationOperationType);

export const CdnRoutingRuleOperationActionSchema: z.ZodType<types.CdnRoutingRuleOperationAction, types.CdnRoutingRuleOperationAction> = z.enum(types.CdnRoutingRuleOperationAction);

export const FileLifecycleActionSchema: z.ZodType<types.FileLifecycleAction, types.FileLifecycleAction> = z.enum(types.FileLifecycleAction);

export const FileOperationTypeSchema: z.ZodType<types.FileOperationType, types.FileOperationType> = z.enum(types.FileOperationType);

export const FileOrderFieldSchema: z.ZodType<types.FileOrderField, types.FileOrderField> = z.enum(types.FileOrderField);

export const FileProviderSchema: z.ZodType<types.FileProvider, types.FileProvider> = z.enum(types.FileProvider);

export const FileStateScopeSchema: z.ZodType<types.FileStateScope, types.FileStateScope> = z.enum(types.FileStateScope);

export const FileUploadFromUrlItemStatusSchema: z.ZodType<types.FileUploadFromUrlItemStatus, types.FileUploadFromUrlItemStatus> = z.enum(types.FileUploadFromUrlItemStatus);

export const FileUploadFromUrlJobStatusSchema: z.ZodType<types.FileUploadFromUrlJobStatus, types.FileUploadFromUrlJobStatus> = z.enum(types.FileUploadFromUrlJobStatus);

export const FileUsageOrderFieldSchema: z.ZodType<types.FileUsageOrderField, types.FileUsageOrderField> = z.enum(types.FileUsageOrderField);

export const ImageContentTypeSchema: z.ZodType<types.ImageContentType, types.ImageContentType> = z.enum(types.ImageContentType);

export const ImageFitModeSchema: z.ZodType<types.ImageFitMode, types.ImageFitMode> = z.enum(types.ImageFitMode);

export const ImageGravitySchema: z.ZodType<types.ImageGravity, types.ImageGravity> = z.enum(types.ImageGravity);

export const LocaleCodeSchema: z.ZodType<types.LocaleCode, types.LocaleCode> = z.enum(types.LocaleCode);

export const MediaProcessingStatusSchema: z.ZodType<types.MediaProcessingStatus, types.MediaProcessingStatus> = z.enum(types.MediaProcessingStatus);

export const MediaSourceOperationActionSchema: z.ZodType<types.MediaSourceOperationAction, types.MediaSourceOperationAction> = z.enum(types.MediaSourceOperationAction);

export const MediaTypeSchema: z.ZodType<types.MediaType, types.MediaType> = z.enum(types.MediaType);

export const SortDirectionSchema: z.ZodType<types.SortDirection, types.SortDirection> = z.enum(types.SortDirection);

export function BooleanFilterSchema(): z.ZodType<types.BooleanFilter> {
  return z.object({
    _eq: z.boolean().nullish(),
    _is: z.boolean().nullish(),
    _isNot: z.boolean().nullish(),
    _neq: z.boolean().nullish()
  })
}

export function BucketCreateInputSchema(): z.ZodType<types.BucketCreateInput> {
  return z.object({
    bucketName: z.string(),
    endpointUrl: z.string().nullish(),
    priority: z.number().nullish(),
    region: z.string().nullish(),
    status: z.string().nullish()
  })
}

export function CdnConfigurationCreateInputSchema(): z.ZodType<types.CdnConfigurationCreateInput> {
  return z.object({
    baseUrl: z.string(),
    enabled: z.boolean().nullish(),
    name: z.string(),
    pathPrefix: z.string().nullish(),
    provider: z.string(),
    providerConfig: z.record(z.string(), z.unknown()).nullish(),
    secretRef: z.string().nullish(),
    signingMode: z.string().nullish(),
    transformConfig: z.record(z.string(), z.unknown()).nullish(),
    transformStrategy: z.string().nullish(),
    urlTemplate: z.string().nullish()
  })
}

export function CdnConfigurationFieldsInputSchema(): z.ZodType<types.CdnConfigurationFieldsInput> {
  return z.object({
    baseUrl: z.string().nullish(),
    enabled: z.boolean().nullish(),
    isDefault: z.boolean().nullish(),
    name: z.string().nullish(),
    pathPrefix: z.string().nullish(),
    provider: z.string().nullish(),
    providerConfig: z.record(z.string(), z.unknown()).nullish(),
    secretRef: z.string().nullish(),
    signingMode: z.string().nullish(),
    transformConfig: z.record(z.string(), z.unknown()).nullish(),
    transformStrategy: z.string().nullish(),
    urlTemplate: z.string().nullish()
  })
}

export function CdnConfigurationLifecycleOperationInputSchema(): z.ZodType<types.CdnConfigurationLifecycleOperationInput> {
  return z.object({
    action: CdnConfigurationLifecycleActionSchema
  })
}

export function CdnConfigurationTestInputSchema(): z.ZodType<types.CdnConfigurationTestInput> {
  return z.object({
    configuration: z.lazy(() => CdnConfigurationCreateInputSchema()),
    objectPath: z.string(),
    transform: z.lazy(() => ImageTransformInputSchema().nullish())
  })
}

export function CdnConfigurationUpdateInputSchema(): z.ZodType<types.CdnConfigurationUpdateInput> {
  return z.object({
    fields: z.lazy(() => CdnConfigurationFieldsInputSchema().nullish()),
    lifecycle: z.lazy(() => CdnConfigurationLifecycleOperationInputSchema().nullish()),
    routingRules: z.array(z.lazy(() => CdnRoutingRuleOperationInputSchema())).nullish()
  })
}

export function CdnRoutingRuleCreateInputSchema(): z.ZodType<types.CdnRoutingRuleCreateInput> {
  return z.object({
    conditions: z.record(z.string(), z.unknown()).nullish(),
    enabled: z.boolean().nullish(),
    name: z.string(),
    priority: z.number().nullish(),
    transformOverrides: z.record(z.string(), z.unknown()).nullish()
  })
}

export function CdnRoutingRuleOperationInputSchema(): z.ZodType<types.CdnRoutingRuleOperationInput> {
  return z.object({
    action: CdnRoutingRuleOperationActionSchema,
    create: z.lazy(() => CdnRoutingRuleCreateInputSchema().nullish()),
    routingRuleId: z.string().nullish(),
    update: z.lazy(() => CdnRoutingRuleUpdateInputSchema().nullish())
  })
}

export function CdnRoutingRuleUpdateInputSchema(): z.ZodType<types.CdnRoutingRuleUpdateInput> {
  return z.object({
    conditions: z.record(z.string(), z.unknown()).nullish(),
    enabled: z.boolean().nullish(),
    name: z.string().nullish(),
    priority: z.number().nullish(),
    transformOverrides: z.record(z.string(), z.unknown()).nullish()
  })
}

export function DateTimeFilterSchema(): z.ZodType<types.DateTimeFilter> {
  return z.object({
    _between: z.array(z.string()).nullish(),
    _eq: z.string().nullish(),
    _gt: z.string().nullish(),
    _gte: z.string().nullish(),
    _in: z.array(z.string()).nullish(),
    _is: z.boolean().nullish(),
    _isNot: z.boolean().nullish(),
    _lt: z.string().nullish(),
    _lte: z.string().nullish(),
    _neq: z.string().nullish(),
    _notIn: z.array(z.string()).nullish()
  })
}

export function FileCreateExternalInputSchema(): z.ZodType<types.FileCreateExternalInput> {
  return z.object({
    altText: z.string().nullish(),
    durationMs: z.number().nullish(),
    externalId: z.string(),
    height: z.number().nullish(),
    originalName: z.string().nullish(),
    provider: FileProviderSchema,
    providerMeta: z.record(z.string(), z.unknown()).nullish(),
    thumbnailUrl: z.string().nullish(),
    url: z.string(),
    width: z.number().nullish()
  })
}

export function FileFieldsUpdateInputSchema(): z.ZodType<types.FileFieldsUpdateInput> {
  return z.object({
    altText: z.string().nullish(),
    mediaType: MediaTypeSchema.nullish(),
    meta: z.record(z.string(), z.unknown()).nullish(),
    originalName: z.string().nullish(),
    previewFileId: z.string().nullish(),
    processingError: z.string().nullish(),
    processingStatus: MediaProcessingStatusSchema.nullish(),
    thumbhash: z.string().nullish()
  })
}

export function FileLifecycleOperationInputSchema(): z.ZodType<types.FileLifecycleOperationInput> {
  return z.object({
    action: FileLifecycleActionSchema
  })
}

export function FileOrderByInputSchema(): z.ZodType<types.FileOrderByInput> {
  return z.object({
    direction: SortDirectionSchema,
    field: FileOrderFieldSchema
  })
}

export function FileUpdateInputSchema(): z.ZodType<types.FileUpdateInput> {
  return z.object({
    fields: z.lazy(() => FileFieldsUpdateInputSchema().nullish()),
    lifecycle: z.lazy(() => FileLifecycleOperationInputSchema().nullish()),
    sources: z.array(z.lazy(() => MediaSourceOperationInputSchema())).nullish()
  })
}

export function FileUploadFromUrlInputSchema(): z.ZodType<types.FileUploadFromUrlInput> {
  return z.object({
    requestKey: z.string(),
    urls: z.array(z.string())
  })
}

export function FileUploadInputSchema(): z.ZodType<types.FileUploadInput> {
  return z.object({
    altText: z.string().nullish(),
    file: z.custom<Promise<import("graphql-upload-minimal").FileUpload>>()
  })
}

export function FileUsageOrderByInputSchema(): z.ZodType<types.FileUsageOrderByInput> {
  return z.object({
    direction: SortDirectionSchema,
    field: FileUsageOrderFieldSchema
  })
}

export function FileUsageWhereInputSchema(): z.ZodType<types.FileUsageWhereInput> {
  return z.object({
    _and: z.array(z.lazy(() => FileUsageWhereInputSchema())).nullish(),
    _not: z.lazy(() => FileUsageWhereInputSchema().nullish()),
    _or: z.array(z.lazy(() => FileUsageWhereInputSchema())).nullish(),
    count: z.lazy(() => IntFilterSchema().nullish())
  })
}

export function FileWhereInputSchema(): z.ZodType<types.FileWhereInput> {
  return z.object({
    _and: z.array(z.lazy(() => FileWhereInputSchema())).nullish(),
    _not: z.lazy(() => FileWhereInputSchema().nullish()),
    _or: z.array(z.lazy(() => FileWhereInputSchema())).nullish(),
    altText: z.lazy(() => StringFilterSchema().nullish()),
    assetGroupId: z.lazy(() => IdFilterSchema().nullish()),
    contentHash: z.lazy(() => StringFilterSchema().nullish()),
    createdAt: z.lazy(() => DateTimeFilterSchema().nullish()),
    durationMs: z.lazy(() => IntFilterSchema().nullish()),
    ext: z.lazy(() => StringFilterSchema().nullish()),
    height: z.lazy(() => IntFilterSchema().nullish()),
    id: z.lazy(() => IdFilterSchema().nullish()),
    idempotencyKey: z.lazy(() => StringFilterSchema().nullish()),
    isProcessed: z.lazy(() => BooleanFilterSchema().nullish()),
    mediaType: z.lazy(() => StringFilterSchema().nullish()),
    meta: z.lazy(() => StringFilterSchema().nullish()),
    mimeType: z.lazy(() => StringFilterSchema().nullish()),
    originalName: z.lazy(() => StringFilterSchema().nullish()),
    previewFileId: z.lazy(() => IdFilterSchema().nullish()),
    processedAt: z.lazy(() => DateTimeFilterSchema().nullish()),
    processingError: z.lazy(() => StringFilterSchema().nullish()),
    processingStatus: z.lazy(() => StringFilterSchema().nullish()),
    provider: z.lazy(() => StringFilterSchema().nullish()),
    sizeBytes: z.lazy(() => IntFilterSchema().nullish()),
    sourceUrl: z.lazy(() => StringFilterSchema().nullish()),
    thumbhash: z.lazy(() => StringFilterSchema().nullish()),
    updatedAt: z.lazy(() => DateTimeFilterSchema().nullish()),
    url: z.lazy(() => StringFilterSchema().nullish()),
    usage: z.lazy(() => FileUsageWhereInputSchema().nullish()),
    width: z.lazy(() => IntFilterSchema().nullish())
  })
}

export function FloatFilterSchema(): z.ZodType<types.FloatFilter> {
  return z.object({
    _between: z.array(z.number()).nullish(),
    _eq: z.number().nullish(),
    _gt: z.number().nullish(),
    _gte: z.number().nullish(),
    _in: z.array(z.number()).nullish(),
    _is: z.boolean().nullish(),
    _isNot: z.boolean().nullish(),
    _lt: z.number().nullish(),
    _lte: z.number().nullish(),
    _neq: z.number().nullish(),
    _notIn: z.array(z.number()).nullish()
  })
}

export function IdFilterSchema(): z.ZodType<types.IdFilter> {
  return z.object({
    _eq: z.string().nullish(),
    _in: z.array(z.string()).nullish(),
    _is: z.boolean().nullish(),
    _isNot: z.boolean().nullish(),
    _neq: z.string().nullish(),
    _notIn: z.array(z.string()).nullish()
  })
}

export function ImageTransformInputSchema(): z.ZodType<types.ImageTransformInput> {
  return z.object({
    fit: ImageFitModeSchema.nullish(),
    gravity: ImageGravitySchema.nullish(),
    maxHeight: z.number().nullish(),
    maxWidth: z.number().nullish(),
    preferredContentType: ImageContentTypeSchema.nullish(),
    quality: z.number().nullish(),
    scale: z.number().default(1).nullish()
  })
}

export function IntFilterSchema(): z.ZodType<types.IntFilter> {
  return z.object({
    _between: z.array(z.number()).nullish(),
    _eq: z.number().nullish(),
    _gt: z.number().nullish(),
    _gte: z.number().nullish(),
    _in: z.array(z.number()).nullish(),
    _is: z.boolean().nullish(),
    _isNot: z.boolean().nullish(),
    _lt: z.number().nullish(),
    _lte: z.number().nullish(),
    _neq: z.number().nullish(),
    _notIn: z.array(z.number()).nullish()
  })
}

export function MediaSourceOperationInputSchema(): z.ZodType<types.MediaSourceOperationInput> {
  return z.object({
    action: MediaSourceOperationActionSchema,
    sourceFileId: z.string(),
    values: z.lazy(() => MediaSourceValuesInputSchema().nullish())
  })
}

export function MediaSourceValuesInputSchema(): z.ZodType<types.MediaSourceValuesInput> {
  return z.object({
    format: z.string().nullish(),
    kind: z.string().nullish(),
    sortOrder: z.number().nullish()
  })
}

export function StringFilterSchema(): z.ZodType<types.StringFilter> {
  return z.object({
    _contains: z.string().nullish(),
    _containsi: z.string().nullish(),
    _endsWith: z.string().nullish(),
    _endsWithi: z.string().nullish(),
    _eq: z.string().nullish(),
    _in: z.array(z.string()).nullish(),
    _is: z.boolean().nullish(),
    _isNot: z.boolean().nullish(),
    _neq: z.string().nullish(),
    _notContains: z.string().nullish(),
    _notContainsi: z.string().nullish(),
    _notIn: z.array(z.string()).nullish(),
    _startsWith: z.string().nullish(),
    _startsWithi: z.string().nullish()
  })
}
