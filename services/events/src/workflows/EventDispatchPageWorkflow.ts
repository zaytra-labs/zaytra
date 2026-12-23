import { type EventScope } from "@zaytra/event-contracts";
import { AUDIT_FACT } from "@zaytra/event-contracts/platform";
import { Injectable } from "@nestjs/common";
import {
  BrokerWorkflows,
  DBOS,
  eventWorkflowContext,
  InjectBroker,
  ServiceBroker,
  Workflow,
  WorkflowStep,
} from "@zaytra/service-runtime";
import type { HandlerInfo } from "@zaytra/event-contracts";
import { getConfig } from "@zaytra/service-config";
import { Kernel } from "../kernel/Kernel.js";
import {
  AcceptDispatchPageScript,
  MarkPageDispatchingScript,
  type DispatchPageAcceptanceResult,
} from "../scripts/DispatchScripts.js";
import { TransactionalStep } from "./EventsTransactionalStep.js";
import type { SelectedEventReference } from "./EventSnapshot.js";
import {
  deliveryWorkflowId,
  eventDeliveryOrderingKey,
  type EventDeliveryInput,
  type EventDeliveryPlan,
} from "./EventDeliveryWorkflow.js";
import {
  BATCH_EVENT_ACTION_SUFFIX,
  DELIVERY_START_CONCURRENCY,
  settlePageWorkflowId,
} from "./EventDispatchPolicy.js";
import { retryMechanismStep } from "./EventMechanismRetry.js";
import type { SettlePageInput } from "./EventSettlePageWorkflow.js";

export interface DispatchPageInput {
  readonly scope: EventScope;
  /** Injected by the broker; only Events may run a dispatch page. */
  readonly callerService?: string;
}

export type DispatchPageResult =
  | { kind: "claimed"; claimed: number }
  | { kind: "empty" }
  | { kind: "windowFull" }
  | { kind: "blocked"; ownerPageId: string };

/** Exact subscriptions of one event type, captured once per page. */
export interface EventSubscriptions {
  eventType: string;
  singles: HandlerInfo[];
  batches: HandlerInfo[];
}

export interface PlannedDelivery extends EventDeliveryInput {
  readonly workflowId: string;
}

/** Single-attempt steps: failures are retried by the mechanism loop, not by DBOS step retry. */
const MECHANISM_STEP = { retry: { maxAttempts: 1, intervalSeconds: 0, backoffRate: 1 } };

/**
 * One page of a scope: accept, snapshot subscriptions, plan, enqueue deliveries, start
 * the page settlement and mark the page. Steps 1–3 replay from checkpoints and steps 4–6 are
 * idempotent, so every gap closes by continuing this same workflow; `locked_by` never moves.
 */
@Injectable()
export class EventDispatchPageWorkflow extends BrokerWorkflows<
  DispatchPageInput,
  DispatchPageResult
