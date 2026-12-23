import { type EventScope } from "@zaytra/event-contracts";
import {
  eventWorkflowContext,
  type IdempotencyContext,
  type ServiceBroker,
} from "@zaytra/service-runtime";
import type { EventDispatchInput } from "@zaytra/event-contracts";
import { dispatchCoordinatorDeduplicationId } from "./EventDispatchPolicy.js";

/**
 * Enqueues the coordinator of a scope or returns the one already enqueued or running.
 * Every caller passes the same input and background scope, so a deduplicated start
 * attaches to the existing coordinator instead of failing its request-hash check.
 */
export function startDispatchCoordinator(
  broker: ServiceBroker,
  params: {
    scope: EventScope;
    workflowId: string;
    idempotency: IdempotencyContext;
    delaySeconds?: number;
  },
): Promise<{ workflowId: string; status: "started" }> {
  return broker.startWorkflow<EventDispatchInput>(
    "events.dispatch",
    { scope: params.scope },
    params.idempotency,
    {
      workflowId: params.workflowId,
      workflowContext: eventWorkflowContext(params.scope),
      duplicationPolicy: "return-existing",
      enqueueOptions: {
        deduplicationID: dispatchCoordinatorDeduplicationId(params.scope),
        ...(params.delaySeconds === undefined ? {} : { delaySeconds: params.delaySeconds }),
      },
    },
  );
}
