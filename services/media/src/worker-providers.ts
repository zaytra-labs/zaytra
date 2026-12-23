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
  if (selected.has("media.fileUploadFromUrl")) {
    providers.push(
      (await import("./workflows/file-upload-from-url/FileUploadFromUrlWorkflow.js"))
        .FileUploadFromUrlWorkflow,
    );
  }
  if (selected.has("media.fileUploadFromUrlItem")) {
    providers.push(
      (await import("./workflows/file-upload-from-url-item/FileUploadFromUrlItemWorkflow.js"))
        .FileUploadFromUrlItemWorkflow,
    );
  }
  if (selected.has("media.fileGarbageCollectorGlobal")) {
    providers.push(
      (await import("./workflows/file-garbage-collector/FileGarbageCollectorWorkflow.js"))
        .FileGarbageCollectorGlobalWorkflow,
    );
  }
  if (selected.has("media.fileHardDelete")) {
    providers.push(
      (await import("./workflows/file-hard-delete/FileHardDeleteWorkflow.js"))
        .FileHardDeleteWorkflow,
    );
  }
  if (selected.has("media.fileDeleteCleanup")) {
    providers.push(
      (await import("./workflows/file-delete-cleanup/FileDeleteCleanupWorkflow.js"))
        .FileDeleteCleanupWorkflow,
    );
  }
  if (selected.has("media.cdnConfigurationCreate")) {
    providers.push(
      (await import("./workflows/cdn-configuration-create/CdnConfigurationCreateWorkflow.js"))
        .CdnConfigurationCreateWorkflow,
    );
  }
  if (selected.has("media.cdnConfigurationUpdate")) {
    providers.push(
      (await import("./workflows/cdn-configuration-update/CdnConfigurationUpdateWorkflow.js"))
        .CdnConfigurationUpdateWorkflow,
    );
  }
  if (selected.has("media.cdnConfigurationDelete")) {
    providers.push(
      (await import("./workflows/cdn-configuration-delete/CdnConfigurationDeleteWorkflow.js"))
        .CdnConfigurationDeleteWorkflow,
    );
  }
  if (selected.has("media.fileUpdate")) {
    providers.push(
      (await import("./workflows/file-update/FileUpdateWorkflow.js")).FileUpdateWorkflow,
    );
  }
  if (selected.has("media.fileDelete")) {
    providers.push(
      (await import("./workflows/file-delete/FileDeleteWorkflow.js")).FileDeleteWorkflow,
    );
  }
  if (selected.has("media.fileCreateExternal")) {
    providers.push(
      (await import("./workflows/file-create-external/FileCreateExternalWorkflow.js"))
        .FileCreateExternalWorkflow,
    );
  }
  if (selected.has("media.bucketCreate")) {
    providers.push(
      (await import("./workflows/bucket-create/BucketCreateWorkflow.js")).BucketCreateWorkflow,
    );
  }

  return providers;
}
