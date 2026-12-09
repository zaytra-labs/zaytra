import * as z from 'zod'
import * as types from './types.js'


type definedNonNullAny = {};

export const isDefinedNonNullAny = (v: any): v is definedNonNullAny => v !== undefined && v !== null;

export const definedNonNullAnySchema = z.any().refine((v) => isDefinedNonNullAny(v));

export const LocaleCodeSchema: z.ZodType<types.LocaleCode, types.LocaleCode> = z.enum(types.LocaleCode);

export const NotificationAudienceSchema: z.ZodType<types.NotificationAudience, types.NotificationAudience> = z.enum(types.NotificationAudience);

export const NotificationChannelSchema: z.ZodType<types.NotificationChannel, types.NotificationChannel> = z.enum(types.NotificationChannel);

export const NotificationConfigurationOperationTypeSchema: z.ZodType<types.NotificationConfigurationOperationType, types.NotificationConfigurationOperationType> = z.enum(types.NotificationConfigurationOperationType);

export const StaffNotificationRecipientOperationActionSchema: z.ZodType<types.StaffNotificationRecipientOperationAction, types.StaffNotificationRecipientOperationAction> = z.enum(types.StaffNotificationRecipientOperationAction);

export function NotificationChannelOperationInputSchema(): z.ZodType<types.NotificationChannelOperationInput> {
  return z.object({
    values: z.lazy(() => NotificationChannelSettingInputSchema())
  })
}

export function NotificationChannelSettingInputSchema(): z.ZodType<types.NotificationChannelSettingInput> {
  return z.object({
    channel: NotificationChannelSchema,
    enabled: z.boolean(),
    key: z.string(),
    replyTo: z.string().nullish(),
    senderEmail: z.string().nullish(),
    senderName: z.string().nullish()
  })
}

export function NotificationConfigurationUpdateInputSchema(): z.ZodType<types.NotificationConfigurationUpdateInput> {
  return z.object({
    channels: z.array(z.lazy(() => NotificationChannelOperationInputSchema())).nullish(),
    definitions: z.array(z.lazy(() => NotificationDefinitionOperationInputSchema())).nullish(),
    staffRecipients: z.array(z.lazy(() => StaffNotificationRecipientOperationInputSchema())).nullish(),
    templates: z.array(z.lazy(() => NotificationTemplateOperationInputSchema())).nullish()
  })
}

export function NotificationDefinitionOperationInputSchema(): z.ZodType<types.NotificationDefinitionOperationInput> {
  return z.object({
    enabled: z.boolean(),
    key: z.string()
  })
}

export function NotificationDefinitionSetEnabledInputSchema(): z.ZodType<types.NotificationDefinitionSetEnabledInput> {
  return z.object({
    enabled: z.boolean(),
    key: z.string()
  })
}

export function NotificationPreviewInputSchema(): z.ZodType<types.NotificationPreviewInput> {
  return z.object({
    bodyTemplate: z.string().nullish(),
    channel: NotificationChannelSchema,
    key: z.string(),
    locale: LocaleCodeSchema.nullish(),
    plainTextTemplate: z.string().nullish(),
    subjectTemplate: z.string().nullish()
  })
}

export function NotificationTemplateOperationInputSchema(): z.ZodType<types.NotificationTemplateOperationInput> {
  return z.object({
    values: z.lazy(() => NotificationTemplateUpdateInputSchema())
  })
}

export function NotificationTemplateUpdateInputSchema(): z.ZodType<types.NotificationTemplateUpdateInput> {
  return z.object({
    bodyTemplate: z.string(),
    channel: NotificationChannelSchema,
    key: z.string(),
    locale: LocaleCodeSchema,
    plainTextTemplate: z.string().nullish(),
    subjectTemplate: z.string().nullish()
  })
}

export function NotificationTestMessageInputSchema(): z.ZodType<types.NotificationTestMessageInput> {
  return z.object({
    channel: NotificationChannelSchema,
    email: z.string().nullish(),
    key: z.string(),
    locale: LocaleCodeSchema.nullish(),
    name: z.string().nullish(),
    phone: z.string().nullish(),
    recipientId: z.string().nullish(),
    userId: z.string().nullish()
  })
}

export function StaffNotificationRecipientInputSchema(): z.ZodType<types.StaffNotificationRecipientInput> {
  return z.object({
    email: z.string(),
    enabled: z.boolean(),
    eventKeys: z.array(z.string()),
    locale: LocaleCodeSchema,
    name: z.string(),
    timezone: z.string(),
    userId: z.string().nullish()
  })
}

export function StaffNotificationRecipientOperationInputSchema(): z.ZodType<types.StaffNotificationRecipientOperationInput> {
  return z.object({
    action: StaffNotificationRecipientOperationActionSchema,
    recipientId: z.string().nullish(),
    values: z.lazy(() => StaffNotificationRecipientInputSchema().nullish())
  })
}

export function StaffRecipientDeleteInputSchema(): z.ZodType<types.StaffRecipientDeleteInput> {
  return z.object({
    id: z.string()
  })
}
