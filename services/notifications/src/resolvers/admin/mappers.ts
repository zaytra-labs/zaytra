import type {
  NotificationAudience as DomainNotificationAudience,
  NotificationChannel as DomainNotificationChannel,
  NotificationDefinitionKey,
  NotificationTemplateVariable,
} from "@zaytra/broker-contracts";
import {
  NotificationAudience,
  NotificationChannel,
  type NotificationTemplateVariable as GraphQLNotificationTemplateVariable,
} from "../../api/graphql-admin/generated/types.js";

export function toDefinitionKey(value: string): NotificationDefinitionKey {
  return value as NotificationDefinitionKey;
}

export function toDomainChannel(value: NotificationChannel): DomainNotificationChannel {
  switch (value) {
    case NotificationChannel.Email:
      return "EMAIL";
    case NotificationChannel.Sms:
      return "SMS";
  }
}

export function toGraphQLChannel(value: DomainNotificationChannel): NotificationChannel {
  switch (value) {
    case "EMAIL":
      return NotificationChannel.Email;
    case "SMS":
      return NotificationChannel.Sms;
  }
}

export function toGraphQLAudience(value: DomainNotificationAudience): NotificationAudience {
  return value === "USER" ? NotificationAudience.User : NotificationAudience.Staff;
}

export function toGraphQLTemplateVariable(
  variable: NotificationTemplateVariable,
): GraphQLNotificationTemplateVariable {
  return {
    path: variable.path,
    type: variable.type,
    required: variable.required,
    description: variable.description,
    children: variable.children?.map(toGraphQLTemplateVariable) ?? null,
  };
}

export function optional<T>(value: T | null | undefined): T | undefined {
  return value ?? undefined;
}

export function optionalStringRecord(
  value: Record<string, unknown> | null | undefined,
): Record<string, string> | undefined {
  if (value === null || value === undefined) {
    return undefined;
  }
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, String(entry)]));
}
