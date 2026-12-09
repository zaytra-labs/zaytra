import { Injectable } from "@nestjs/common";
import { InjectBroker, ServiceBroker, Workflow } from "@zaytra/service-runtime";
import { MaterializationWorkflowBase } from "./MaterializationWorkflowBase.js";
import type { EnqueueWorkflowInput, MaterializationWorkflowResult } from "./types.js";

@Injectable()
export class NotificationEnqueueWorkflow extends MaterializationWorkflowBase {
  constructor(@InjectBroker("notifications") broker: ServiceBroker) {
    super(broker);
  }

  @Workflow("enqueue", { idempotencyStrategy: "client" })
  async run(input: EnqueueWorkflowInput): Promise<MaterializationWorkflowResult> {
    if (input.data === null && input.purpose !== "TEST") {
      throw new Error("NOTIFICATION_DATA_REQUIRED");
    }
    const project = await this.loadProject({
      projectId: input.projectId,
      organizationId: input.organizationId,
    });
    const context = {
      projectId: input.projectId,
      organizationId: input.organizationId,
      locale: input.locale,
      defaultLocale: project.defaultLocale,
      requestId: `notification-action-${input.idempotencyKey}`,
      displayName: project.displayName,
      timezone: project.timezone,
      email: project.email,
    };
    const materialized = await this.materialize({
      context,
      params: {
        ...input,
        // A test renders the definition's sample data.
        data: input.data ?? this.kernel.definitions.get(input.key).sampleData,
        project,
        sourceIdempotencyKey: input.idempotencyKey,
      },
    });
    if (materialized.skippedReason === "INVALID_DATA") {
      throw new Error("NOTIFICATION_DATA_INVALID");
    }
    const result: MaterializationWorkflowResult = {
      occurrenceIds: materialized.occurrenceId ? [materialized.occurrenceId] : [],
      deliveryIds: materialized.deliveryIds,
      skipped: materialized.skippedReason
        ? [{ key: input.key, reason: materialized.skippedReason }]
        : [],
    };
    for (const deliveryId of result.deliveryIds) {
      await this.startDelivery({ ...context, deliveryId });
    }
    return result;
  }
}
