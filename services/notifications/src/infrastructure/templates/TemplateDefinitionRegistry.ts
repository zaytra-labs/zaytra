import type {
  NotificationAudience,
  NotificationChannel,
  NotificationDefinitionKey,
  NotificationDefinitionMetadata,
  NotificationTemplateVariable,
} from "@zaytra/broker-contracts";
import {
  collectContributions,
  type NotificationDefinitionDeclaration,
  type ServiceDeclaration,
} from "@zaytra/service-config";
import type { z } from "zod";
import { createDefinitionDataContract, type ContractVariable } from "./DefinitionDataSchema.js";
import { PROJECT_ENVELOPE_VARIABLES } from "./ProjectEnvelope.js";

export type NotificationTrigger = { kind: "EVENT"; eventType: string } | { kind: "ACTION" };

export interface RetentionPolicy {
  snapshotDays: number;
  renderedContentHours: number;
}

export interface NotificationDefaultTemplate {
  channel: Extract<NotificationChannel, "EMAIL" | "SMS">;
  locale: string;
  subject?: string;
  body: string;
  plainText?: string;
}

export interface NotificationDefinition extends Omit<
  NotificationDefinitionMetadata,
  "enabled" | "activeChannels"
> {
  /** Service whose runtime declaration contributes the definition. */
  service: string;
  title: string;
  triggers: readonly NotificationTrigger[];
  /**
   * Contract of the producer's data, without `project`. Strict: a path the definition does not
   * declare fails it.
   */
  dataSchema: z.ZodType<Record<string, unknown>>;
  /** Producer data the preview and test sends render, built from the variable examples. */
  sampleData: Record<string, unknown>;
  recipientPolicy: "SNAPSHOT" | "STAFF_CONFIGURATION";
  retentionPolicy: RetentionPolicy;
  defaultTemplates: readonly NotificationDefaultTemplate[];
}

export const DEFAULT_RETENTION_POLICY: RetentionPolicy = Object.freeze({
  snapshotDays: 30,
  renderedContentHours: 24,
});

const KEY_PATTERN = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9_]*)+$/u;
const DEFAULT_ALLOWED_CHANNELS = ["EMAIL", "SMS"] as const;
const DEFAULT_CHANNELS = ["EMAIL"] as const;

type DefinitionContribution = {
  service: string;
  value: readonly NotificationDefinitionDeclaration<string>[];
};

/**
 * Event types that trigger contributed definitions. Events subscriptions are declared when the
 * handler module is imported, after bootstrap has published every service declaration.
 */
export function listNotificationTriggerEventTypes(
  declarations?: readonly ServiceDeclaration<string>[],
): readonly string[] {
  return [
    ...new Set(
      collectContributions("notificationDefinitions", declarations).flatMap(({ value }) =>
        value.flatMap((definition) =>
          definition.triggerEventType ? [definition.triggerEventType] : [],
        ),
      ),
    ),
  ].sort();
}

/** Notification definitions contributed by the runtime declarations of configured services. */
export class TemplateDefinitionRegistry {
  /** Part of ingest idempotency keys; bump when trigger-to-definition fan-out semantics change. */
  static readonly VERSION = "2026-12-v8";

  private readonly definitions: ReadonlyMap<NotificationDefinitionKey, NotificationDefinition>;
  private readonly eventIndex: ReadonlyMap<string, readonly NotificationDefinition[]>;

  static fromServiceDeclarations(
    declarations?: readonly ServiceDeclaration<string>[],
  ): TemplateDefinitionRegistry {
    return new TemplateDefinitionRegistry(
      collectContributions("notificationDefinitions", declarations),
    );
  }

  constructor(contributions: readonly DefinitionContribution[]) {
    const definitions = new Map<NotificationDefinitionKey, NotificationDefinition>();
    for (const { service, value } of contributions) {
      for (const declaration of value) {
        if (definitions.has(declaration.key)) {
          throw new Error(`Duplicate notification definition ${declaration.key}`);
        }
        definitions.set(declaration.key, toDefinition(service, declaration));
      }
    }
    this.definitions = definitions;

    const eventIndex = new Map<string, NotificationDefinition[]>();
    for (const definition of definitions.values()) {
      for (const trigger of definition.triggers) {
        if (trigger.kind !== "EVENT") {
          continue;
        }
        const entries = eventIndex.get(trigger.eventType) ?? [];
        entries.push(definition);
        eventIndex.set(trigger.eventType, entries);
      }
    }
    this.eventIndex = eventIndex;
  }

