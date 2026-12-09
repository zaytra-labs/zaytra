import type { AppsWorkflowScript, AppsWorkflowServices } from "../../AppsWorkflowKernel.js";
import type {
  AppInstallationDeletePrevalidationResult,
  AppInstallationDeleteWorkflowInput,
} from "../dto/index.js";

const DELETABLE_STATUSES = new Set([
  "ACTIVE",
  "SUSPENDED",
  "INSTALL_FAILED",
  "UPDATE_FAILED",
  "UNINSTALL_FAILED",
]);

export class AppInstallationDeletePrevalidateScript implements AppsWorkflowScript<
  AppInstallationDeleteWorkflowInput,
  AppInstallationDeletePrevalidationResult
> {
  constructor(private readonly services: AppsWorkflowServices) {}

  async run(
    input: AppInstallationDeleteWorkflowInput,
  ): Promise<AppInstallationDeletePrevalidationResult> {
    const installation = await this.services.repository.installation.findByIdAndProject(
      input.appInstallationId,
      input.context.projectId,
    );
    if (!installation || installation.organizationId !== input.context.organizationId) {
      return failure("App installation not found", "NOT_FOUND", ["appInstallationId"]);
    }
    if (!DELETABLE_STATUSES.has(installation.status)) {
      return failure(
        `Cannot delete App installation from status "${installation.status}"`,
        "INVALID_STATE",
        ["appInstallationId"],
      );
    }
    const runtime = this.services.runtimes.get(installation.appCode);
    if (!runtime || runtime.status !== "READY") {
      return failure(`App runtime "${installation.appCode}" is not ready`, "INVALID_STATE", null);
    }
    return { valid: true, targetVersion: runtime.definition.manifest.version, userErrors: [] };
  }
}

function failure(
  message: string,
  code: string,
  field: readonly string[] | null,
): AppInstallationDeletePrevalidationResult {
  return { valid: false, targetVersion: null, userErrors: [{ message, code, field }] };
}
