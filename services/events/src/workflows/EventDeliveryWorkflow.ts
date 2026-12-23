import { AUDIT_FACT } from "@zaytra/event-contracts/platform";
import { eventScope, type EventScope } from "@zaytra/event-contracts";
import { createHash } from "node:crypto";
import { Injectable, type Logger } from "@nestjs/common";
import {
  BrokerWorkflows,
  DBOS,
  InjectBroker,
  ServiceBroker,
  Workflow,
  toOperationError,
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import type {
  EventBatchHandlerResponse,
  EventHandlerDelivery,
  EventHandlerResponse,
  HandlerInfo,
} from "@zaytra/event-contracts";
import { Kernel } from "../kernel/Kernel.js";
import { ReadDeliverySnapshotsScript } from "../scripts/ReadDeliverySnapshotsScript.js";
import { RecordDeliveryOutcomeScript } from "../scripts/DispatchScripts.js";
import { TransactionalStep } from "./EventsTransactionalStep.js";
import { retryMechanismStep } from "./EventMechanismRetry.js";
import type { EventReference } from "./EventSnapshot.js";
import { toDeliveryOutcome, type EventDeliveryAttemptResult } from "./EventDeliveryOutcome.js";

export interface EventDeliveryPlan {
  readonly callerService?: string;
  readonly eventRefs: readonly EventReference[];
  readonly handler: HandlerInfo;
  readonly kind: "single" | "batch";
}
export interface EventDeliveryInput extends EventDeliveryPlan {
  readonly orderingKey: string;
}
export interface EventDeliveryResult {
  readonly failures?: readonly (import("@zaytra/event-contracts").EventFailure & {
    attempts: number;
  })[];
  readonly succeededEventIds: readonly string[];
  readonly failedEventIds: readonly string[];
  readonly attempts: number;
  readonly error?: {
    readonly message: string;
    readonly code?: string;
    readonly retryable: boolean;
  };
}

interface EventDeliveryAttemptInput extends EventDeliveryInput {
  readonly attempt: number;
}

export function deliveryIdentity(eventId: string, handlerAction: string): string {
  return createHash("sha256").update(`${eventId}\0${handlerAction}`).digest("hex");
}
export function deliveryWorkflowId(input: EventDeliveryPlan): string {
  const identities = input.eventRefs
    .map((event) => {
      const key = deliveryIdentity(
        event.eventId,
        JSON.stringify([eventScope(event.context), input.handler.action]),
      );
      return event.redelivery ? key + ":redelivery:" + event.redelivery : key;
    })
    .sort();
  return `events:delivery:${createHash("sha256").update(JSON.stringify(identities)).digest("hex")}`;
}

/**
 * Deliveries of one key start strictly in page order. A batch action already names its event
 * type, so all batches of one handler within a scope share a key regardless of source.
 */
export function eventDeliveryOrderingKey(input: EventDeliveryPlan): string {
  const first = input.eventRefs[0];
  if (!first) {
    throw new Error("Event delivery ordering requires at least one event");
  }
  if (input.kind === "batch") {
    return JSON.stringify([eventScope(first.context), "batch", input.handler.action]);
  }
  return JSON.stringify([
    eventScope(first.context),
    "subject",
    first.eventType,
    input.handler.action,
    first.subject.type,
    first.subject.id,
  ]);
}

/**
 * A retry of a delivery: attempt 2 and later. The first attempt is a step of `deliver`, so a
 * delivery that succeeds at once starts no child workflow.
 */
@Injectable()
export class EventDeliveryAttemptWorkflow extends BrokerWorkflows<
  EventDeliveryAttemptInput,
  EventDeliveryAttemptResult
> {
  constructor(@InjectBroker("events") broker: ServiceBroker) {
    super(broker);
  }

  @Workflow("deliverAttempt")
  async run(input: EventDeliveryAttemptInput): Promise<EventDeliveryAttemptResult> {
    if (input.callerService !== "events") {
      throw new Error("Only Events may invoke event delivery attempts");
    }
    const first = input.eventRefs[0];
    if (!first || (input.kind === "single" && input.eventRefs.length !== 1)) {
      throw new Error("Invalid event delivery attempt group");
    }
    if (input.orderingKey !== eventDeliveryOrderingKey(input)) {
      throw new Error("Invalid event delivery attempt ordering key");
    }
    assertCompatibleReferences(input.eventRefs);
    return callEventHandler(this.broker, this.logger, input);
  }
}

/**
 * One handler call. Immutable reads may be repeated on recovery; only the compact attempt result
 * is durable. A recovery that re-runs the call passes the same `attempt` and `idempotencyKey`.
 */
async function callEventHandler(
  broker: ServiceBroker,
  logger: Pick<Logger, "warn">,
  input: EventDeliveryAttemptInput,
): Promise<EventDeliveryAttemptResult> {
  const first = input.eventRefs[0]!;
  // Keep failures outside the handler catch: an unavailable/corrupt snapshot requires recovery,
  // not terminal delivery or retention cleanup of the original event.
  const events = await Kernel.getInstance().executeScriptReadOnly(
    ReadDeliverySnapshotsScript,
    input.eventRefs,
    {
      requestId: first.context.correlationId,
    },
  );
  const deliveries: EventHandlerDelivery[] = input.eventRefs.map((event) => ({
    jobId: deliveryIdentity(
      event.eventId,
      JSON.stringify([eventScope(event.context), input.handler.action]),
    ),
    idempotencyKey: `${event.eventId}:${input.handler.action}`,
    attempt: input.attempt,
    maxAttempts: input.handler.retryPolicy.maxAttempts,
  }));
  try {
    const response: EventBatchHandlerResponse<unknown> =
      input.kind === "single"
        ? await broker.callEvent<EventHandlerResponse<unknown>>(
            input.handler.action,
            { event: events[0]!, delivery: deliveries[0] },
            first.source,
          )
        : await broker.callEvent<EventBatchHandlerResponse<unknown>>(
            input.handler.action,
            // Payloads travel once, inside the events: a second copy doubled the request size.
            { events, deliveries },
            first.source,
          );
    const outcome = toDeliveryOutcome(response, input.eventRefs);
    if (!outcome.success) {
      logger.warn(
        {
          handler: input.handler.action,
          kind: input.kind,
          attempt: input.attempt,
          eventIds: input.eventRefs.map((event) => event.eventId),
          eventType: first.eventType,
          failedEventIds: outcome.failedEventIds,
          handlerError: outcome.error,
        },
        "Event handler reported delivery failure",
      );
    }
    return outcome;
  } catch (error) {
    const failure = toOperationError(error);
    logger.warn(
      {
        error: first.eventType === AUDIT_FACT ? { code: failure.code } : error,
        handler: input.handler.action,
        kind: input.kind,
        attempt: input.attempt,
        eventIds: input.eventRefs.map((event) => event.eventId),
        eventType: first.eventType,
      },
      "Event handler delivery attempt failed",
    );
    return {
      success: false,
      error: {
        message: first.eventType === AUDIT_FACT ? "Audit handler unavailable" : failure.message,
        code: failure.code,
        retryable: isRetryableHandlerException(error, failure.code),
      },
    };
  }
}

/** Errors whose verdict does not depend on the attempt: retrying cannot change the outcome. */
const NON_RETRYABLE_EXCEPTION_NAMES = new Set(["ValidationError", "AuthorizationError"]);

/**
 * An unexpected handler exception is retried within the handler's `maxAttempts`: handlers are
 * idempotent per delivery, and a broker serializes any unknown exception as non-retryable
 * `BROKER_INTERNAL_ERROR`, which used to send the event to the DLQ after one attempt. An error that
 * states its own verdict (domain, validation, authorization, protocol) keeps it.
 */
export function isRetryableHandlerException(error: unknown, code: string | undefined): boolean {
  if (code === "BROKER_INTERNAL_ERROR") {
    return true;
  }
  if (!error || typeof error !== "object") {
    return true;
  }
  const record = error as { name?: unknown; retryable?: unknown };
  if (typeof record.name === "string" && NON_RETRYABLE_EXCEPTION_NAMES.has(record.name)) {
    return false;
  }
  return typeof record.retryable === "boolean" ? record.retryable : true;
}

/**
 * DBOS checkpoints every settled attempt: the first as a step of this workflow, a retry as the
 * result of its child workflow. No leases or service-owned retry queue. The outcome is
 * written to `event_delivery_outcomes` by the last step: `settlePage` reads it there, because the
 * DBOS history of a finished delivery may already be gone.
 */
@Injectable()
export class EventDeliveryWorkflow extends BrokerWorkflows<
  EventDeliveryInput,
  EventDeliveryResult
> {
  constructor(@InjectBroker("events") broker: ServiceBroker) {
    super(broker);
  }

  get transactionKernel(): Kernel {
    return Kernel.getInstance();
  }

  @Workflow("deliver")
  async run(
    input: EventDeliveryInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<EventDeliveryResult> {
    if (input.callerService !== "events") {
      throw new Error("Only Events may invoke event deliveries");
    }
    const first = input.eventRefs[0];
    if (!first || (input.kind === "single" && input.eventRefs.length !== 1)) {
      throw new Error("Invalid event delivery group");
    }
    if (input.orderingKey !== eventDeliveryOrderingKey(input)) {
      throw new Error("Invalid event delivery ordering key");
    }
    assertCompatibleReferences(input.eventRefs);
    const { maxAttempts, intervalSeconds, backoffRate } = input.handler.retryPolicy;
    if (
      !Number.isSafeInteger(maxAttempts) ||
      maxAttempts < 1 ||
      !Number.isFinite(intervalSeconds) ||
      intervalSeconds < 0 ||
      !Number.isFinite(backoffRate) ||
      backoffRate < 1
    ) {
      throw new Error("Invalid event handler retry policy");
    }
    const result = await runDeliveryAttempts(input, {
      // A step, not a child workflow: a delivery that succeeds at once costs one workflow, and the
      // checkpoint lives in this workflow's own history, which retention keeps while it runs. The
      // `event_delivery` slot held by this workflow bounds the call as the attempt queue did. A
      // handler of this runtime runs inside the step; the registry enqueues workflows it starts.
      first: (eventRefs) =>
        DBOS.runStep(
          () => callEventHandler(this.broker, this.logger, { ...input, eventRefs, attempt: 1 }),
          { name: "events.deliver.firstAttempt" },
        ),
      retry: (eventRefs, attempt) =>
        this.broker.runWorkflow<EventDeliveryAttemptResult, EventDeliveryAttemptInput>(
          "events.deliverAttempt",
          { ...input, eventRefs, attempt },
          {
            source: "workflow",
            workflowId: DBOS.workflowID!,
            stepId: "handlerAttempt",
            callId: String(attempt),
            organizationId: first.context.organizationId,
          },
          { workflowId: `${DBOS.workflowID}:attempt:${attempt}`, workflowContext },
        ),
      sleep: (ms) => DBOS.sleep(ms),
    });
    return this.finish(eventScope(first.context), result);
  }

  private async finish(
    scope: EventScope,
    result: EventDeliveryResult,
  ): Promise<EventDeliveryResult> {
    const workflowId = DBOS.workflowID!;
    // A failed write is an infrastructure fault: an ERROR here would turn a known handler result
    // into EVENT_DELIVERY_OUTCOME_UNKNOWN.
    await retryMechanismStep("events.deliver", "recordOutcome", () =>
      this.recordOutcome({ workflowId, scope, result }),
    );
    return result;
  }

  @TransactionalStep()
  private recordOutcome(input: {
    workflowId: string;
    scope: EventScope;
    result: EventDeliveryResult;
  }): Promise<void> {
    return this.transactionKernel.executeScript(RecordDeliveryOutcomeScript, input);
  }
}

export interface DeliveryAttemptRunner {
  /** Attempt 1, run as a step of `deliver`. */
  first(eventRefs: readonly EventReference[]): Promise<EventDeliveryAttemptResult>;
  /** Attempt 2 and later, each a child `deliverAttempt` workflow. */
  retry(eventRefs: readonly EventReference[], attempt: number): Promise<EventDeliveryAttemptResult>;
  /** Durable pause between attempts. */
  sleep(ms: number): Promise<void>;
}

/**
 * Applies the handler retry policy: a retryable failure is retried after
 * intervalSeconds × backoffRate^(attempt - 1), capped at one day, with only the events that
 * failed; a non-retryable failure or the last attempt ends the delivery.
 */
export async function runDeliveryAttempts(
  input: EventDeliveryPlan,
  runner: DeliveryAttemptRunner,
): Promise<EventDeliveryResult> {
  const { maxAttempts, intervalSeconds, backoffRate } = input.handler.retryPolicy;
  let pending = [...input.eventRefs];
  const succeededEventIds: string[] = [];
  const terminal: NonNullable<EventDeliveryResult["failures"]>[number][] = [];
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const response =
      attempt === 1 ? await runner.first(pending) : await runner.retry(pending, attempt);
    if (response.success) {
      succeededEventIds.push(...pending.map((e) => e.eventId));
      pending = [];
    } else {
      const byId = new Map(response.failures?.map((f) => [f.eventId, f] as const));
      const reported = new Set(
        response.failedEventIds?.filter((id) => pending.some((ref) => ref.eventId === id)),
      );
      pending = pending.filter(({ eventId }) => {
        if (reported.size && !reported.has(eventId)) {
          succeededEventIds.push(eventId);
          return false;
        }
        const failure = byId.get(eventId) ?? response.error;
        if (failure.retryable && attempt < maxAttempts) {
          return true;
        }
        terminal.push({
          eventId,
          attempts: attempt,
          code: failure.code ?? "DELIVERY_FAILED",
          message: failure.message,
          retryable: failure.retryable,
        });
        return false;
      });
    }
    if (!pending.length) {
      const first = terminal[0];
      if (!first) {
        return { succeededEventIds, failedEventIds: [], attempts: attempt };
      }
      return {
        succeededEventIds,
        failedEventIds: terminal.map((f) => f.eventId),
        attempts: attempt,
        failures: terminal,
        error: { code: first.code, message: first.message, retryable: first.retryable },
      };
    }
    await runner.sleep(Math.min(86_400_000, intervalSeconds * 1000 * backoffRate ** (attempt - 1)));
  }
  throw new Error("Event delivery exhausted without a result");
}

function assertCompatibleReferences(refs: readonly EventReference[]): void {
  const first = refs[0]!;
  if (
    refs.some(
      (ref) =>
        ref.source !== first.source ||
        ref.context.instanceId !== first.context.instanceId ||
        ref.context.organizationId !== first.context.organizationId ||
        ref.eventType !== first.eventType,
    )
  ) {
    throw new Error("Event delivery group must have one scope, producer, and event type");
  }
  if (new Set(refs.map((ref) => ref.eventId)).size !== refs.length) {
    throw new Error("Event delivery group contains duplicate events");
  }
}
