import * as z from 'zod'
import * as types from './types.js'


type definedNonNullAny = {};

export const isDefinedNonNullAny = (v: any): v is definedNonNullAny => v !== undefined && v !== null;

export const definedNonNullAnySchema = z.any().refine((v) => isDefinedNonNullAny(v));

export const LocaleCodeSchema: z.ZodType<types.LocaleCode, types.LocaleCode> = z.enum(types.LocaleCode);

export const SmtpConfigurationLifecycleActionSchema: z.ZodType<types.SmtpConfigurationLifecycleAction, types.SmtpConfigurationLifecycleAction> = z.enum(types.SmtpConfigurationLifecycleAction);

export const SmtpConfigurationOperationTypeSchema: z.ZodType<types.SmtpConfigurationOperationType, types.SmtpConfigurationOperationType> = z.enum(types.SmtpConfigurationOperationType);

export const SmtpConfigurationProviderSchema: z.ZodType<types.SmtpConfigurationProvider, types.SmtpConfigurationProvider> = z.enum(types.SmtpConfigurationProvider);

export const SmtpConfigurationSecuritySchema: z.ZodType<types.SmtpConfigurationSecurity, types.SmtpConfigurationSecurity> = z.enum(types.SmtpConfigurationSecurity);

export const SmtpConfigurationStatusSchema: z.ZodType<types.SmtpConfigurationStatus, types.SmtpConfigurationStatus> = z.enum(types.SmtpConfigurationStatus);

export function SmtpConfigurationCreateInputSchema(): z.ZodType<types.SmtpConfigurationCreateInput> {
  return z.object({
    displayName: z.string(),
    host: z.string(),
    password: z.string().nullish(),
    port: z.number(),
    provider: SmtpConfigurationProviderSchema,
    security: SmtpConfigurationSecuritySchema,
    username: z.string().nullish()
  })
}

export function SmtpConfigurationFieldsInputSchema(): z.ZodType<types.SmtpConfigurationFieldsInput> {
  return z.object({
    displayName: z.string().nullish(),
    host: z.string().nullish(),
    password: z.string().nullish(),
    port: z.number().nullish(),
    provider: SmtpConfigurationProviderSchema.nullish(),
    security: SmtpConfigurationSecuritySchema.nullish(),
    username: z.string().nullish()
  })
}

export function SmtpConfigurationLifecycleOperationInputSchema(): z.ZodType<types.SmtpConfigurationLifecycleOperationInput> {
  return z.object({
    action: SmtpConfigurationLifecycleActionSchema
  })
}

export function SmtpConfigurationUpdateInputSchema(): z.ZodType<types.SmtpConfigurationUpdateInput> {
  return z.object({
    fields: z.lazy(() => SmtpConfigurationFieldsInputSchema().nullish()),
    lifecycle: z.lazy(() => SmtpConfigurationLifecycleOperationInputSchema().nullish())
  })
}
