import type { WorkflowExecutionContext } from "@zaytra/service-runtime";
import type {
  NotificationChannel,
  NotificationDefinitionKey,
  NotificationPurpose,
  NotificationRecipientSnapshot,
} from "@zaytra/broker-contracts";
import { ZodError } from "zod";
import {
  withProjectEnvelope,
  type ProjectEnvelope,
} from "../../infrastructure/templates/ProjectEnvelope.js";
import { BaseScript, Transactional } from "../../kernel/BaseScript.js";

export interface MaterializeNotificationParams {
  command?: Pick<WorkflowExecutionContext, "commandId" | "requestHash">;
  projectId: string;
  organizationId: string;
  key: NotificationDefinitionKey;
  sourceEventId?: string;
  sourceEventType?: string;
  sourceService: string;
  sourceIdempotencyKey: string;
  subject: { type: string; id: string };
  correlationId: string;
  recipients?: readonly NotificationRecipientSnapshot[];
  locale?: string;
  /** Domain data from the producer, without `project`. */
  data: Record<string, unknown>;
  /** Attached to the data once it matches the definition's contract. */
  project: ProjectEnvelope;
  purpose?: NotificationPurpose;
  forcedChannels?: readonly NotificationChannel[];
}

export interface MaterializeNotificationResult {
  occurrenceId?: string;
  deliveryIds: string[];
  deduplicated: boolean;
  skippedReason?: "DISABLED" | "NO_RECIPIENT" | "INVALID_DATA";
}

export class MaterializeNotificationScript extends BaseScript<
  MaterializeNotificationParams,
  MaterializeNotificationResult
> {
  @Transactional()
  protected async execute(
    params: MaterializeNotificationParams,
  ): Promise<MaterializeNotificationResult> {
    if (params.projectId !== this.context.project.id) {
      throw new Error("PROJECT_CONTEXT_MISMATCH");
    }
    if (params.command) {
      return this.repository.commandResults.once(params.command, "enqueue", () =>
        this.materialize(params),
      );
    }
    return this.materialize(params);
  }

  private async materialize(
    params: MaterializeNotificationParams,
  ): Promise<MaterializeNotificationResult> {
    const definition = this.definitions.get(params.key);
    const definitionSetting = await this.repository.settings.getDefinitionSetting(params.key);
    const enabled = definition.optional ? (definitionSetting?.enabled ?? false) : true;
    if (!enabled && params.purpose !== "TEST") {
      return {
        deliveryIds: [],
        deduplicated: false,
        skippedReason: "DISABLED",
      };
    }

    // The contract is checked once, after the enabled check, for this definition alone.
    let data: Record<string, unknown>;
    try {
      data = withProjectEnvelope(definition.dataSchema.parse(params.data), params.project);
    } catch (error) {
      if (!(error instanceof ZodError)) {
        throw error;
      }
      // Bad data of one notification does not stop the other notifications of the same event.
      this.logger.warn(
        { key: params.key, sourceEventId: params.sourceEventId, issues: error.issues },
        "Notification data does not match its contract",
      );
      return { deliveryIds: [], deduplicated: false, skippedReason: "INVALID_DATA" };
    }

    // A test goes to the address the user entered, never to the staff of the definition.
    let recipients = [...(params.recipients ?? [])];
    if (definition.recipientPolicy === "STAFF_CONFIGURATION" && params.purpose !== "TEST") {
      recipients = await this.repository.staff.resolveRecipients(params.key);
    }

    const channels = await this.resolveChannels(params);
    const targets: Array<{
      recipient: NotificationRecipientSnapshot;
      channels: readonly NotificationChannel[];
    }> = recipients.map((recipient) => ({ recipient, channels }));

    const materialized = await this.repository.deliveries.materialize({
      organizationId: params.organizationId,
      definitionKey: params.key,
      sourceEventId: params.sourceEventId,
      sourceEventType: params.sourceEventType,
      sourceService: params.sourceService,
      sourceIdempotencyKey: params.sourceIdempotencyKey,
      subject: params.subject,
      correlationId: params.correlationId,
      data,
      recipients,
      channels,
      targets,
      purpose: params.purpose ?? "BUSINESS",
      locale: params.locale,
    });
    return {
      ...materialized,
      skippedReason: targets.length === 0 ? ("NO_RECIPIENT" as const) : undefined,
    };
  }

  private async resolveChannels(
    params: MaterializeNotificationParams,
  ): Promise<NotificationChannel[]> {
    const definition = this.definitions.get(params.key);
    if (params.forcedChannels) {
      for (const channel of params.forcedChannels) {
        if (!definition.allowedChannels.includes(channel)) {
          throw new Error(`CHANNEL_NOT_ALLOWED:${channel}`);
        }
      }
      return [...new Set(params.forcedChannels)];
    }

    const settings = await this.repository.settings.listChannelSettings(params.key);
    return definition.allowedChannels.filter((channel) => {
      const configured = settings.find((entry) => entry.channel === channel);
      return configured?.enabled ?? definition.defaultChannels.includes(channel);
    });
  }

  protected handleError(error: unknown): never {
    throw error;
  }
}
