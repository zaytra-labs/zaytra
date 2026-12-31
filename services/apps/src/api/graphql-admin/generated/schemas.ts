import * as temporal from '@zaytra/drizzle-query'
import * as z from 'zod'
import * as types from './types.js'


type definedNonNullAny = {};

export const isDefinedNonNullAny = (v: any): v is definedNonNullAny => v !== undefined && v !== null;

export const definedNonNullAnySchema = z.any().refine((v) => isDefinedNonNullAny(v));

export const AdminExtensionOwnerKindSchema: z.ZodType<types.AdminExtensionOwnerKind, types.AdminExtensionOwnerKind> = z.enum(types.AdminExtensionOwnerKind);

export const AppCapabilityAssignmentModeSchema: z.ZodType<types.AppCapabilityAssignmentMode, types.AppCapabilityAssignmentMode> = z.enum(types.AppCapabilityAssignmentMode);

export const AppCapabilityAssignmentStatusSchema: z.ZodType<types.AppCapabilityAssignmentStatus, types.AppCapabilityAssignmentStatus> = z.enum(types.AppCapabilityAssignmentStatus);

export const AppCapabilityBindingStatusSchema: z.ZodType<types.AppCapabilityBindingStatus, types.AppCapabilityBindingStatus> = z.enum(types.AppCapabilityBindingStatus);

export const AppCapabilityReadinessStatusSchema: z.ZodType<types.AppCapabilityReadinessStatus, types.AppCapabilityReadinessStatus> = z.enum(types.AppCapabilityReadinessStatus);

export const AppInstallationHealthStatusSchema: z.ZodType<types.AppInstallationHealthStatus, types.AppInstallationHealthStatus> = z.enum(types.AppInstallationHealthStatus);

export const AppInstallationLifecycleOperationActionSchema: z.ZodType<types.AppInstallationLifecycleOperationAction, types.AppInstallationLifecycleOperationAction> = z.enum(types.AppInstallationLifecycleOperationAction);

export const AppInstallationOperationTypeSchema: z.ZodType<types.AppInstallationOperationType, types.AppInstallationOperationType> = z.enum(types.AppInstallationOperationType);

export const AppInstallationSecretOperationActionSchema: z.ZodType<types.AppInstallationSecretOperationAction, types.AppInstallationSecretOperationAction> = z.enum(types.AppInstallationSecretOperationAction);

export const AppInstallationStatusSchema: z.ZodType<types.AppInstallationStatus, types.AppInstallationStatus> = z.enum(types.AppInstallationStatus);

export const AppLifecycleActorTypeSchema: z.ZodType<types.AppLifecycleActorType, types.AppLifecycleActorType> = z.enum(types.AppLifecycleActorType);

export const AppLifecycleOperationStatusSchema: z.ZodType<types.AppLifecycleOperationStatus, types.AppLifecycleOperationStatus> = z.enum(types.AppLifecycleOperationStatus);

export const AppLifecycleOperationTypeSchema: z.ZodType<types.AppLifecycleOperationType, types.AppLifecycleOperationType> = z.enum(types.AppLifecycleOperationType);

export const AppOrderFieldSchema: z.ZodType<types.AppOrderField, types.AppOrderField> = z.enum(types.AppOrderField);

export const AppReceiverRotationBlockedReasonSchema: z.ZodType<types.AppReceiverRotationBlockedReason, types.AppReceiverRotationBlockedReason> = z.enum(types.AppReceiverRotationBlockedReason);

export const AppReceiverTokenActionSchema: z.ZodType<types.AppReceiverTokenAction, types.AppReceiverTokenAction> = z.enum(types.AppReceiverTokenAction);

export const AppRuntimeHealthStatusSchema: z.ZodType<types.AppRuntimeHealthStatus, types.AppRuntimeHealthStatus> = z.enum(types.AppRuntimeHealthStatus);

export const AppRuntimeStatusSchema: z.ZodType<types.AppRuntimeStatus, types.AppRuntimeStatus> = z.enum(types.AppRuntimeStatus);

export const LocaleCodeSchema: z.ZodType<types.LocaleCode, types.LocaleCode> = z.enum(types.LocaleCode);

export const SortDirectionSchema: z.ZodType<types.SortDirection, types.SortDirection> = z.enum(types.SortDirection);

export function AppInstallationConfigurationUpdateInputSchema(): z.ZodType<types.AppInstallationConfigurationUpdateInput> {
  return z.object({
    configuration: z.record(z.string(), z.unknown())
  })
}

export function AppInstallationCreateInputSchema(): z.ZodType<types.AppInstallationCreateInput> {
  return z.object({
    appCode: z.string(),
    configuration: z.record(z.string(), z.unknown()).nullish(),
    grantedScopes: z.array(z.string()).nullish(),
    secrets: z.array(z.lazy(() => AppSecretInputSchema())).nullish()
  })
}

export function AppInstallationLifecycleOperationInputSchema(): z.ZodType<types.AppInstallationLifecycleOperationInput> {
  return z.object({
    action: AppInstallationLifecycleOperationActionSchema
  })
}

export function AppInstallationScopesReplaceInputSchema(): z.ZodType<types.AppInstallationScopesReplaceInput> {
  return z.object({
    grantedScopes: z.array(z.string())
  })
}

export function AppInstallationSecretOperationInputSchema(): z.ZodType<types.AppInstallationSecretOperationInput> {
  return z.object({
    action: AppInstallationSecretOperationActionSchema,
    name: z.string(),
    value: z.string()
  })
}

export function AppInstallationUpdateInputSchema(): z.ZodType<types.AppInstallationUpdateInput> {
  return z.object({
    configuration: z.lazy(() => AppInstallationConfigurationUpdateInputSchema().nullish()),
    lifecycle: z.lazy(() => AppInstallationLifecycleOperationInputSchema().nullish()),
    receiverToken: z.lazy(() => AppReceiverTokenOperationInputSchema().nullish()),
    scopes: z.lazy(() => AppInstallationScopesReplaceInputSchema().nullish()),
    secrets: z.array(z.lazy(() => AppInstallationSecretOperationInputSchema())).nullish()
  })
}

export function AppOrderByInputSchema(): z.ZodType<types.AppOrderByInput> {
  return z.object({
    direction: SortDirectionSchema,
    field: AppOrderFieldSchema
  })
}

export function AppReceiverTokenOperationInputSchema(): z.ZodType<types.AppReceiverTokenOperationInput> {
  return z.object({
    action: AppReceiverTokenActionSchema
  })
}

export function AppSecretInputSchema(): z.ZodType<types.AppSecretInput> {
  return z.object({
    name: z.string(),
    value: z.string()
  })
}

export function AppWhereInputSchema(): z.ZodType<types.AppWhereInput> {
  return z.object({
    _and: z.array(z.lazy(() => AppWhereInputSchema())).nullish(),
    _not: z.lazy(() => AppWhereInputSchema().nullish()),
    _or: z.array(z.lazy(() => AppWhereInputSchema())).nullish(),
    capabilities: z.lazy(() => StringFilterSchema().nullish()),
    code: z.lazy(() => StringFilterSchema().nullish()),
    displayName: z.lazy(() => StringFilterSchema().nullish()),
    installed: z.lazy(() => BooleanFilterSchema().nullish()),
    status: z.lazy(() => StringFilterSchema().nullish()),
    updatedAt: z.lazy(() => DateTimeFilterSchema().nullish()),
    version: z.lazy(() => StringFilterSchema().nullish())
  })
}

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
