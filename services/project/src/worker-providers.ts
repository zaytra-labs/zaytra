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
  if (selected.has("project.projectUpdate"))
    providers.push(
      (await import("./workflows/project-update/ProjectUpdateWorkflow.js")).ProjectUpdateWorkflow,
    );
  if (selected.has("project.projectDelete"))
    providers.push(
      (await import("./workflows/project-delete/ProjectDeleteWorkflow.js")).ProjectDeleteWorkflow,
    );
  if (selected.has("project.projectCreate"))
    providers.push(
      (await import("./workflows/project-create/ProjectCreateWorkflow.js")).ProjectCreateWorkflow,
    );

  if (selected.has("project.fileReferencesCleanup"))
    providers.push(
      (await import("./workflows/FileReferencesCleanupWorkflow.js")).FileReferencesCleanupWorkflow,
    );
  return providers;
}
