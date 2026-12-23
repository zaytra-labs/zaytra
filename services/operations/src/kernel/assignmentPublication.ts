import {
  eventWorkflowContext,
  buildIdempotencyKey,
  type ServiceBroker,
} from "@zaytra/service-runtime";
import { aggregateMutationAudit, publicationIdentity } from "@zaytra/event-contracts";
import { emitPlatformEvent } from "@zaytra/service-runtime/platform";
import type { AssignmentEvent } from "./Kernel.js";

export async function publishAssignment(
  broker: ServiceBroker,
  { id, application, payload, actor }: AssignmentEvent,
) {
  const eventType = "operations.entitlementsApplied";
  const target = payload.organizationId;
  const subject = application.subject;
  const audit = aggregateMutationAudit(eventType, {
    aggregate: subject,
    scope: "ORGANIZATION",
    projectId: null,
    action: "UPDATE",
    command: "applyEntitlements",
    applications: [application],
    operations: [{ position: 0, type: "applyEntitlements", action: "UPDATE", changes: [] }],
  });
  const request = {
    source: "workflow",
    workflowId: id,
    stepId: "publish",
    organizationId: target,
  } as const;
  const expected = publicationIdentity({
    parentWorkflowId: buildIdempotencyKey("events.emit", request),
    eventType,
    emitKey: id,
    organizationId: target,
  });
  const reply = await emitPlatformEvent(
    broker,
    {
      eventType,
      subject,
      audit,
      emitKey: id,
      context: { organizationId: target },
      payload,
      actor,
    },
    request,
    { workflowContext: eventWorkflowContext(target), restartOnFailure: true },
  );
  if (reply.eventType !== eventType || reply.eventId !== expected.eventId) {
    throw Error("Unconfirmed assignment");
  }
}
