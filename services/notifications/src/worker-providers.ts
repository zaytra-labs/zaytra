import type { Provider } from "@nestjs/common";
import { getConfig, getRuntimeAssignment, runtimeExecutesWorkflow } from "@zaytra/service-config";
import { runtimeDeclaration } from "./runtime-declaration.js";
export async function loadWorkerProviders(): Promise<Provider[]> {
  const assignment = getRuntimeAssignment(getConfig());
  const selected = new Set(
    runtimeDeclaration.workflows
      .filter((w) => runtimeExecutesWorkflow(assignment, runtimeDeclaration.service, w))
      .map((w) => w.name),
  );
  const providers: Provider[] = [];
  if (selected.has("notifications.deliverProvider")) {
    providers.push(
      (await import("./workflows/NotificationProviderDeliveryWorkflow.js"))
        .NotificationProviderDeliveryWorkflow,
    );
  }
  if (selected.has("notifications.ingestEvent")) {
    providers.push(
      (await import("./workflows/NotificationIngestEventWorkflow.js"))
        .NotificationIngestEventWorkflow,
    );
  }
  if (selected.has("notifications.enqueueAuth")) {
    providers.push(
      (await import("./workflows/NotificationEnqueueWorkflow.js")).NotificationAuthEnqueueWorkflow,
    );
  }
  if (selected.has("notifications.enqueue")) {
    providers.push(
      (await import("./workflows/NotificationEnqueueWorkflow.js")).NotificationEnqueueWorkflow,
    );
  }
  if (selected.has("notifications.deliver")) {
    providers.push(
      (await import("./workflows/NotificationDeliveryWorkflow.js")).NotificationDeliveryWorkflow,
    );
  }

  if (selected.has("notifications.retentionGlobal")) {
    providers.push(
      (await import("./workflows/NotificationRetentionWorkflow.js"))
        .NotificationRetentionGlobalWorkflow,
    );
  }
  return providers;
}
