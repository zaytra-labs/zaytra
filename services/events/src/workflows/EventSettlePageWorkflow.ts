import { type EventScope } from "@zaytra/event-contracts";
import { Injectable } from "@nestjs/common";
import {
  BrokerWorkflows,
  DBOS,
  InjectBroker,
  ServiceBroker,
  Workflow,
  WorkflowStep,
} from "@zaytra/service-runtime";
import { Kernel } from "../kernel/Kernel.js";
import type { AddToDLQParams } from "../repositories/Repository.js";
import { ReadDeliveryOutcomesScript, SettlePageScript } from "../scripts/DispatchScripts.js";
import { TransactionalStep } from "./EventsTransactionalStep.js";
import type { EventDeliveryResult } from "./EventDeliveryWorkflow.js";
import { retryMechanismStep } from "./EventMechanismRetry.js";
import { startDispatchCoordinator } from "./EventDispatchCoordinator.js";
import {
  DELIVERY_OUTCOME_WAIT_MAX_SECONDS,
  DELIVERY_OUTCOME_WAIT_MIN_SECONDS,
  RUNNING_WORKFLOW_STATUSES,
} from "./EventDispatchPolicy.js";

export interface SettlePageInput {
  readonly scope: EventScope;
  readonly pageId: string;
  /** Only events with at least one delivery; the page itself finalizes the rest. */
  readonly deliveries: ReadonlyArray<{
    readonly workflowId: string;
    readonly service: string;
    readonly action: string;
    readonly events: ReadonlyArray<{
      readonly eventId: string;
      readonly eventType: string;
      readonly correlationId: string;
    }>;
  }>;
  /** Injected by the broker; only Events may settle a page. */
  readonly callerService?: string;
}

type DeliveryOutcome =
  { kind: "result"; result: EventDeliveryResult } | { kind: "unknown"; status: string };

/**
 * Waits for every delivery of one page and writes the outcome of exactly those events. Outcomes
 * come from `event_delivery_outcomes`, never from the DBOS history. A handler rejection ends in
 * `failed` + DLQ; a delivery that stopped running without recording an outcome has an unknown
 * outcome and is recorded the same way, without Events repeating the effect.
 */
@Injectable()
export class EventSettlePageWorkflow extends BrokerWorkflows<SettlePageInput, void> {
  constructor(@InjectBroker("events") broker: ServiceBroker) {
    super(broker);
  }

  get transactionKernel(): Kernel {
    return Kernel.getInstance();
  }

  @Workflow("settlePage")
  async run(input: SettlePageInput): Promise<void> {
    if (input.callerService !== "events") {
      throw new Error("Only Events may settle a dispatch page");
    }
    const deliveryWorkflowIds = input.deliveries.map((delivery) => delivery.workflowId);
    // One read for the deliveries that have already finished; only the rest are awaited.
    const recorded = await retryMechanismStep("events.settlePage", "readOutcomes", () =>
      this.readOutcomes(input.scope, deliveryWorkflowIds),
    );
    const readRecorded = async (workflowId: string) =>
      (await this.readOutcomes(input.scope, [workflowId]))[workflowId] ?? null;
    const outcomes: DeliveryOutcome[] = [];
    for (const delivery of input.deliveries) {
      const result = recorded[delivery.workflowId];
      outcomes.push(
        result
          ? { kind: "result", result }
          : await retryMechanismStep("events.settlePage", "awaitDelivery", () =>
              awaitDeliveryOutcome(delivery.workflowId, readRecorded),
            ),
      );
    }

    const failed = new Set<string>();
    const failures: AddToDLQParams[] = [];
    input.deliveries.forEach((delivery, index) => {
      const outcome = outcomes[index]!;
      const rejected =
        outcome.kind === "unknown"
          ? new Set(delivery.events.map((event) => event.eventId))
          : new Set(outcome.result.failedEventIds);
      for (const event of delivery.events) {
        if (!rejected.has(event.eventId)) {
          continue;
        }
        failed.add(event.eventId);
        const failure =
          outcome.kind === "unknown"
            ? undefined
            : outcome.result.failures?.find((item) => item.eventId === event.eventId);
        failures.push({
          eventId: event.eventId,
          eventType: event.eventType,
          scope: input.scope,
          correlationId: event.correlationId,
          handler: { service: delivery.service, action: delivery.action },
          dbosWorkflowId: delivery.workflowId,
          ...(outcome.kind === "unknown"
            ? {
                attempts: 0,
                error:
                  outcome.status === "MISSING"
                    ? "Event delivery workflow is gone without a recorded outcome"
                    : `Event delivery workflow ended as ${outcome.status} without a recorded outcome`,
                errorCode: "EVENT_DELIVERY_OUTCOME_UNKNOWN",
              }
            : {
                attempts: failure?.attempts ?? outcome.result.attempts,
                error: failure?.message ?? outcome.result.error?.message ?? "Event delivery failed",
                errorCode: failure?.code ?? outcome.result.error?.code,
              }),
        });
      }
    });
    const eventIds = [
      ...new Set(input.deliveries.flatMap((delivery) => delivery.events.map((e) => e.eventId))),
    ];
    await retryMechanismStep("events.settlePage", "record", () =>
      this.record({
        scope: input.scope,
        pageId: input.pageId,
        deliveryWorkflowIds,
        dispatched: eventIds.filter((eventId) => !failed.has(eventId)),
        failed: [...failed],
        failures,
      }),
    );

    // The freed window is picked up without waiting for the scheduler.
    await retryMechanismStep("events.settlePage", "enqueueCoordinator", () =>
      this.enqueueCoordinator(input.scope),
    );
  }

