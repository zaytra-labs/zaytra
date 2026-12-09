import type { AppInstallInput, AppUninstallInput, AppUpdateInput } from "@zaytra/app-sdk";
import type { AppsWorkflowScript, AppsWorkflowServices } from "../../AppsWorkflowKernel.js";
import type {
  AppInstallationLifecycleWorkflowInput,
  PreparedAppLifecycleInvocation,
} from "../dto/index.js";

export class AppInstallationLifecyclePrepareScript implements AppsWorkflowScript<
  {
    readonly workflow: AppInstallationLifecycleWorkflowInput;
    readonly parentWorkflowId: string;
  },
  PreparedAppLifecycleInvocation
> {
  constructor(private readonly services: AppsWorkflowServices) {}

  async run(input: {
    readonly workflow: AppInstallationLifecycleWorkflowInput;
    readonly parentWorkflowId: string;
  }): Promise<PreparedAppLifecycleInvocation> {
    const workflowInput = input.workflow;
    const operation = await this.services.installations.findOperationById(
      workflowInput.operationId,
    );
    const installation = await this.services.installations.findByIdAndProject(
      workflowInput.installationId,
      workflowInput.projectId,
    );
    if (!operation || !installation || operation.installationId !== installation.id) {
      throw new Error("App lifecycle workflow input is invalid");
    }
    const runtime = this.services.runtimes.get(installation.appCode);
    if (!runtime || runtime.status !== "READY") {
      throw new Error(`App runtime "${installation.appCode}" is not ready`);
    }
    const manifest = runtime.definition.manifest;
    const contextRef = {
      installationId: installation.id,
      operationId: operation.id,
      correlationId: operation.correlationId ?? undefined,
    };
    const idempotency = {
      source: "workflow" as const,
      workflowId: input.parentWorkflowId,
      stepId: "invokeAppLifecycle",
      callId: operation.id,
      organizationId: installation.organizationId,
    };

    switch (operation.type) {
      case "INSTALL": {
        const workflow = manifest.lifecycle.installWorkflow;
        return workflow
          ? {
              kind: "WORKFLOW",
              invocation: await this.services.router.prepareWorkflow<AppInstallInput>(
                manifest.code,
                workflow,
                { version: operation.targetVersion, configuration: installation.configuration },
                contextRef,
                idempotency,
              ),
            }
          : { kind: "NONE" };
      }
      case "UPDATE": {
        const workflow = manifest.lifecycle.updateWorkflow;
        return workflow
          ? {
              kind: "WORKFLOW",
              invocation: await this.services.router.prepareWorkflow<AppUpdateInput>(
                manifest.code,
                workflow,
                {
                  previousVersion: installation.installedVersion ?? operation.targetVersion,
                  targetVersion: operation.targetVersion,
                  configuration: installation.configuration,
                },
                contextRef,
                idempotency,
              ),
            }
          : { kind: "NONE" };
      }
      case "SUSPEND":
      case "RESUME": {
        const action =
          operation.type === "SUSPEND"
            ? manifest.lifecycle.suspendAction
            : manifest.lifecycle.resumeAction;
        return action
          ? {
              kind: "ACTION",
              appCode: manifest.code,
              action,
              input: { installationId: installation.id },
              contextRef,
            }
          : { kind: "NONE" };
      }
      case "UNINSTALL": {
        const workflow = manifest.lifecycle.uninstallWorkflow;
        return workflow
          ? {
              kind: "WORKFLOW",
              invocation: await this.services.router.prepareWorkflow<AppUninstallInput>(
                manifest.code,
                workflow,
                { version: installation.installedVersion ?? operation.targetVersion },
                contextRef,
                idempotency,
              ),
            }
          : { kind: "NONE" };
      }
    }
  }
}
