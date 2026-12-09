import { Injectable } from "@nestjs/common";
import { InjectBroker, ServiceBroker, Workflow } from "@zaytra/service-runtime";
import { TemplateDefinitionRegistry } from "../infrastructure/templates/TemplateDefinitionRegistry.js";
import { MaterializationWorkflowBase } from "./MaterializationWorkflowBase.js";
import type { IngestEventWorkflowInput, MaterializationWorkflowResult } from "./types.js";

@Injectable()
export class NotificationIngestEventWorkflow extends MaterializationWorkflowBase {
  constructor(@InjectBroker("notifications") broker: ServiceBroker) {
    super(broker);
  }

  @Workflow("ingestEvent", { idempotencyStrategy: "content" })
  async run(input: IngestEventWorkflowInput): Promise<MaterializationWorkflowResult> {
    if (input.registryVersion !== TemplateDefinitionRegistry.VERSION) {
      throw new Error("NOTIFICATION_REGISTRY_VERSION_MISMATCH");
    }
    const { event } = input;
    if (event.context.organizationId.length === 0) {
      throw new Error("EVENT_ORGANIZATION_REQUIRED");
    }
    const snapshot = event.payload.notification;
    if (!snapshot || snapshot.projectId.length === 0) {
      throw new Error("NOTIFICATION_SNAPSHOT_REQUIRED");
    }

    const definitions = this.kernel.definitions.forEvent(event.eventType);
    if (definitions.length === 0) {
      return { occurrenceIds: [], deliveryIds: [], skipped: [] };
    }
    const project = await this.loadProject({
      projectId: snapshot.projectId,
      organizationId: event.context.organizationId,
    });
    const context = {
      projectId: snapshot.projectId,
      organizationId: event.context.organizationId,
      locale: snapshot.locale,
      defaultLocale: project.defaultLocale,
      requestId: `notification-event-${event.eventId}`,
      displayName: project.displayName,
      timezone: project.timezone,
      email: project.email,
    };
    const result: MaterializationWorkflowResult = {
      occurrenceIds: [],
      deliveryIds: [],
      skipped: [],
    };
    for (const definition of definitions) {
      const materialized = await this.materialize({
        context,
        params: {
          projectId: snapshot.projectId,
          organizationId: event.context.organizationId,
          key: definition.key,
          sourceEventId: event.eventId,
          sourceEventType: event.eventType,
          sourceService: event.source,
          sourceIdempotencyKey: `${input.registryVersion}:${event.eventId}`,
          subject: event.subject,
          correlationId: event.context.correlationId,
          recipients: snapshot.recipients,
          locale: snapshot.locale,
          data: snapshot.data,
          project,
        },
      });
      if (materialized.occurrenceId) {
        result.occurrenceIds.push(materialized.occurrenceId);
      }
      result.deliveryIds.push(...materialized.deliveryIds);
      if (materialized.skippedReason) {
        result.skipped.push({
          key: definition.key,
          reason: materialized.skippedReason,
        });
      }
    }
    for (const deliveryId of result.deliveryIds) {
      await this.startDelivery({
        ...context,
        deliveryId,
      });
    }
    return result;
  }
}
