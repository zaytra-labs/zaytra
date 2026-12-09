import type { ServiceContext } from "../context/types.js";
import type { SessionRevokeInput } from "./CacheMutationWorkflows.js";
export function revokePlatformSessions(
  context: ServiceContext,
  input: SessionRevokeInput,
): Promise<number> {
  const key =
    input.operation === "self" || input.operation === "one"
      ? `sessionRevoke:${input.operation}:${input.userId}:${input.sessionId}`
      : `sessionRevoke:${input.operation}:${input.userId}:${context.requestId}`;
  return context.kernel
    .getServices()
    .broker.runWorkflow<number, SessionRevokeInput>("iam.sessionRevoke", input, {
      source: "workflow",
      workflowId: key,
      stepId: "revoke",
    });
}