  has(key: string): boolean {
    return this.definitions.has(key);
  }

  get(key: NotificationDefinitionKey): NotificationDefinition {
    const definition = this.definitions.get(key);
    if (!definition) {
      throw new Error(`Unknown notification definition ${key}`);
    }
    return definition;
  }

  list(): readonly NotificationDefinition[] {
    return [...this.definitions.values()];
  }

  forEvent(eventType: string): readonly NotificationDefinition[] {
    return this.eventIndex.get(eventType) ?? [];
  }

  listEventTypes(): readonly string[] {
    return [...this.eventIndex.keys()].sort();
  }
}

function toDefinition(
  service: string,
  declaration: NotificationDefinitionDeclaration<string>,
): NotificationDefinition {
  const { key } = declaration;
  if (!KEY_PATTERN.test(key) || !key.startsWith(`${service}.`)) {
    throw new Error(`Notification definition ${key} must be prefixed by its service ${service}`);
  }
  if (declaration.title.trim().length === 0) {
    throw new Error(`Notification definition ${key} requires a title`);
  }
  const allowedChannels = unique(declaration.channels ?? DEFAULT_ALLOWED_CHANNELS);
  const defaultChannels = unique(declaration.defaultChannels ?? DEFAULT_CHANNELS);
  if (allowedChannels.length === 0) {
    throw new Error(`Notification definition ${key} requires at least one channel`);
  }
  for (const channel of defaultChannels) {
    if (!allowedChannels.includes(channel)) {
      throw new Error(`Notification definition ${key} defaults to disallowed channel ${channel}`);
    }
  }
  for (const variable of declaration.variables) {
    if (variable.path === "project" || variable.path.startsWith("project.")) {
      throw new Error(
        `Notification definition ${key} cannot declare the reserved project envelope`,
      );
    }
  }
  const defaultTemplates = declaration.templates.map((template): NotificationDefaultTemplate => ({
    ...template,
  }));
  for (const template of defaultTemplates) {
    if (!allowedChannels.includes(template.channel)) {
      throw new Error(`Notification definition ${key} has a template for ${template.channel}`);
    }
  }
  for (const channel of allowedChannels) {
    if (!defaultTemplates.some((t) => t.channel === channel && t.locale === "en")) {
      throw new Error(`Notification definition ${key} has no default en ${channel} template`);
    }
  }
  const retention = declaration.retention ?? DEFAULT_RETENTION_POLICY;
  if (
    !Number.isInteger(retention.snapshotDays) ||
    retention.snapshotDays < 1 ||
    !Number.isInteger(retention.renderedContentHours) ||
    retention.renderedContentHours < 1
  ) {
    throw new Error(`Notification definition ${key} has an invalid retention policy`);
  }
  const audience: NotificationAudience = declaration.audience;
  let contract: ReturnType<typeof createDefinitionDataContract>;
  try {
    contract = createDefinitionDataContract(declaration.variables);
  } catch (error) {
    throw new Error(
      `Notification definition ${key} has an invalid data contract: ${
        error instanceof Error ? error.message : String(error)
      }`,
      { cause: error },
    );
  }
  const variables = catalogue([...PROJECT_ENVELOPE_VARIABLES, ...declaration.variables]);
  return {
    key,
    service,
    title: declaration.title,
    triggers: declaration.triggerEventType
      ? [{ kind: "EVENT", eventType: declaration.triggerEventType }]
      : [{ kind: "ACTION" }],
    audience,
    optional: declaration.optional,
    allowedChannels,
    defaultChannels,
    variables,
    dataSchema: contract.schema,
    sampleData: contract.sample,
    recipientPolicy: audience === "STAFF" ? "STAFF_CONFIGURATION" : "SNAPSHOT",
    retentionPolicy: {
      snapshotDays: retention.snapshotDays,
      renderedContentHours: retention.renderedContentHours,
    },
    defaultTemplates,
  };
}

/** The variable catalogue without the examples that only build the sample data. */
function catalogue(variables: readonly ContractVariable[]): NotificationTemplateVariable[] {
  return variables.map(({ path, type, required, description, children }) => ({
    path,
    type,
    required,
    description,
    ...(children ? { children: catalogue(children) } : {}),
  }));
}

function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}
