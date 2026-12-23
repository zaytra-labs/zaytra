import { createHmac, timingSafeEqual } from "node:crypto";
import {
  normalizeWorkflowExecutionContext,
  workflowAccessAllowed,
  assertWorkflowInputScope,
} from "../core/executionContext.js";
import type { WorkflowExecutionContext, WorkflowModuleConfig } from "../core/types.js";

let execution: WorkflowModuleConfig | undefined;
export function configureWorkflowExecution(config: WorkflowModuleConfig): void {
  execution = config;
}
export interface WorkflowAdmissionRoute {
  applicationName: string;
  queueName?: string;
}
export function signWorkflowAdmission(
  secret: string,
  workflowId: string,
  operation: string,
  version: string,
  args: unknown[],
  route: WorkflowAdmissionRoute,
): string {
  const signature = createHmac("sha256", secret)
    .update(JSON.stringify([workflowId, operation, version, args, route]))
    .digest("hex");
  return JSON.stringify({ route, signature });
}
export function assertWorkflowAdmission(
  workflowId: string,
  className: string,
  configName: string,
  args: unknown[],
): WorkflowAdmissionRoute {
  if (!execution) {
    throw new Error("Workflow execution is not configured");
  }
  const owner = execution.declarations.find((service) =>
    service.workflows.some(
      (w) => w.className === className && (w.configName ?? w.className) === configName,
    ),
  );
  const declaration = owner?.workflows.find(
    (w) => w.className === className && (w.configName ?? w.className) === configName,
  );
  let admission: { route: WorkflowAdmissionRoute; signature: string };
  try {
    admission = JSON.parse(typeof args[2] === "string" ? args[2] : "");
    if (
      !admission?.route ||
      typeof admission.route.applicationName !== "string" ||
      typeof admission.signature !== "string" ||
      (admission.route.queueName !== undefined && typeof admission.route.queueName !== "string")
    ) {
      throw new Error();
    }
  } catch (error) {
    throw new Error("Workflow was not accepted by its API owner", { cause: error });
  }
  const { route } = admission;
  if (
    !owner ||
    !declaration ||
    route.applicationName !== execution.name ||
    !(route.queueName === undefined
      ? declaration.execution === "direct" &&
        execution.apiServices.includes(owner.service) &&
        execution.workflowApplications[declaration.name] === route.applicationName
      : execution.worker &&
        execution.listenQueues.includes(route.queueName) &&
        execution.workflowQueueApplications[declaration.name]?.[route.queueName] ===
          route.applicationName &&
        (declaration.execution === "direct" || declaration.queue === route.queueName))
  ) {
    throw new Error(`Workflow ${className}.${configName} is not assigned to this executor`);
  }
  const expected = JSON.parse(
    signWorkflowAdmission(
      execution.admissionSecret,
      workflowId,
      declaration.name,
      execution.executionVersion,
      args.slice(0, 2),
      route,
    ),
  ).signature as string;
  const actual = admission.signature;
  if (
    !/^[a-f0-9]{64}$/.test(actual) ||
    !timingSafeEqual(Buffer.from(actual, "hex"), Buffer.from(expected, "hex"))
  ) {
    throw new Error("Workflow was not accepted by its API owner");
  }
  const executionContext = normalizeWorkflowExecutionContext(
    args[1] as WorkflowExecutionContext,
    execution.instanceId,
  );
  if (!workflowAccessAllowed(declaration, executionContext, execution.declarations)) {
    throw new Error("Workflow caller is not allowed for this operation and scope");
  }
  assertWorkflowInputScope(args[0], executionContext, declaration);
  args[1] = executionContext;
  return route;
}