> {
  constructor(@InjectBroker("events") broker: ServiceBroker) {
    super(broker);
  }

  get transactionKernel(): Kernel {
    return Kernel.getInstance();
  }

  @Workflow("dispatchPage")
  async run(input: DispatchPageInput): Promise<DispatchPageResult> {
    if (input.callerService !== "events") {
      throw new Error("Only Events may run a dispatch page");
    }
    const pageId = DBOS.workflowID!;
    const acceptance = await retryMechanismStep("events.dispatchPage", "accept", () =>
      this.acceptPage(input.scope, pageId),
    );
    if (acceptance.kind !== "claimed") {
      return acceptance;
    }
    const { records } = acceptance;

    const subscriptions = await retryMechanismStep("events.dispatchPage", "subscriptions", () =>
      this.snapshotSubscriptions([...new Set(records.map((record) => record.eventType))]),
    );
    const deliveries = await retryMechanismStep("events.dispatchPage", "plan", () =>
      this.planPage(records, subscriptions),
    );
    await retryMechanismStep("events.dispatchPage", "enqueueDeliveries", () =>
      this.enqueueDeliveries(input.scope, deliveries),
    );

    const delivered = new Set(deliveries.flatMap((group) => group.eventRefs.map((e) => e.eventId)));
    if (deliveries.length) {
      const settle: SettlePageInput = {
        scope: input.scope,
        pageId,
        deliveries: deliveries.map((group) => ({
          workflowId: group.workflowId,
          service: group.handler.serviceName,
          action: group.handler.action,
          events: group.eventRefs.map((event) => ({
            eventId: event.eventId,
            eventType: event.eventType,
            correlationId: event.context.correlationId,
          })),
        })),
      };
      // Checkpoint the entire acceptance attempt, including broker/registry validation failures.
      await retryMechanismStep("events.dispatchPage", "startSettle", () =>
        this.startSettlePage(settle),
      );
    }

    await retryMechanismStep("events.dispatchPage", "markDispatching", () =>
      this.markDispatching({
        scope: input.scope,
        pageId,
        delivered: records.filter((r) => delivered.has(r.eventId)).map((r) => r.eventId),
        unsubscribed: records.filter((r) => !delivered.has(r.eventId)).map((r) => r.eventId),
      }),
    );
    return { kind: "claimed", claimed: records.length };
  }

  @WorkflowStep(MECHANISM_STEP)
  private async startSettlePage(input: SettlePageInput): Promise<void> {
    // Registry accepts a direct workflow from a step through the API owner's internal DBOS
    // queue. Repeating after lost acknowledgement attaches to the same settlement.
    await this.broker.startWorkflow<SettlePageInput>(
      "events.settlePage",
      input,
      {
        source: "workflow",
        workflowId: input.pageId,
        stepId: "settlePage",
        organizationId: input.scope.scopeType === "organization" ? input.scope.scopeId : undefined,
      },
      {
        workflowId: settlePageWorkflowId(input.pageId),
        workflowContext: eventWorkflowContext(input.scope),
      },
    );
  }

  @TransactionalStep()
  private acceptPage(scope: EventScope, pageId: string): Promise<DispatchPageAcceptanceResult> {
    return this.transactionKernel.executeScript(AcceptDispatchPageScript, {
      scope,
      pageId,
    });
  }

  /** Only exact `service.<eventType>` and `service.<eventType>:batch` actions from manifests. */
  @WorkflowStep(MECHANISM_STEP)
  private async snapshotSubscriptions(eventTypes: string[]): Promise<EventSubscriptions[]> {
    const services = Object.entries(getConfig().services ?? {}).map(
      ([name, service]) => service.broker_name ?? name,
    );
    return eventTypes.map((eventType) => {
      if (eventType === AUDIT_FACT) {
        const batches = this.handlers(
          [getConfig().services?.audit?.broker_name ?? "audit"],
          eventType,
          BATCH_EVENT_ACTION_SUFFIX,
        );
        if (batches.length !== 1) {
          throw new Error("Missing mandatory Audit subscription");
        }
        return { eventType, singles: [], batches };
      }
      return {
        eventType,
        singles: this.handlers(services, eventType, ""),
        batches: this.handlers(services, eventType, BATCH_EVENT_ACTION_SUFFIX),
      };
    });
  }

  /** Deterministic over checkpointed inputs; the checkpoint fixes the delivery IDs for resume. */
  @WorkflowStep(MECHANISM_STEP)
  private async planPage(
    records: SelectedEventReference[],
    subscriptions: EventSubscriptions[],
  ): Promise<PlannedDelivery[]> {
    return planDispatchPage(records, subscriptions);
  }

  /**
   * Enqueues every delivery with its deterministic ID; one ordering key sequentially in page
   * order, independent keys up to 16 at a time. Any failure fails the whole step, and the
   * repeat joins the deliveries already accepted instead of creating new ones.
   */
  @WorkflowStep({ ...MECHANISM_STEP, timeoutMs: 120_000 })
  private async enqueueDeliveries(
    scope: EventScope,
    deliveries: PlannedDelivery[],
  ): Promise<number> {
    const byKey = new Map<string, PlannedDelivery[]>();
    for (const delivery of deliveries) {
      byKey.set(delivery.orderingKey, [...(byKey.get(delivery.orderingKey) ?? []), delivery]);
    }
    const keys = [...byKey.values()];
    const pageId = DBOS.workflowID!;
    let next = 0;
    const worker = async () => {
      while (next < keys.length) {
        const sequence = keys[next++]!;
        for (const { workflowId, ...delivery } of sequence) {
          await this.broker.startWorkflow<EventDeliveryInput>(
            "events.deliver",
            delivery,
            {
              source: "workflow",
              workflowId: pageId,
              stepId: "deliver",
              callId: workflowId,
              organizationId: scope.scopeType === "organization" ? scope.scopeId : undefined,
            },
            { workflowId, workflowContext: eventWorkflowContext(scope) },
          );
        }
      }
    };
    const results = await Promise.allSettled(
      Array.from({ length: Math.min(DELIVERY_START_CONCURRENCY, keys.length) }, worker),
    );
    const failure = results.find((result) => result.status === "rejected");
    if (failure) {
      throw failure.reason;
    }
    return deliveries.length;
  }

  @TransactionalStep()
  private markDispatching(input: {
    scope: EventScope;
    pageId: string;
    delivered: string[];
    unsubscribed: string[];
  }): Promise<void> {
    return this.transactionKernel.executeScript(MarkPageDispatchingScript, input);
  }

  private handlers(services: string[], eventType: string, suffix: string): HandlerInfo[] {
    const handlers: HandlerInfo[] = [];
    for (const serviceName of services) {
      const action = `${serviceName}.${eventType}${suffix}`;
      if (!this.broker.hasAction(action)) {
        continue;
      }
      const retryPolicy = this.broker.getActionMetadata(action)?.retryPolicy ?? {
        maxAttempts: 3,
        intervalSeconds: 1,
        backoffRate: 2,
      };
      handlers.push({ serviceName, action, retryPolicy });
    }
    return handlers;
  }
}

