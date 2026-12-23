import { publicationIdentity } from "@zaytra/event-contracts";
import { buildIdempotencyKey, type IdempotencyContext } from "@zaytra/service-runtime";

export async function eventReply(...args: unknown[]) {
  const event = args[1] as {
    eventType: string;
    emitKey: string;
    context: { organizationId?: string; instanceId?: string };
  };
  const { eventId } = publicationIdentity({
    eventType: event.eventType,
    emitKey: event.emitKey,
    organizationId: event.context.organizationId,
    instanceId: event.context.instanceId,
    // A restartable publication passes the derived identity itself.
    parentWorkflowId:
      (args[3] as { workflowId?: string } | undefined)?.workflowId ??
      buildIdempotencyKey("events.emit", args[2] as IdempotencyContext),
  });
  return { eventId, eventType: event.eventType };
}
