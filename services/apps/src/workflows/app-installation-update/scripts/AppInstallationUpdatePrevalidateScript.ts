import { adminWritableSecretNames, type AppInstallationStatus } from "@zaytra/app-sdk";
import type { AppsWorkflowScript, AppsWorkflowServices } from "../../AppsWorkflowKernel.js";
import type {
  AppInstallationUpdateOperation,
  AppInstallationUpdateUserError,
  AppInstallationUpdateWorkflowInput,
} from "../dto/index.js";

export interface AppInstallationUpdatePrevalidationResult {
  readonly valid: boolean;
  readonly errorsByOperationIndex: Readonly<
    Record<number, readonly AppInstallationUpdateUserError[]>
  >;
  readonly userErrors: readonly AppInstallationUpdateUserError[];
}

export class AppInstallationUpdatePrevalidateScript implements AppsWorkflowScript<
  AppInstallationUpdateWorkflowInput,
  AppInstallationUpdatePrevalidationResult
> {
  constructor(private readonly services: AppsWorkflowServices) {}

  async run(
    input: AppInstallationUpdateWorkflowInput,
  ): Promise<AppInstallationUpdatePrevalidationResult> {
    const installation = await this.services.repository.installation.findByIdAndProject(
      input.appInstallationId,
      input.context.projectId,
    );
    if (!installation) {
      const error = errorAt("App installation not found", ["appInstallationId"], "NOT_FOUND");
      return { valid: false, errorsByOperationIndex: {}, userErrors: [error] };
    }
    if (installation.organizationId !== input.context.organizationId) {
      const error = errorAt("App installation not found", ["appInstallationId"], "NOT_FOUND");
      return { valid: false, errorsByOperationIndex: {}, userErrors: [error] };
    }
    const runtime = this.services.runtimes.get(installation.appCode);
    if (!runtime || runtime.status !== "READY") {
      const error = errorAt(
        `App runtime "${installation.appCode}" is not ready`,
        [],
        "INVALID_STATE",
      );
      return { valid: false, errorsByOperationIndex: {}, userErrors: [error] };
    }

    if (
      input.operations.some(
        (operation) =>
          operation.type === "RECEIVER_TOKEN_ROTATE" || operation.type === "RECEIVER_TOKEN_REVOKE",
      ) &&
      (installation.status !== "ACTIVE" ||
        !runtime.definition.manifest.http.public ||
        input.operations.some((operation) =>
          ["STATUS_SUSPEND", "VERSION_UPGRADE"].includes(operation.type),
        ))
    ) {
      return {
        valid: false,
        errorsByOperationIndex: {},
        userErrors: [
          errorAt(
            "HTTP surface is unavailable for rotation.",
            ["operations", "receiverToken"],
            "APP_HTTP_SURFACE_NOT_ACTIVE",
          ),
        ],
      };
    }
    const capabilityOperations = input.operations.filter(
      (operation) =>
        operation.type === "CAPABILITY_ASSIGN" || operation.type === "CAPABILITY_UNASSIGN",
    );
    const capabilityBindings =
      capabilityOperations.length > 0
        ? await this.services.repository.capability.listByInstallation(input.appInstallationId)
        : [];
    const errorsByOperationIndex: Record<number, readonly AppInstallationUpdateUserError[]> = {};
    input.operations.forEach((operation, position) => {
      const errors = validateOperation(
        operation,
        installation.status,
        runtime.definition.manifest.permissions,
        capabilityBindings,
        adminWritableSecretNames(runtime.definition.manifest),
      );
      if (errors.length > 0) {
        errorsByOperationIndex[position] = errors;
      }
    });
    return {
      valid: Object.keys(errorsByOperationIndex).length === 0,
      errorsByOperationIndex,
      userErrors: Object.values(errorsByOperationIndex).flat(),
    };
  }
}

/**
 * Configuration repair allowed outside ACTIVE. Fixing credentials or configuration after a failed
 * update does not admit new work and does not activate the installation; resume is its own
 * authorized lifecycle command. Scope changes stay limited to stable states.
 */
const CONFIGURATION_OPERATION_STATUSES: Partial<
  Record<AppInstallationUpdateOperation["type"], readonly AppInstallationStatus[]>
> = {
  CONFIGURATION_UPDATE: ["ACTIVE", "SUSPENDED", "UPDATE_FAILED"],
  SECRET_SET: ["ACTIVE", "SUSPENDED", "UPDATE_FAILED"],
  SCOPES_REPLACE: ["ACTIVE", "SUSPENDED"],
};

function validateOperation(
  operation: AppInstallationUpdateOperation,
  status: AppInstallationStatus,
  permissions: readonly string[],
  capabilityBindings: readonly {
    readonly capability: string;
    readonly assignmentMode: "project" | "resource";
    readonly status: "active" | "inactive" | "maintenance" | "deprecated";
  }[],
  adminWritable: ReadonlySet<string>,
): readonly AppInstallationUpdateUserError[] {
  const configurationStatuses = CONFIGURATION_OPERATION_STATUSES[operation.type];
  if (configurationStatuses && !configurationStatuses.includes(status)) {
    return [
      errorAt(
        `Cannot update App installation from status "${status}"`,
        operation.fieldPath,
        "INVALID_STATE",
      ),
    ];
  }
  // App-managed secrets are immutable key generations the generic operation must not overwrite.
  if (operation.type === "SECRET_SET" && !adminWritable.has(operation.name)) {
    return [
      errorAt(
        `Secret "${operation.name}" is managed by the App`,
        [...operation.fieldPath, "name"],
        "APP_SECRET_APP_MANAGED",
      ),
    ];
  }
  if (operation.type === "SCOPES_REPLACE") {
    const declared = new Set(permissions);
    const unknown = [...new Set(operation.grantedScopes)].filter((scope) => !declared.has(scope));
    if (unknown.length > 0) {
      return [
        errorAt(
          `App cannot receive undeclared scopes: ${unknown.join(", ")}`,
          [...operation.fieldPath, "grantedScopes"],
          "INVALID_SCOPE",
        ),
      ];
    }
  }
  if (operation.type === "CAPABILITY_ASSIGN" || operation.type === "CAPABILITY_UNASSIGN") {
    const resourceBindings = capabilityBindings.filter(
      (binding) =>
        binding.capability === operation.capability && binding.assignmentMode === "resource",
    );
    if (resourceBindings.length === 0) {
      return [
        errorAt(
          `App installation has no resource-scoped capability "${operation.capability}"`,
          operation.fieldPath,
          "INVALID_CAPABILITY",
        ),
      ];
    }
    if (
      operation.type === "CAPABILITY_ASSIGN" &&
      (status !== "ACTIVE" || resourceBindings.every((binding) => binding.status !== "active"))
    ) {
      return [
        errorAt(
          `Capability "${operation.capability}" is not active`,
          operation.fieldPath,
          "INVALID_STATE",
        ),
      ];
    }
  }
  const allowed: Readonly<Record<string, readonly AppInstallationStatus[]>> = {
    VERSION_UPGRADE: ["ACTIVE", "SUSPENDED", "UPDATE_FAILED"],
    STATUS_SUSPEND: ["ACTIVE"],
    STATUS_RESUME: ["SUSPENDED"],
  };
  if (operation.type in allowed && !allowed[operation.type]!.includes(status)) {
    return [
      errorAt(
        `Cannot apply ${operation.type} from status "${status}"`,
        operation.fieldPath,
        "INVALID_STATE",
      ),
    ];
  }
  return [];
}

function errorAt(
  message: string,
  field: readonly string[],
  code: string,
): AppInstallationUpdateUserError {
  return { message, field, code };
}