/**
 * Upper bound of event snapshots in one batch request. The broker rejects bodies over 1 MiB as a
 * terminal protocol error; half of it leaves room for delivery metadata and JSON escaping. An event
 * larger than the bound is still delivered, alone in its batch.
 */
export const MAX_BATCH_SNAPSHOT_BYTES = 512 * 1024;

/**
 * Groups a page into deliveries in page order. A service with a batch handler for a type gets
 * only batches of consecutive same-source events for that action; otherwise each single handler
 * gets one event. Returning to a source starts a new batch instead of overtaking another source,
 * and so does an event that would take the batch over `MAX_BATCH_SNAPSHOT_BYTES`.
 */
export function planDispatchPage(
  records: readonly SelectedEventReference[],
  subscriptions: readonly EventSubscriptions[],
): PlannedDelivery[] {
  if (
    records.some(
      (r) =>
        r.context.instanceId !== records[0]?.context.instanceId ||
        r.context.organizationId !== records[0]?.context.organizationId,
    )
  ) {
    throw new Error("Mixed scope page");
  }
  const byType = new Map(
    subscriptions.map((subscription) => [subscription.eventType, subscription]),
  );
  const plans: EventDeliveryPlan[] = [];
  const lastBatchByAction = new Map<
    string,
    { source: string; eventRefs: SelectedEventReference[]; bytes: number }
  >();
  for (const record of records) {
    const subscription = byType.get(record.eventType);
    if (!subscription) {
      throw new Error(`Missing subscription snapshot for ${record.eventType}`);
    }
    const batchServices = new Set(subscription.batches.map((handler) => handler.serviceName));
    for (const handler of subscription.batches) {
      const batch = lastBatchByAction.get(handler.action);
      if (
        batch?.source === record.source &&
        batch.bytes + record.snapshotBytes <= MAX_BATCH_SNAPSHOT_BYTES
      ) {
        batch.eventRefs.push(record);
        batch.bytes += record.snapshotBytes;
        continue;
      }
      const created = {
        source: record.source,
        eventRefs: [record],
        bytes: record.snapshotBytes,
      };
      lastBatchByAction.set(handler.action, created);
      plans.push({ kind: "batch", handler, eventRefs: created.eventRefs });
    }
    for (const handler of subscription.singles) {
      if (batchServices.has(handler.serviceName)) {
        continue;
      }
      plans.push({ kind: "single", handler, eventRefs: [record] });
    }
  }
  return plans.map((plan) => ({
    ...plan,
    orderingKey: eventDeliveryOrderingKey(plan),
    workflowId: deliveryWorkflowId(plan),
  }));
}
