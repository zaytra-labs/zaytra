import { createHash } from "node:crypto";
import type { NotificationChannel, NotificationDefinitionKey } from "@zaytra/broker-contracts";
import type { TemplateDefinitionRegistry } from "../infrastructure/templates/TemplateDefinitionRegistry.js";

export interface DefaultTemplate {
  key: NotificationDefinitionKey;
  channel: Extract<NotificationChannel, "EMAIL" | "SMS">;
  locale: string;
  /** Declaring service and a content hash, so a changed default never reuses a compiled one. */
  sourceVersion: string;
  subjectTemplate?: string;
  bodyTemplate: string;
  plainTextTemplate?: string;
}

/** Default templates declared by the owners of the registered definitions. */
export function createDefaultTemplateManifest(
  definitions: TemplateDefinitionRegistry,
): ReadonlyMap<string, DefaultTemplate> {
  const templates = new Map<string, DefaultTemplate>();
  for (const definition of definitions.list()) {
    for (const template of definition.defaultTemplates) {
      const id = templateId(definition.key, template.channel, template.locale);
      if (templates.has(id)) {
        throw new Error(`Duplicate default template ${id}`);
      }
      templates.set(id, {
        key: definition.key,
        channel: template.channel,
        locale: template.locale,
        sourceVersion: `${definition.service}-defaults-${createHash("sha256")
          .update(JSON.stringify(template))
          .digest("hex")
          .slice(0, 12)}`,
        subjectTemplate: template.subject,
        bodyTemplate: template.body,
        plainTextTemplate: template.plainText,
      });
    }
  }
  return templates;
}

export function templateId(
  key: NotificationDefinitionKey,
  channel: NotificationChannel,
  locale: string,
): string {
  return `${key}:${channel}:${locale}`;
}
