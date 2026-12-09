import type { EventEmitInput, EventEmitResult, EventType } from "@zaytra/event-contracts";
import type { PlatformEventEmitInput } from "@zaytra/event-contracts/platform";
import type { IdempotencyContext } from "@zaytra/workflow-runtime";
import type { ServiceBroker } from "./ServiceBroker.js";
import type { BrokerWorkflowStartOptions } from "./WorkflowAuthorization.js";

const EMIT_WORKFLOW = "events.emit";

/** Structural broker type, so the separately bundled `platform` entry accepts the same broker. */
type EventPublisher = Pick<ServiceBroker, "runWorkflow">;

/**
 * Publishes a public event. The payload must match the contract of `eventType`; a type without
 * a contract does not compile. Services publish only through this function or
 * {@link emitPlatformEvent}, never through `runWorkflow("events.emit")`.
 */
export function emitEvent(
  broker: EventPublisher,
  event: EventEmitInput<EventType>,
  idempotency: IdempotencyContext,
  options?: BrokerWorkflowStartOptions,
): Promise<EventEmitResult> {
  return broker.runWorkflow<EventEmitResult>(EMIT_WORKFLOW, event, idempotency, options);
}

/** Publishes a public or internal platform event. Not part of the public framework API. */
export function emitPlatformEvent(
  broker: EventPublisher,
  event: PlatformEventEmitInput,
  idempotency: IdempotencyContext,
  options?: BrokerWorkflowStartOptions,
): Promise<EventEmitResult> {
  return broker.runWorkflow<EventEmitResult>(EMIT_WORKFLOW, event, idempotency, options);
}
