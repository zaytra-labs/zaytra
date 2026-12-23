import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import type { AppsWorkflowScript, AppsWorkflowServices } from "../../AppsWorkflowKernel.js";
import type {
  AppInstallationLifecycleDeleteAuditOperation,
  AppInstallationLifecycleStateCommand,
  AppInstallationLifecycleStateResult,
} from "../dto/index.js";

export class AppInstallationLifecycleStateScript implements AppsWorkflowScript<
  AppInstallationLifecycleStateCommand,
  AppInstallationLifecycleStateResult
> {
  constructor(private readonly services: AppsWorkflowServices) {}

  async run(
    command: AppInstallationLifecycleStateCommand,
  ): Promise<AppInstallationLifecycleStateResult> {
    const operation = await this.services.installations.findOperationById(command.operationId);
    const installation = await this.services.installations.findByIdAndProject(
      command.installationId,
      command.projectId,
    );
    if (!operation || !installation || operation.installationId !== installation.id) {
      throw new Error("App lifecycle state command is outside the installation scope");
    }
    switch (command.action) {
      case "MARK_RUNNING":
        await this.services.installations.markOperationRunning(command.operationId);
        return { action: command.action };
      case "COMPLETE": {
        const runtime = this.services.runtimes.get(installation.appCode);
        if (!runtime) {
          throw new Error(`App runtime "${installation.appCode}" is not registered`);
        }
        const grantedScopes =
          operation.type === "UNINSTALL"
            ? await this.services.repository.scope.listGranted(installation.id)
            : [];
        const secretNames =
          operation.type === "UNINSTALL"
            ? await this.services.repository.secret.listActiveNames(installation.id)
            : [];
        const completed = await this.services.installations.completeOperation(
          command.operationId,
          runtime.definition.manifest,
        );
        return {
          action: command.action,
          installationId: completed.id,
          status: completed.status,
          application:
            operation.type === "UNINSTALL"
              ? await this.services.repository.commandResults.application(
                  { type: GlobalIdEntity.AppInstallation, id: completed.id },
                  [0],
                )
              : undefined,
          deleteAuditOperation:
            operation.type === "UNINSTALL"
              ? deleteAuditOperation({
                  installationId: completed.id,
                  previousStatus: installation.status,
                  removedScopes: grantedScopes.length > 0,
                  removedSecrets: secretNames.length > 0,
                })
              : undefined,
        };
      }
      case "FAIL": {
        const error = new Error(command.error.message);
        error.name = command.error.name;
        await this.services.installations.failOperation(command.operationId, error);
        return { action: command.action };
      }
      default:
        return assertNever(command);
    }
  }
}

function deleteAuditOperation(input: {
  readonly installationId: string;
  readonly previousStatus: string;
  readonly removedScopes: boolean;
  readonly removedSecrets: boolean;
}): AppInstallationLifecycleDeleteAuditOperation {
  const changes: Array<{
    readonly path: string;
    readonly kind: "SET" | "REMOVE";
    readonly before?: { readonly state: "VISIBLE"; readonly value: string };
    readonly after?: { readonly state: "VISIBLE"; readonly value: string };
  }> = [
    {
      path: "status",
      kind: "SET",
      before: { state: "VISIBLE", value: input.previousStatus },
      after: { state: "VISIBLE", value: "UNINSTALLED" },
    },
  ];
  if (input.removedScopes) {
    changes.push({ path: "scopes", kind: "REMOVE" });
  }
  if (input.removedSecrets) {
    changes.push({ path: "secrets.*", kind: "REMOVE" });
  }
  return {
    position: 0 as const,
    type: "appInstallationDelete" as const,
    action: "DELETE" as const,
    target: { type: GlobalIdEntity.AppInstallation, id: input.installationId },
    changes,
  };
}

function assertNever(value: never): never {
  throw new Error(`Unsupported lifecycle state command: ${JSON.stringify(value)}`);
}