  @TransactionalStep()
  private readOutcomes(
    scope: EventScope,
    workflowIds: string[],
  ): Promise<Record<string, EventDeliveryResult>> {
    return this.transactionKernel.executeScript(ReadDeliveryOutcomesScript, { scope, workflowIds });
  }

  @TransactionalStep()
  private record(input: {
    scope: EventScope;
    pageId: string;
    deliveryWorkflowIds: string[];
    dispatched: string[];
    failed: string[];
    failures: AddToDLQParams[];
  }): Promise<void> {
    return this.transactionKernel.executeScript(SettlePageScript, input);
  }

  @WorkflowStep({ retry: { maxAttempts: 1, intervalSeconds: 0, backoffRate: 1 } })
  private async enqueueCoordinator(scope: EventScope): Promise<void> {
    await startDispatchCoordinator(this.broker, {
      scope,
      workflowId: `${DBOS.workflowID}:dispatch`,
      idempotency: {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "dispatch",
        organizationId: scope.scopeType === "organization" ? scope.scopeId : undefined,
      },
    });
  }
}

/**
 * The delivery records its outcome by its last step, before DBOS marks it finished. So once DBOS
 * no longer shows it running (a terminal status or no record at all), the recorded outcome is
 * final, and its absence means the outcome is unknown: ERROR, CANCELLED, exhausted recovery, or a
 * delivery whose history is already gone. While it runs, the wait is bounded and the outcome is
 * read again after each wait, so a record removed right after the delivery ends cannot hold the
 * settlement; the result of the wait itself is never the outcome. Transient failures of the reads
 * remain mechanism faults to retry.
 */
export async function awaitDeliveryOutcome(
  workflowId: string,
  readRecorded: (workflowId: string) => Promise<EventDeliveryResult | null>,
): Promise<DeliveryOutcome> {
  for (let wait = 0; ; wait++) {
    const status = (await DBOS.getWorkflowStatus(workflowId))?.status;
    if (status === undefined || !RUNNING_WORKFLOW_STATUSES.has(status)) {
      const result = await readRecorded(workflowId);
      return result ? { kind: "result", result } : { kind: "unknown", status: status ?? "MISSING" };
    }
    try {
      await DBOS.getResult<EventDeliveryResult>(
        workflowId,
        Math.min(
          DELIVERY_OUTCOME_WAIT_MAX_SECONDS,
          DELIVERY_OUTCOME_WAIT_MIN_SECONDS * 2 ** Math.min(wait, 16),
        ),
      );
    } catch {
      // A delivery that failed has no recorded outcome; the next status read settles it.
    }
    const result = await readRecorded(workflowId);
    if (result) {
      return { kind: "result", result };
    }
  }
}
