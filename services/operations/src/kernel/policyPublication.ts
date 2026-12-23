import { aggregateMutationAudit, makeEventId } from "@zaytra/event-contracts";
import { emitPlatformEvent } from "@zaytra/service-runtime/platform";
import type { ServiceBroker } from "@zaytra/service-runtime";
import type { PolicyFact } from "./Kernel.js";

export async function publishPolicy(
  broker: ServiceBroker,
  instanceId: string,
  fact: PolicyFact,
  commandId: string,
) {
  const { application, command, role, roleEpoch, actor } = fact;
  const eventType = "operations.policyChanged";
  const audit = aggregateMutationAudit(eventType, {
    scope: "INSTANCE",
    platform: { source: "OPERATOR", role, roleEpoch },
    projectId: null,
    action: "UPDATE",
    command,
    aggregate: application.subject,
    operations: [
      {
        position: 0,
        type: command,
        action: "UPDATE",
        changes:
          fact.requireMfa && command === "updateInstanceSettings"
            ? [
                {
                  path: "requireMfa",
                  kind: "SET",
                  before: { state: "VISIBLE", value: fact.requireMfa.before },
                  after: { state: "VISIBLE", value: fact.requireMfa.after },
                },
              ]
            : [],
      },
    ],
    applications: [application],
  });
  const receipt = await emitPlatformEvent(
    broker,
    {
      eventType,
      emitKey: commandId,
      context: { instanceId },
      subject: application.subject,
      payload: {},
      actor: { type: "user", id: actor },
      audit,
    },
    { source: "workflow", workflowId: commandId, stepId: "policyAudit" },
    { workflowContext: { callerService: "operations", scope: { kind: "instance", instanceId } } },
  );
  const emitIdentity =
    "audit:v1:" + JSON.stringify(["operations", commandId, command, application.groupId]);
  if (
    receipt.eventType !== "auditFactRecorded" ||
    receipt.eventId !== makeEventId({ instanceId, emitIdentity })
  ) {
    throw Error("Unconfirmed policy audit");
  }
}
