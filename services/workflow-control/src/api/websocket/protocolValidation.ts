import { isConductorMessageType, type ExecutorResponse } from "./conductorWebSocketProtocol.js";
import type { ConductorCommandInput } from "./conductorWebSocketGateway.js";

type Rule = (value: unknown) => boolean;
const text: Rule = (v) => typeof v === "string";
const bool: Rule = (v) => typeof v === "boolean";
const object: Rule = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const optional =
  (rule: Rule): Rule =>
  (v) =>
    v === undefined || rule(v);
const shape =
  (fields: Record<string, Rule>): Rule =>
  (v) =>
    object(v) && Object.entries(fields).every(([k, r]) => r((v as Record<string, unknown>)[k]));
const fields = (names: string, rule: Rule) =>
  Object.fromEntries(names.split(" ").map((name) => [name, rule]));
const responses: Record<string, Rule> = {
  executor_info: shape({
    ...fields("executor_id application_version hostname language dbos_version", text),
    executor_metadata: optional(object),
  }),
  recovery: shape({ success: bool }),
  exist_pending_workflows: shape({ exist: bool }),
};

export function validateResponse(value: unknown): asserts value is ExecutorResponse {
  if (!object(value)) {
    throw new Error("PROTOCOL_ERROR: expected response object");
  }
  const v = value as Record<string, unknown>;
  if (
    !isConductorMessageType(v.type) ||
    !text(v.request_id) ||
    !optional(text)(v.error_message) ||
    (!v.error_message && !responses[v.type](v))
  ) {
    throw new Error("PROTOCOL_ERROR: invalid executor payload");
  }
}

export function validateRecoveryCommand(
  command: unknown,
): asserts command is ConductorCommandInput<"exist_pending_workflows" | "recovery"> {
  if (object(command)) {
    const value = command as Record<string, unknown>;
    if (
      value.type === "exist_pending_workflows" &&
      text(value.executor_id) &&
      text(value.application_version)
    ) {
      return;
    }
    if (
      value.type === "recovery" &&
      Array.isArray(value.executor_ids) &&
      value.executor_ids.length === 1 &&
      text(value.executor_ids[0])
    ) {
      return;
    }
  }
  throw new Error("Invalid recovery command");
}
