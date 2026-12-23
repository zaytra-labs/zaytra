import {
  AppInstallationLifecycleOperationAction,
  AppReceiverTokenAction,
  type AppInstallationUpdateInput,
} from "../../../api/graphql-admin/generated/types.js";
import type {
  AppInstallationUpdateOperation,
  AppInstallationUpdateUserError,
} from "../../../workflows/app-installation-update/dto/index.js";

/** A write-only secret from the request; it becomes a handle before any workflow sees it. */
export interface AppInstallationSecretInput {
  readonly name: string;
  readonly value: string;
  readonly fieldPath: readonly string[];
}

export interface AppInstallationUpdateMapping {
  readonly operations: readonly AppInstallationUpdateOperation[];
  /** Secret operations, applied after the other groups once the ingress staged them. */
  readonly secrets: readonly AppInstallationSecretInput[];
  readonly errors: readonly AppInstallationUpdateUserError[];
}

export function mapAppInstallationUpdateInput(
  input: AppInstallationUpdateInput,
): AppInstallationUpdateMapping {
  const operations: AppInstallationUpdateOperation[] = [];
  const secrets: AppInstallationSecretInput[] = [];
  const errors: AppInstallationUpdateUserError[] = [];

  if (input.receiverToken) {
    operations.push({
      type:
        input.receiverToken.action === AppReceiverTokenAction.RevokeCompromised
          ? "RECEIVER_TOKEN_REVOKE"
          : "RECEIVER_TOKEN_ROTATE",
      fieldPath: ["operations", "receiverToken"],
    });
    if (input.lifecycle) {
      errors.push({
        code: "INVALID_INPUT",
        field: ["operations", "receiverToken"],
        message: "Rotation cannot be combined with a lifecycle change.",
      });
    }
  }
  if (input.configuration) {
    operations.push({
      type: "CONFIGURATION_UPDATE",
      configuration: input.configuration.configuration,
      fieldPath: ["operations", "configuration"],
    });
  }
  if (input.lifecycle) {
    operations.push({
      type: lifecycleOperationType(input.lifecycle.action),
      fieldPath: ["operations", "lifecycle"],
    });
  }
  if (input.scopes) {
    operations.push({
      type: "SCOPES_REPLACE",
      grantedScopes: [...new Set(input.scopes.grantedScopes)].sort(),
      fieldPath: ["operations", "scopes"],
    });
  }
  if (input.secrets) {
    if (input.secrets.length === 0) {
      errors.push({
        message: "Secret operations cannot be empty",
        field: ["operations", "secrets"],
        code: "INVALID_INPUT",
      });
    }
    const names = new Set<string>();
    input.secrets.forEach((secret, index) => {
      const name = secret.name.trim();
      const fieldPath = ["operations", "secrets", String(index)];
      if (!name || name.length > 128) {
        errors.push({
          message: "App installation secret name is invalid",
          field: [...fieldPath, "name"],
          code: "INVALID_INPUT",
        });
        return;
      }
      if (names.has(name)) {
        errors.push({
          message: `Secret "${name}" is supplied more than once`,
          field: [...fieldPath, "name"],
          code: "INVALID_INPUT",
        });
        return;
      }
      names.add(name);
      secrets.push({ name, value: secret.value, fieldPath });
    });
  }
  if (operations.length === 0 && secrets.length === 0 && errors.length === 0) {
    errors.push({
      message: "At least one App installation operation is required",
      field: ["operations"],
      code: "INVALID_INPUT",
    });
  }
  return { operations, secrets, errors };
}

function lifecycleOperationType(
  action: AppInstallationLifecycleOperationAction,
): "VERSION_UPGRADE" | "STATUS_SUSPEND" | "STATUS_RESUME" {
  switch (action) {
    case AppInstallationLifecycleOperationAction.Upgrade:
      return "VERSION_UPGRADE";
    case AppInstallationLifecycleOperationAction.Suspend:
      return "STATUS_SUSPEND";
    case AppInstallationLifecycleOperationAction.Resume:
      return "STATUS_RESUME";
    default:
      throw new Error(`Unsupported App installation lifecycle operation: ${String(action)}`);
  }
}
