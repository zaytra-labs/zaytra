import { AppInstallationCommandError } from "../../../control-plane/AppInstallationStore.js";
import type { AppsWorkflowScript, AppsWorkflowServices } from "../../AppsWorkflowKernel.js";
import type {
  AppInstallationDeleteScriptInput,
  AppInstallationDeleteScriptResult,
} from "../dto/index.js";

export class AppInstallationDeleteScript implements AppsWorkflowScript<
  AppInstallationDeleteScriptInput,
  AppInstallationDeleteScriptResult
> {
  constructor(private readonly services: AppsWorkflowServices) {}

  async run(input: AppInstallationDeleteScriptInput): Promise<AppInstallationDeleteScriptResult> {
    let begun: Awaited<ReturnType<AppsWorkflowServices["installations"]["beginExistingOperation"]>>;
    try {
      begun = await this.services.installations.beginExistingOperation({
        installationId: input.appInstallationId,
        projectId: input.context.projectId,
        type: "UNINSTALL",
        expectedStatuses: [
          "ACTIVE",
          "SUSPENDED",
          "INSTALL_FAILED",
          "UPDATE_FAILED",
          "UNINSTALL_FAILED",
        ],
        transitionStatus: "UNINSTALLING",
        targetVersion: input.targetVersion,
        idempotencyKey: input.idempotencyKey,
        actor: input.context.userId
          ? { type: "USER", id: input.context.userId }
          : { type: "SERVICE", id: "apps" },
        correlationId: input.context.requestId,
      });
    } catch (error) {
      if (!(error instanceof AppInstallationCommandError)) {
        throw error;
      }
      return {
        operationId: null,
        userErrors: [{ message: error.message, field: ["appInstallationId"], code: error.code }],
      };
    }
    return { operationId: begun.operation.id, userErrors: [] };
  }
}
