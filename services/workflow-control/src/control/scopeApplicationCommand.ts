import type { ConductorCommandInput } from "../api/websocket/conductorWebSocketGateway.js";
import type { ConductorMessageType } from "../api/websocket/conductorWebSocketProtocol.js";

export const applicationScopedReads = new Set<ConductorMessageType>([
  "list_workflows",
  "list_queued_workflows",
  "list_schedules",
  "get_workflow_aggregates",
  "get_step_aggregates",
]);

/** SDK reads otherwise span all applications sharing the system database. */
export function scopeApplicationCommand<T extends ConductorCommandInput<ConductorMessageType>>(
  command: T,
  applicationName: string,
): T {
  if (!applicationScopedReads.has(command.type)) return command;
  const body =
    "body" in command && typeof command.body === "object" && command.body !== null
      ? command.body
      : {};
  return { ...command, body: { ...body, application_name: applicationName } };
}
