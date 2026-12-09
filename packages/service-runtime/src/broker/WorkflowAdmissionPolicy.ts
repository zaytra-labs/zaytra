import type { WorkflowPolicyDeclaration } from "@zaytra/service-config";
import { Policy } from "../decorators/Authorize.js";

/** A policy metadata target with no executable workflow or domain dependencies. */
export function createWorkflowAdmissionTarget(
  policies: readonly WorkflowPolicyDeclaration[],
): object {
  const target = { run: async (_input: unknown) => undefined };
  for (const policy of policies) {
    Policy(policy)(target, "run", Object.getOwnPropertyDescriptor(target, "run")!);
  }
  return target;
}
