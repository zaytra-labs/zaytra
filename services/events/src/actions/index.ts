import { randomUUID } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { Action, BrokerActions, InjectBroker, ServiceBroker } from "@zaytra/service-runtime";
import type {
  EventAwaitDeliveryInput,
  EventAwaitDeliveryResult,
  EventDispatchInput,
} from "@zaytra/event-contracts";
import { Kernel } from "../kernel/Kernel.js";
import { eventDispatchMetrics } from "../observability/EventDispatchMetrics.js";
import { startDispatchCoordinator } from "../workflows/EventDispatchCoordinator.js";

const AWAIT_DELIVERY_MAX_EVENTS = 1000;
const AWAIT_DELIVERY_MAX_TIMEOUT_MS = 300_000;
const AWAIT_DELIVERY_POLL_MS = 250;

@Injectable()
export class EventsBrokerActions extends BrokerActions {
  constructor(@InjectBroker("events") broker: ServiceBroker) {
    super(broker);
  }

  private get kernel(): Kernel {
    return Kernel.getInstance();
  }

  private get repository() {
    return this.kernel.repository;
  }

  /** Administrative start of the organization coordinator; deduplicated like every other start. */
  @Action("dispatch")
  async dispatch(params: EventDispatchInput): Promise<{ workflowId: string; status: "started" }> {
    if (typeof params.organizationId !== "string" || !params.organizationId.trim()) {
      throw new Error("organizationId is required");
    }
    return startDispatchCoordinator(this.broker, {
      organizationId: params.organizationId,
      workflowId: `events:dispatch:${params.organizationId}:action:${randomUUID()}`,
      idempotency: {
        source: "content",
        organizationId: params.organizationId,
        resourceId: params.organizationId,
        operation: "dispatch",
        content: { organizationId: params.organizationId },
      },
    });
  }

  /**
   * Waits until every event reaches `dispatched` or `failed`, or the timeout passes. For external
   * callers and e2e only: the broker rejects it from event handlers with
   * EVENT_DELIVERY_WAIT_FORBIDDEN, and publication itself never waits for delivery.
   */
  @Action("awaitDelivery", { readOnly: true })
  async awaitDelivery(params: EventAwaitDeliveryInput): Promise<EventAwaitDeliveryResult> {
    const eventIds = [...new Set(params.eventIds)];
    if (!params.organizationId?.trim()) {
      throw new Error("organizationId is required");
    }
    if (eventIds.length === 0 || eventIds.length > AWAIT_DELIVERY_MAX_EVENTS) {
      throw new Error(`eventIds must contain 1..${AWAIT_DELIVERY_MAX_EVENTS} events`);
    }
    if (
      !Number.isFinite(params.timeoutMs) ||
      params.timeoutMs < 0 ||
      params.timeoutMs > AWAIT_DELIVERY_MAX_TIMEOUT_MS
    ) {
      throw new Error(`timeoutMs must be within 0..${AWAIT_DELIVERY_MAX_TIMEOUT_MS}`);
    }
    const deadline = Date.now() + params.timeoutMs;
    for (;;) {
      const statuses = await this.repository.readDeliveryStatuses(params.organizationId, eventIds);
      const events = eventIds.map((eventId) => ({
        eventId,
        status: statuses.get(eventId) ?? ("missing" as const),
      }));
      const completed = events.every(
        (event) => event.status === "dispatched" || event.status === "failed",
      );
      if (completed || Date.now() >= deadline) {
        return { completed, events };
      }
      await new Promise((resolve) =>
        setTimeout(resolve, Math.min(AWAIT_DELIVERY_POLL_MS, deadline - Date.now())),
      );
    }
  }

  @Action("dispatchMetrics", { readOnly: true })
  async dispatchMetrics(): Promise<ReturnType<typeof eventDispatchMetrics>> {
    return eventDispatchMetrics();
  }

  @Action("cleanupDLQ")
  async cleanupDLQ(params: { batchSize?: number }): Promise<{ deleted: number }> {
    const batchSize = params.batchSize ?? 1000;
    const deleted = await this.repository.cleanupExpiredDLQ(batchSize);
    return { deleted };
  }

  @Action("cleanupDomainEvents")
  async cleanupDomainEvents(params: {
    retentionDays?: number;
    batchSize?: number;
  }): Promise<{ deleted: number }> {
    const retentionDays = params.retentionDays ?? 90;
    const batchSize = params.batchSize ?? 5000;
    const cutoffDate = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
    const deleted = await this.repository.cleanupOldDomainEvents(cutoffDate, batchSize);
    return { deleted };
  }
}
