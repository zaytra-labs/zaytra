import * as temporal from '@zaytra/drizzle-query'
import * as z from 'zod'
import * as types from './types.js'


type definedNonNullAny = {};

export const isDefinedNonNullAny = (v: any): v is definedNonNullAny => v !== undefined && v !== null;

export const definedNonNullAnySchema = z.any().refine((v) => isDefinedNonNullAny(v));

export const AuditActionSchema: z.ZodType<types.AuditAction, types.AuditAction> = z.enum(types.AuditAction);

export const AuditActorTypeSchema: z.ZodType<types.AuditActorType, types.AuditActorType> = z.enum(types.AuditActorType);

export const AuditChangeKindSchema: z.ZodType<types.AuditChangeKind, types.AuditChangeKind> = z.enum(types.AuditChangeKind);

export const AuditOperationActionSchema: z.ZodType<types.AuditOperationAction, types.AuditOperationAction> = z.enum(types.AuditOperationAction);

export const AuditValueStateSchema: z.ZodType<types.AuditValueState, types.AuditValueState> = z.enum(types.AuditValueState);

export const LocaleCodeSchema: z.ZodType<types.LocaleCode, types.LocaleCode> = z.enum(types.LocaleCode);

export function AuditCommentCreateInputSchema(): z.ZodType<types.AuditCommentCreateInput> {
  return z.object({
    clientMutationId: z.string(),
    entityId: z.string(),
    message: z.string()
  })
}

export function AuditEntryWhereInputSchema(): z.ZodType<types.AuditEntryWhereInput> {
  return z.object({
    actions: z.array(AuditActionSchema).nullish(),
    actorId: z.string().nullish(),
    aggregateId: z.string().nullish(),
    aggregateType: z.string().nullish(),
    commands: z.array(z.string()).nullish(),
    correlationId: z.string().nullish(),
    eventType: z.string().nullish(),
    historyBefore: temporal.instantSchema.nullish(),
    historyFrom: temporal.instantSchema.nullish(),
    occurredFrom: temporal.instantSchema.nullish(),
    occurredTo: temporal.instantSchema.nullish(),
    sourceService: z.string().nullish(),
    targetId: z.string().nullish()
  })
}
