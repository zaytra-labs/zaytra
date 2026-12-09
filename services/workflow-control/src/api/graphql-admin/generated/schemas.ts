import * as z from 'zod'
import * as types from './types.js'


type definedNonNullAny = {};

export const isDefinedNonNullAny = (v: any): v is definedNonNullAny => v !== undefined && v !== null;

export const definedNonNullAnySchema = z.any().refine((v) => isDefinedNonNullAny(v));

export const DbosApplicationOrderFieldSchema: z.ZodType<types.DbosApplicationOrderField, types.DbosApplicationOrderField> = z.enum(types.DbosApplicationOrderField);

export const DbosExecutorOrderFieldSchema: z.ZodType<types.DbosExecutorOrderField, types.DbosExecutorOrderField> = z.enum(types.DbosExecutorOrderField);

export const DbosExecutorStateSchema: z.ZodType<types.DbosExecutorState, types.DbosExecutorState> = z.enum(types.DbosExecutorState);

export const DbosWorkflowDefinitionOrderFieldSchema: z.ZodType<types.DbosWorkflowDefinitionOrderField, types.DbosWorkflowDefinitionOrderField> = z.enum(types.DbosWorkflowDefinitionOrderField);

export const DbosWorkflowOrderFieldSchema: z.ZodType<types.DbosWorkflowOrderField, types.DbosWorkflowOrderField> = z.enum(types.DbosWorkflowOrderField);

export const LocaleCodeSchema: z.ZodType<types.LocaleCode, types.LocaleCode> = z.enum(types.LocaleCode);

export const SortDirectionSchema: z.ZodType<types.SortDirection, types.SortDirection> = z.enum(types.SortDirection);

