import { publicationIdentity } from "@zaytra/event-contracts";
import { buildIdempotencyKey } from "@zaytra/service-runtime";
import { emitPlatformEvent } from "@zaytra/service-runtime/platform";

export async function emitIamEvent(...args: Parameters<typeof emitPlatformEvent>) {
  const [, event, request] = args;
  if (request.source !== "workflow" || !request.workflowId) {
    throw new Error("Missing IAM publication identity");
  }
  const expected = publicationIdentity({
    parentWorkflowId: buildIdempotencyKey("events.emit", request),
    organizationId: event.context.organizationId,
    instanceId: event.context.instanceId,
    eventType: event.eventType,
    emitKey: event.emitKey,
  });
  const reply = await emitPlatformEvent(...args);
  if (reply.eventId !== expected.eventId || reply.eventType !== event.eventType) {
    throw new Error("Unexpected IAM event acknowledgement");
  }
}
