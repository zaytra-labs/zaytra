import { aggregateMutationAudit } from "@zaytra/event-contracts";
import type { ServiceBroker } from "@zaytra/service-runtime";
import { emitIamEvent } from "../emitIamEvent.js";
import { publishOperatorFact } from "../OperatorFacts.js";
import type { Fact } from "./transitions.js";

export async function publishLifecycle(
  broker: ServiceBroker,
  instanceId: string,
  commandId: string,
  fact: Fact,
) {
  const { event, application, source, organizationId, role, epoch, actor, command } = fact;
  if (!event) {
    if (!fact.projectId) {
      throw Error("Missing lifecycle event");
    }
    return publishOperatorFact(
      {
        eventType: "projectLifecycleChanged",
        target: fact.projectId,
        application,
        command,
        projectId: fact.projectId,
        organizationId,
        source,
        actor,
        role: role ?? null,
        epoch: epoch ?? null,
      },
      broker,
      instanceId,
      commandId,
    );
  }
  const action = command === "purge" ? "DELETE" : "UPDATE";
  const audit = aggregateMutationAudit(event.eventType, {
    scope: "INSTANCE",
    projectId: null,
    aggregate: application.subject,
    action,
    command,
    platform: { source, organizationId, ...(role ? { role, roleEpoch: epoch! } : {}) },
    applications: [application],
    operations: [{ position: 0, type: command, action, changes: [] }],
  });
  await emitIamEvent(
    broker,
    {
      ...event,
      audit,
      context: { instanceId },
      subject: application.subject,
      emitKey: commandId,
      actor: { type: source === "SYSTEM" ? "system" : "user", id: actor },
    },
    { source: "workflow", workflowId: commandId, stepId: event.eventType },
    { workflowContext: { callerService: "iam", scope: { kind: "instance", instanceId } } },
  );
}
