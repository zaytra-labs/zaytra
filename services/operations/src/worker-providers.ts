import { getConfig, getRuntimeAssignment, runtimeExecutesWorkflow } from "@zaytra/service-config";
import { runtimeDeclaration } from "./runtime-declaration.js";

async function loadProvider({ name, group }: (typeof runtimeDeclaration.workflows)[number]) {
  if (name === "operations.dispatchAssignmentGlobal") {
    return (
      await import("./workflows/dispatch-assignment-global/DispatchAssignmentGlobalWorkflow.js")
    ).DispatchAssignmentGlobalWorkflow;
  }
  if (name === "operations.instanceCommand") {
    return (await import("./workflows/instance-command/InstanceCommandWorkflow.js"))
      .InstanceCommandWorkflow;
  }
  if (group === "mutations") {
    return (await import("./workflows/apply-entitlements/ApplyEntitlementsWorkflow.js"))
      .ApplyEntitlementsWorkflow;
  }
  return (await import("./workflows/reconcile-global/ReconcileGlobalWorkflow.js"))
    .ReconcileGlobalWorkflow;
}

export async function loadWorkerProviders() {
  const assignment = getRuntimeAssignment(getConfig());
  const providers = [];
  for (const workflow of runtimeDeclaration.workflows) {
    if (runtimeExecutesWorkflow(assignment, "operations", workflow)) {
      providers.push(await loadProvider(workflow));
    }
  }
  return providers;
}
