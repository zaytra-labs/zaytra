import { getConfig } from "@zaytra/service-config";
import { Injectable } from "@nestjs/common";
import type {
  DomainEvent,
  EventBatchHandlerResponse,
  EventHandlerDelivery,
} from "@zaytra/event-contracts";
import { AUDIT_FACT } from "@zaytra/event-contracts/platform";
import {
  EventHandlers,
  InjectBroker,
  ServiceBroker,
  type BrokerCallContext,
} from "@zaytra/service-runtime";
import { PlatformBatchEventHandler } from "@zaytra/service-runtime/platform";
import { AuditIngestion } from "../domain/AuditIngestion.js";
import { Kernel } from "../kernel/Kernel.js";

@Injectable()
export class AuditEventHandlers extends EventHandlers {
  private ingestion?: AuditIngestion;
  constructor(@InjectBroker("audit") broker: ServiceBroker) {
    super(broker);
  }

  @PlatformBatchEventHandler([AUDIT_FACT], { retry: { maxAttempts: 10 } })
  async handleEventBatch(
    params: { events: DomainEvent[]; deliveries: EventHandlerDelivery[] },
    context: BrokerCallContext,
  ): Promise<EventBatchHandlerResponse> {
    const { events, deliveries } = params;
    if (events.length !== deliveries.length || context.caller.kind !== "event" || context.app) {
      return {
        success: false,
        error: {
          code: "AUDIT_EVENT_REJECTED",
          message: "Invalid audit delivery",
          retryable: false,
        },
      };
    }
    this.ingestion ??= new AuditIngestion(
      Kernel.getInstance().repository.entries,
      async (organizationId, ids) =>
        (await this.broker.call<{ ids: string[] }>("iam.auditProjectIds", { organizationId, ids }))
          .ids,
    );
    const outcomes = await this.ingestion.ingest(
      events,
      deliveries.map(
        (d, i) =>
          events[i]?.source === context.caller.service &&
          (!events[i]?.context?.instanceId ||
            events[i]?.context?.instanceId === getConfig().workflows?.instance_id) &&
          !!d?.idempotencyKey?.trim(),
      ),
    );
    const failures = outcomes.filter((outcome) => !outcome.success);
    const first = failures[0];
    if (!first) {
      return { success: true };
    }
    return {
      success: false,
      outcomes,
      failedEventIds: failures.map((f) => f.eventId),
      error: {
        code: first.code,
        message: first.message,
        retryable: failures.some((f) => f.retryable),
      },
    };
  }
}
