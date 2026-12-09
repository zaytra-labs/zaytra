import {
  eventWorkflowContext,
  type IdempotencyContext,
  type ServiceBroker,
} from "@zaytra/service-runtime";
import type { EventDispatchInput } from "@zaytra/event-contracts";
import { dispatchCoordinatorDeduplicationId } from "./EventDispatchPolicy.js";

/**
 * Enqueues the coordinator of an organization or returns the one already enqueued or running.
 * Every caller passes the same input and background organization scope, so a deduplicated start
 * attaches to the existing coordinator instead of failing its request-hash check.
 */
export function startDispatchCoordinator(
  broker: ServiceBroker,
  params: {
    organizationId: string;
    workflowId: string;
    idempotency: IdempotencyContext;
    delaySeconds?: number;
  },
): Promise<{ workflowId: string; status: "started" }> {
  return broker.startWorkflow<EventDispatchInput>(
    "events.dispatch",
    { organizationId: params.organizationId },
    params.idempotency,
    {
      workflowId: params.workflowId,
      workflowContext: eventWorkflowContext(params.organizationId),
      duplicationPolicy: "return-existing",
      enqueueOptions: {
        deduplicationID: dispatchCoordinatorDeduplicationId(params.organizationId),
        ...(params.delaySeconds === undefined ? {} : { delaySeconds: params.delaySeconds }),
      },
    },
  );
}
