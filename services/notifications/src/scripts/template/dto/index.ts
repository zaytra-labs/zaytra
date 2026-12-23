import type {
  NotificationChannel,
  NotificationDefinitionKey,
  PreviewNotificationParams,
  PreviewNotificationResult,
} from "@zaytra/broker-contracts";
import type { NotificationTemplateRenderer } from "../../../infrastructure/templates/NotificationTemplateRenderer.js";

export type NotificationEffectiveTemplateView = Awaited<
  ReturnType<NotificationTemplateRenderer["getEffectiveTemplate"]>
>;

export interface NotificationTemplateQueryParams {
  key: NotificationDefinitionKey;
  channel: NotificationChannel;
  locale: string;
}

export interface NotificationTemplateUpdateParams extends NotificationTemplateQueryParams {
  subjectTemplate?: string;
  bodyTemplate: string;
  plainTextTemplate?: string;
}

export type NotificationPreviewParams = Omit<
  PreviewNotificationParams,
  "projectId" | "organizationId"
>;

export type NotificationPreviewView = PreviewNotificationResult;
