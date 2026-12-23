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
  if (selected.has("apps.appInstallationCreate")) {
    providers.push(
      (await import("./workflows/app-installation-create/AppInstallationCreateWorkflow.js"))
        .AppInstallationCreateWorkflow,
    );
  }
  if (selected.has("apps.appInstallationLifecycle")) {
    providers.push(
      (await import("./workflows/app-installation-lifecycle/AppInstallationLifecycleWorkflow.js"))
        .AppInstallationLifecycleWorkflow,
    );
  }
  if (selected.has("apps.appInstallationUpdate")) {
    providers.push(
      (await import("./workflows/app-installation-update/AppInstallationUpdateWorkflow.js"))
        .AppInstallationUpdateWorkflow,
    );
  }
  if (selected.has("apps.appInstallationDelete")) {
    providers.push(
      (await import("./workflows/app-installation-delete/AppInstallationDeleteWorkflow.js"))
        .AppInstallationDeleteWorkflow,
    );
  }

  if (selected.has("apps.appEndpointChanged")) {
    providers.push(
      (await import("./workflows/app-endpoint-changed/AppEndpointChangedWorkflow.js"))
        .AppEndpointChangedWorkflow,
    );
  }
  if (selected.has("apps.appEndpointRepair")) {
    providers.push(
      (await import("./workflows/app-endpoint-changed/AppEndpointChangedWorkflow.js"))
        .AppEndpointRepairWorkflow,
    );
  }
  if (selected.has("apps.appEndpointRepairAttempt")) {
    providers.push(
      (await import("./workflows/app-endpoint-changed/AppEndpointChangedWorkflow.js"))
        .AppEndpointRepairAttemptWorkflow,
    );
  }
  if (selected.has("apps.secretRevoke")) {
    providers.push(
      (await import("./workflows/secret-revoke/AppSecretRevokeWorkflow.js"))
        .AppSecretRevokeWorkflow,
    );
  }
  return providers;
}
