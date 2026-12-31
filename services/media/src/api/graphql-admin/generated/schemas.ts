import * as temporal from '@zaytra/drizzle-query'
import * as z from 'zod'
import * as types from './types.js'


type definedNonNullAny = {};

export const isDefinedNonNullAny = (v: any): v is definedNonNullAny => v !== undefined && v !== null;

export const definedNonNullAnySchema = z.any().refine((v) => isDefinedNonNullAny(v));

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

export function CalendarDateFilterSchema(): z.ZodType<types.CalendarDateFilter> {
  return z.object({
    _between: z.array(temporal.calendarDateSchema).nullish(),
    _eq: temporal.calendarDateSchema.nullish(),
    _gt: temporal.calendarDateSchema.nullish(),
    _gte: temporal.calendarDateSchema.nullish(),
    _in: z.array(temporal.calendarDateSchema).nullish(),
    _is: z.boolean().nullish(),
    _isNot: z.boolean().nullish(),
    _lt: temporal.calendarDateSchema.nullish(),
    _lte: temporal.calendarDateSchema.nullish(),
    _neq: temporal.calendarDateSchema.nullish(),
    _notIn: z.array(temporal.calendarDateSchema).nullish()
  })
}

export function DateTimeFilterSchema(): z.ZodType<types.DateTimeFilter> {
  return z.object({
    _between: z.array(temporal.instantSchema).nullish(),
    _eq: temporal.instantSchema.nullish(),
    _gt: temporal.instantSchema.nullish(),
    _gte: temporal.instantSchema.nullish(),
    _in: z.array(temporal.instantSchema).nullish(),
    _is: z.boolean().nullish(),
    _isNot: z.boolean().nullish(),
    _lt: temporal.instantSchema.nullish(),
    _lte: temporal.instantSchema.nullish(),
    _neq: temporal.instantSchema.nullish(),
    _notIn: z.array(temporal.instantSchema).nullish()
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

export function FileCreateInputSchema(): z.ZodType<types.FileCreateInput> {
  return z.object({
    external: z.lazy(() => FileCreateExternalInputSchema().nullish()),
    upload: z.lazy(() => FileUploadInputSchema().nullish())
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
    createdAt: z.lazy(() => DateTimeFilterSchema().nullish()),
    durationMs: z.lazy(() => IntFilterSchema().nullish()),
    ext: z.lazy(() => StringFilterSchema().nullish()),
    height: z.lazy(() => IntFilterSchema().nullish()),
    id: z.lazy(() => IdFilterSchema().nullish()),
    isProcessed: z.lazy(() => BooleanFilterSchema().nullish()),
    mediaType: z.lazy(() => StringFilterSchema().nullish()),
    mimeType: z.lazy(() => StringFilterSchema().nullish()),
    originalName: z.lazy(() => StringFilterSchema().nullish()),
    processingStatus: z.lazy(() => StringFilterSchema().nullish()),
    provider: z.lazy(() => StringFilterSchema().nullish()),
    sizeBytes: z.lazy(() => IntFilterSchema().nullish()),
    updatedAt: z.lazy(() => DateTimeFilterSchema().nullish()),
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

export function LocalDateTimeFilterSchema(): z.ZodType<types.LocalDateTimeFilter> {
  return z.object({
    _between: z.array(temporal.localDateTimeSchema).nullish(),
    _eq: temporal.localDateTimeSchema.nullish(),
    _gt: temporal.localDateTimeSchema.nullish(),
    _gte: temporal.localDateTimeSchema.nullish(),
    _in: z.array(temporal.localDateTimeSchema).nullish(),
    _is: z.boolean().nullish(),
    _isNot: z.boolean().nullish(),
    _lt: temporal.localDateTimeSchema.nullish(),
    _lte: temporal.localDateTimeSchema.nullish(),
    _neq: temporal.localDateTimeSchema.nullish(),
    _notIn: z.array(temporal.localDateTimeSchema).nullish()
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
