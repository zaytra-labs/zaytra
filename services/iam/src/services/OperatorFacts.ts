import {
  aggregateMutationAudit,
  makeEventId,
  type CommandApplicationFact,
} from "@zaytra/event-contracts";
import { emitPlatformEvent } from "@zaytra/service-runtime/platform";
import type {
  ServiceBroker,
  CommandResults,
  WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import type { OperatorFact } from "../repositories/user/operatorAccess.js";

export type Applied = OperatorFact & {
  application: CommandApplicationFact;
  organizationId?: string;
  projectId?: string;
  eventType?: "ownershipRequested" | "projectLifecycleChanged";
};
export type Result = { changed: boolean; fact?: Applied };

export function checkpointOperatorCommand(
  receipts: CommandResults,
  execution: Pick<WorkflowExecutionContext, "commandId" | "requestHash">,
  write: (capture: (row: OperatorFact) => void) => Promise<boolean>,
) {
  return receipts.once<Result>(execution, "operatorAccess", async () => {
    let row: OperatorFact | undefined;
    const changed = await write((fact) => {
      row = fact;
    });
    if (!row) {
      if (changed) {
        throw new Error("Missing transactional operator evidence");
      }
      return { changed };
    }
    const application = await receipts.application({ type: "User", id: row.target }, [0], "access");
    return { changed, fact: { ...row, application } };
  });
}

export async function publishOperatorFact(
  row: Applied,
  broker: ServiceBroker,
  instanceId: string,
  commandId: string,
) {
  const subject = row.application.subject;
  const eventType = row.eventType ?? "operatorAccessChanged";
  const action = row.eventType === "ownershipRequested" ? "CREATE" : "UPDATE";
  const audit = aggregateMutationAudit(eventType, {
    scope: "INSTANCE",
    projectId: null,
    platform: {
      source: row.source,
      ...(row.projectId ? { projectId: row.projectId } : {}),
      ...(row.organizationId ? { organizationId: row.organizationId } : {}),
      ...(row.role ? { role: row.role, roleEpoch: row.epoch! } : {}),
    },
    action,
    command: row.command,
    aggregate: subject,
    operations: [{ position: 0, type: row.command, action, changes: [] }],
    applications: [row.application],
  });
  const receipt = await emitPlatformEvent(
    broker,
    {
      eventType,
      emitKey: commandId,
      context: { instanceId, correlationId: commandId },
      subject,
      payload: {},
      actor: { type: row.source === "SYSTEM" ? "system" : "user", id: row.actor },
      audit,
    },
    { source: "workflow", workflowId: commandId, stepId: "publish" },
    { workflowContext: { callerService: "iam", scope: { kind: "instance", instanceId } } },
  );
  const emitIdentity =
    "audit:v1:" + JSON.stringify(["iam", commandId, row.command, row.application.groupId]);
  if (
    receipt.eventType !== "auditFactRecorded" ||
    receipt.eventId !== makeEventId({ instanceId, emitIdentity })
  ) {
    throw new Error("Unconfirmed operator fact");
  }
}