export function BooleanFilterSchema(): z.ZodType<types.BooleanFilter> {
  return z.object({
    _eq: z.boolean().nullish(),
    _is: z.boolean().nullish(),
    _isNot: z.boolean().nullish(),
    _neq: z.boolean().nullish()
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

export function DbosApplicationOrderByInputSchema(): z.ZodType<types.DbosApplicationOrderByInput> {
  return z.object({
    direction: SortDirectionSchema,
    field: DbosApplicationOrderFieldSchema
  })
}

export function DbosApplicationWhereInputSchema(): z.ZodType<types.DbosApplicationWhereInput> {
  return z.object({
    _and: z.array(z.lazy(() => DbosApplicationWhereInputSchema())).nullish(),
    _not: z.lazy(() => DbosApplicationWhereInputSchema().nullish()),
    _or: z.array(z.lazy(() => DbosApplicationWhereInputSchema())).nullish(),
    createdAt: z.lazy(() => DateTimeFilterSchema().nullish()),
    enabled: z.lazy(() => BooleanFilterSchema().nullish()),
    environment: z.lazy(() => StringFilterSchema().nullish()),
    executorTimeoutSeconds: z.lazy(() => IntFilterSchema().nullish()),
    name: z.lazy(() => StringFilterSchema().nullish()),
    systemSchema: z.lazy(() => StringFilterSchema().nullish()),
    updatedAt: z.lazy(() => DateTimeFilterSchema().nullish())
  })
}

export function DbosExecutorOrderByInputSchema(): z.ZodType<types.DbosExecutorOrderByInput> {
  return z.object({
    direction: SortDirectionSchema,
    field: DbosExecutorOrderFieldSchema
  })
}

export function DbosExecutorRecoverInputSchema(): z.ZodType<types.DbosExecutorRecoverInput> {
  return z.object({
    executorIncarnationId: z.string(),
    reason: z.string().nullish()
  })
}

export function DbosExecutorWhereInputSchema(): z.ZodType<types.DbosExecutorWhereInput> {
  return z.object({
    _and: z.array(z.lazy(() => DbosExecutorWhereInputSchema())).nullish(),
    _not: z.lazy(() => DbosExecutorWhereInputSchema().nullish()),
    _or: z.array(z.lazy(() => DbosExecutorWhereInputSchema())).nullish(),
    applicationVersion: z.lazy(() => StringFilterSchema().nullish()),
    disconnectedAt: z.lazy(() => DateTimeFilterSchema().nullish()),
    executorId: z.lazy(() => StringFilterSchema().nullish()),
    instance: z.lazy(() => StringFilterSchema().nullish()),
    lastHeartbeatAt: z.lazy(() => DateTimeFilterSchema().nullish()),
    registeredAt: z.lazy(() => DateTimeFilterSchema().nullish()),
    retiredAt: z.lazy(() => DateTimeFilterSchema().nullish()),
    runtime: z.lazy(() => StringFilterSchema().nullish()),
    state: z.lazy(() => StringFilterSchema().nullish())
  })
}

export function DbosMetricsInputSchema(): z.ZodType<types.DbosMetricsInput> {
  return z.object({
    from: z.string(),
    metricClass: z.string(),
    to: z.string()
  })
}

export function DbosScheduleWhereInputSchema(): z.ZodType<types.DbosScheduleWhereInput> {
  return z.object({
    includeContext: z.boolean().default(false).nullish(),
    namePrefixes: z.array(z.string()).nullish(),
    statuses: z.array(z.string()).nullish(),
    workflowNames: z.array(z.string()).nullish()
  })
}

export function DbosStepAggregateInputSchema(): z.ZodType<types.DbosStepAggregateInput> {
  return z.object({
    completedFrom: z.string().nullish(),
    completedTo: z.string().nullish(),
    functionNames: z.array(z.string()).nullish(),
    groupByFunctionName: z.boolean().default(false).nullish(),
    groupByStatus: z.boolean().default(false).nullish(),
    includeCount: z.boolean().default(true).nullish(),
    includeMaximumDurationMilliseconds: z.boolean().default(false).nullish(),
    statuses: z.array(z.string()).nullish(),
    timeBucketMilliseconds: z.string().nullish(),
    workflowIdPrefixes: z.array(z.string()).nullish()
  })
}

export function DbosWorkflowAggregateInputSchema(): z.ZodType<types.DbosWorkflowAggregateInput> {
  return z.object({
    groupByApplicationVersion: z.boolean().default(false).nullish(),
    groupByExecutorId: z.boolean().default(false).nullish(),
    groupByQueueName: z.boolean().default(false).nullish(),
    groupByStatus: z.boolean().default(false).nullish(),
    groupByWorkflowName: z.boolean().default(false).nullish(),
    includeCount: z.boolean().default(true).nullish(),
    includeEarliestCreatedAt: z.boolean().default(false).nullish(),
    includeMaximumQueueWaitMilliseconds: z.boolean().default(false).nullish(),
    includeMaximumTotalLatencyMilliseconds: z.boolean().default(false).nullish(),
    timeBucketMilliseconds: z.string().nullish(),
    where: z.lazy(() => DbosWorkflowWhereInputSchema().nullish())
  })
}

export function DbosWorkflowCancelInputSchema(): z.ZodType<types.DbosWorkflowCancelInput> {
  return z.object({
    cancelChildren: z.boolean().default(false).nullish(),
    reason: z.string().nullish(),
    workflowId: z.string()
  })
}

export function DbosWorkflowDefinitionOrderByInputSchema(): z.ZodType<types.DbosWorkflowDefinitionOrderByInput> {
  return z.object({
    direction: SortDirectionSchema,
    field: DbosWorkflowDefinitionOrderFieldSchema
  })
}

export function DbosWorkflowDefinitionWhereInputSchema(): z.ZodType<types.DbosWorkflowDefinitionWhereInput> {
  return z.object({
    _and: z.array(z.lazy(() => DbosWorkflowDefinitionWhereInputSchema())).nullish(),
    _not: z.lazy(() => DbosWorkflowDefinitionWhereInputSchema().nullish()),
    _or: z.array(z.lazy(() => DbosWorkflowDefinitionWhereInputSchema())).nullish(),
    applicationVersion: z.lazy(() => StringFilterSchema().nullish()),
    queueName: z.lazy(() => StringFilterSchema().nullish()),
    service: z.lazy(() => StringFilterSchema().nullish()),
    workerGroup: z.lazy(() => StringFilterSchema().nullish()),
    workflowClassName: z.lazy(() => StringFilterSchema().nullish()),
    workflowName: z.lazy(() => StringFilterSchema().nullish())
  })
}

export function DbosWorkflowForkInputSchema(): z.ZodType<types.DbosWorkflowForkInput> {
  return z.object({
    applicationVersion: z.string().nullish(),
    newWorkflowId: z.string().nullish(),
    queueName: z.string().nullish(),
    queuePartitionKey: z.string().nullish(),
    reason: z.string().nullish(),
    startStep: z.number(),
    workflowId: z.string()
  })
}

export function DbosWorkflowOrderByInputSchema(): z.ZodType<types.DbosWorkflowOrderByInput> {
  return z.object({
    direction: SortDirectionSchema,
    field: DbosWorkflowOrderFieldSchema
  })
}

export function DbosWorkflowResumeInputSchema(): z.ZodType<types.DbosWorkflowResumeInput> {
  return z.object({
    queueName: z.string().nullish(),
    reason: z.string().nullish(),
    workflowId: z.string()
  })
}

export function DbosWorkflowWhereInputSchema(): z.ZodType<types.DbosWorkflowWhereInput> {
  return z.object({
    _and: z.array(z.lazy(() => DbosWorkflowWhereInputSchema())).nullish(),
    _not: z.lazy(() => DbosWorkflowWhereInputSchema().nullish()),
    _or: z.array(z.lazy(() => DbosWorkflowWhereInputSchema())).nullish(),
    applicationVersion: z.lazy(() => StringFilterSchema().nullish()),
    completedAt: z.lazy(() => DateTimeFilterSchema().nullish()),
    createdAt: z.lazy(() => DateTimeFilterSchema().nullish()),
    executorId: z.lazy(() => StringFilterSchema().nullish()),
    forkedFromWorkflowId: z.lazy(() => StringFilterSchema().nullish()),
    parentWorkflowId: z.lazy(() => StringFilterSchema().nullish()),
    queueName: z.lazy(() => StringFilterSchema().nullish()),
    recoveryAttempts: z.lazy(() => IntFilterSchema().nullish()),
    service: z.lazy(() => StringFilterSchema().nullish()),
    sourceUpdatedAt: z.lazy(() => DateTimeFilterSchema().nullish()),
    status: z.lazy(() => StringFilterSchema().nullish()),
    workflowClassName: z.lazy(() => StringFilterSchema().nullish()),
    workflowId: z.lazy(() => StringFilterSchema().nullish()),
    workflowName: z.lazy(() => StringFilterSchema().nullish())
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
