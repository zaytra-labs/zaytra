import type { Provider } from "@nestjs/common";
import {
  getConfig,
  getRuntimeAssignment,
  runtimeExecutesWorkflow,
  serviceHasRole,
} from "@zaytra/service-config";
import { runtimeDeclaration } from "./runtime-declaration.js";
export async function loadWorkerProviders(): Promise<Provider[]> {
  const assignment = getRuntimeAssignment(getConfig());
  const selected = new Set(
    runtimeDeclaration.workflows
      .filter((w) => runtimeExecutesWorkflow(assignment, runtimeDeclaration.service, w))
      .map((w) => w.name),
  );
  const providers: Provider[] = [];
  if (selected.has("events.dispatch")) {
    providers.push((await import("./workflows/EventDispatchWorkflow.js")).EventDispatchWorkflow);
  }
  if (selected.has("events.dispatchPage")) {
    providers.push(
      (await import("./workflows/EventDispatchPageWorkflow.js")).EventDispatchPageWorkflow,
    );
  }
  if (selected.has("events.dispatchFollowUp")) {
    providers.push(
      (await import("./workflows/EventDispatchFollowUpWorkflow.js")).EventDispatchFollowUpWorkflow,
    );
  }
  if (selected.has("events.settlePage")) {
    providers.push(
      (await import("./workflows/EventSettlePageWorkflow.js")).EventSettlePageWorkflow,
    );
  }
  if (selected.has("events.deliverAttempt")) {
    providers.push(
      (await import("./workflows/EventDeliveryWorkflow.js")).EventDeliveryAttemptWorkflow,
    );
  }
  if (selected.has("events.deliver")) {
    providers.push((await import("./workflows/EventDeliveryWorkflow.js")).EventDeliveryWorkflow);
  }
  if (selected.has("events.emit")) {
    providers.push((await import("./workflows/EventEmitWorkflow.js")).EventEmitWorkflow);
  }

  if (selected.has("events.cleanupGlobal")) {
    providers.push(
      (await import("./workflows/EventCleanupWorkflow.js")).EventCleanupGlobalWorkflow,
    );
  }
  if (serviceHasRole("events", "scheduler")) {
    providers.push((await import("./DispatchScheduler.js")).DispatchScheduler);
  }
  return providers;
}
