import { randomUUID } from "node:crypto";
import { BrokerTransportError, type ServiceBroker } from "@zaytra/service-runtime";
import type { OperatorContext } from "@zaytra/request-context";
import { disclosure, type InspectionRepository } from "../repositories/InspectionRepository.js";

export async function inspectPayload(
  broker: Pick<ServiceBroker, "call">,
  repository: Pick<InspectionRepository, "runs" | "redactedPayload">,
  operator: OperatorContext,
  args: unknown,
  authorize: () => Promise<void>,
) {
  await authorize();
  const { id, reason } = disclosure.parse(args);
  const run = (await repository.runs({ id, limit: 1 })).items[0];
  if (!run) {
    return null;
  }
  const action = {
    actionId: randomUUID(),
    actorId: operator.subject,
    role: operator.role,
    roleEpoch: operator.roleEpoch,
    action: "workflows.payload",
    target: "run:" + id,
    reason,
    result: "ALLOWED",
  };
  const record = () => broker.call<{ actionId: string }>("audit.recordPlatformAction", action);
  let receipt;
  try {
    receipt = await record();
  } catch (error) {
    if (!(error instanceof BrokerTransportError)) {
      throw error;
    }
    receipt = await record();
  }
  if (receipt?.actionId !== action.actionId) {
    throw Error("AUDIT_UNAVAILABLE");
  }
  // A role can be revoked while Audit is committing the disclosure.
  await authorize();
  const payload = await repository.redactedPayload(id);
  return payload ? { id, ...payload } : null;
}
