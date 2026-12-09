import { Injectable } from "@nestjs/common";
import {
  listAuditedEventTypes,
  type DomainEvent,
  type EventBatchHandlerResponse,
  type EventHandlerDelivery,
  type EventHandlerResponse,
} from "@zaytra/event-contracts";
import { ZodError } from "zod";
import {
  EventHandlers,
  InjectBroker,
  ServiceBroker,
  type BrokerCallContext,
} from "@zaytra/service-runtime";
import { PlatformBatchEventHandler } from "@zaytra/service-runtime/platform";
import { AuditEventRejectedError, parseAuditEvent } from "../domain/index.js";
import { Kernel } from "../kernel/Kernel.js";

interface AuditEventParams {
  readonly event: DomainEvent<string, Record<string, unknown>>;
  readonly delivery: EventHandlerDelivery;
}

interface AuditBatchEventParams {
  readonly events: DomainEvent<string, Record<string, unknown>>[];
  readonly deliveries: EventHandlerDelivery[];
}

@Injectable()
export class AuditEventHandlers extends EventHandlers {
  constructor(@InjectBroker("audit") broker: ServiceBroker) {
    super(broker);
  }

  // Only a batch handler: Events never calls a single handler of a type that has a batch one.
  // The audited types come from service declarations, registered before this module loads.
  @PlatformBatchEventHandler(listAuditedEventTypes(), { retry: { maxAttempts: 10 } })
  async handleEventBatch(
    params: AuditBatchEventParams,
    context: BrokerCallContext,
  ): Promise<EventBatchHandlerResponse> {
    if (params.events.length !== params.deliveries.length) {
      return {
        success: false,
        error: {
          message: "Audit batch events and deliveries must have equal lengths",
          code: "AUDIT_EVENT_REJECTED",
          retryable: false,
        },
      };
    }

    const results = await Promise.all(
      params.events.map((event, index) =>
        this.processEvent({ event, delivery: params.deliveries[index]! }, context),
      ),
    );
    const failures = results.flatMap((result, index) =>
      result.success ? [] : [{ eventId: params.events[index]!.eventId, error: result.error }],
    );
    if (failures.length === 0) {
      return { success: true };
    }

    return {
      success: false,
      error: {
        message: [...new Set(failures.map(({ error }) => error.message))].join("; "),
        code: "AUDIT_BATCH_PARTIAL_FAILURE",
        retryable: failures.some(({ error }) => error.retryable),
      },
      failedEventIds: failures.map(({ eventId }) => eventId),
    };
  }

  private async processEvent(
    params: AuditEventParams,
    context: BrokerCallContext,
  ): Promise<EventHandlerResponse<{ auditRecordedAt: string }>> {
    // Audit is a projection of aggregate lifecycle events only. Other domain events
    // remain intentionally outside this activity trail.
    if (!hasAuditEnvelope(params.event.payload)) {
      return { success: true };
    }
    if (context.caller.kind !== "event" || !params.delivery?.idempotencyKey) {
      return {
        success: false,
        error: {
          message: "Audit ingestion requires a trusted event delivery",
          code: "AUDIT_EVENT_REJECTED",
          retryable: false,
        },
      };
    }
    try {
      const receipt = await Kernel.getInstance().repository.entries.append(
        parseAuditEvent(params.event),
      );
      return { success: true, data: { auditRecordedAt: receipt.recordedAt } };
    } catch (error) {
      const validationError = isRejectedAuditEvent(error);
      return {
        success: false,
        error: {
          message: error instanceof Error ? error.message : "Audit event ingestion failed",
          code: validationError ? "AUDIT_EVENT_REJECTED" : "AUDIT_EVENT_INGEST_FAILED",
          retryable: !validationError,
        },
      };
    }
  }
}

function hasAuditEnvelope(payload: Record<string, unknown>): boolean {
  return typeof payload.audit === "object" && payload.audit !== null;
}

function isRejectedAuditEvent(error: unknown): boolean {
  if (error instanceof ZodError || error instanceof AuditEventRejectedError) {
    return true;
  }
  if (!(error instanceof Error)) {
    return false;
  }
  const code = (error as Error & { code?: unknown }).code;
  return code === "23505";
}
