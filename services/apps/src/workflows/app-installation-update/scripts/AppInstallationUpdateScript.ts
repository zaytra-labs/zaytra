import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { AppInstallationCommandError } from "../../../control-plane/AppInstallationStore.js";
import { snapshotManifest } from "../../../control-plane/manifest.js";
import { adminWritableSecretNames } from "@zaytra/app-sdk";
import type { AppsWorkflowScript, AppsWorkflowServices } from "../../AppsWorkflowKernel.js";
import type {
  AppInstallationAuditOperation,
  AppInstallationOperationResult,
  AppInstallationUpdateChanges,
  AppInstallationUpdateOperation,
  AppInstallationUpdateWorkflowInput,
} from "../dto/index.js";

export interface AppInstallationUpdateScriptInput {
  readonly workflow: AppInstallationUpdateWorkflowInput;
  readonly operation: AppInstallationUpdateOperation;
  readonly position: number;
  readonly idempotencyKey: string;
}

export interface AppInstallationUpdateScriptResult {
  readonly result: AppInstallationOperationResult;
  readonly changes: AppInstallationUpdateChanges;
}

export class AppInstallationUpdateScript implements AppsWorkflowScript<
  AppInstallationUpdateScriptInput,
  AppInstallationUpdateScriptResult
> {
  constructor(private readonly services: AppsWorkflowServices) {}

  async run(input: AppInstallationUpdateScriptInput): Promise<AppInstallationUpdateScriptResult> {
    const { workflow, operation, position } = input;
    const installation = await this.services.repository.installation.lockByIdAndProject(
      workflow.appInstallationId,
      workflow.context.projectId,
    );
    if (!installation) {
      return notFound(operation);
    }
    let lifecycleOperationId: string | undefined;
    let lifecycleOperationType: "UPDATE" | "SUSPEND" | "RESUME" | undefined;
    let assignmentIds: readonly string[] | undefined;
    let removed: number | undefined;
    let changed = true;

    switch (operation.type) {
      case "RECEIVER_TOKEN_REVOKE":
        try {
          await this.services.receiverTokens.revokeCompromised(workflow.appInstallationId);
        } catch (error) {
          if (!(error instanceof Error) || error.message !== "APP_HTTP_SURFACE_NOT_ACTIVE") {
            throw error;
          }
          return {
            result: {
              type: operation.type,
              applied: false,
              errors: [
                {
                  code: error.message,
                  message: "HTTP surface is unavailable for revocation.",
                  field: operation.fieldPath,
                },
              ],
            },
            changes: { operations: [] },
          };
        }
        break;
      case "RECEIVER_TOKEN_ROTATE":
        try {
          await this.services.receiverTokens.rotate(workflow.appInstallationId);
        } catch (error) {
          if (
            !(error instanceof Error) ||
            !["APP_RECEIVER_TOKEN_OVERLAP_ACTIVE", "APP_HTTP_SURFACE_NOT_ACTIVE"].includes(
              error.message,
            )
          ) {
            throw error;
          }
          return {
            result: {
              type: operation.type,
              applied: false,
              errors: [
                {
                  code: error.message,
                  message: "Wait for the previous address to expire.",
                  field: operation.fieldPath,
                },
              ],
            },
            changes: { operations: [] },
          };
        }
        break;
      case "CONFIGURATION_UPDATE": {
        if (sameJson(installation.configuration, operation.configuration)) {
          changed = false;
          break;
        }
        const updated = await this.services.repository.installation.update(
          workflow.appInstallationId,
          { configuration: operation.configuration },
        );
        if (!updated) {
          return notFound(operation);
        }
        break;
      }
      case "SCOPES_REPLACE": {
        const currentScopes = await this.services.repository.scope.listGranted(
          workflow.appInstallationId,
        );
        const nextScopes = [...new Set(operation.grantedScopes)].sort();
        if (sameStrings(currentScopes, nextScopes)) {
          changed = false;
          break;
        }
        await this.services.repository.scope.replace(workflow.appInstallationId, nextScopes);
        break;
      }
      case "SECRET_SET": {
        const manifest = this.services.runtimes.get(installation.appCode)?.definition.manifest;
        await this.services.secrets.applyIngress(
          {
            organizationId: workflow.context.organizationId,
            projectId: workflow.context.projectId,
            appCode: installation.appCode,
            installationId: workflow.appInstallationId,
            actorId: operation.ingressActorId,
            adminWritable: manifest ? adminWritableSecretNames(manifest) : new Set(),
          },
          {
            name: operation.name,
            secretHandle: operation.secretHandle,
            requestKey: `${input.idempotencyKey}:secret:${position}`,
          },
        );
        break;
      }
      case "CAPABILITY_ASSIGN":
        assignmentIds = await this.services.repository.capability.assignResource({
          projectId: workflow.context.projectId,
          installationId: workflow.appInstallationId,
          capability: operation.capability,
          target: operation.target,
          precedence: operation.precedence,
        });
        if (assignmentIds.length === 0) {
          return invalidCapability(operation);
        }
        break;
      case "CAPABILITY_UNASSIGN":
        removed = await this.services.repository.capability.unassignResource({
          projectId: workflow.context.projectId,
          installationId: workflow.appInstallationId,
          capability: operation.capability,
          target: operation.target,
        });
        changed = removed > 0;
        break;
      case "VERSION_UPGRADE":
      case "STATUS_SUSPEND":
      case "STATUS_RESUME": {
        const runtime = this.services.runtimes.get(installation.appCode);
        if (!runtime || runtime.status !== "READY") {
          throw new Error(`App runtime "${installation.appCode}" is not ready`);
        }
        const lifecycle = lifecycleFor(operation.type);
        let begun: Awaited<
          ReturnType<AppsWorkflowServices["installations"]["beginExistingOperation"]>
        >;
        try {
          begun = await this.services.installations.beginExistingOperation({
            installationId: workflow.appInstallationId,
            projectId: workflow.context.projectId,
            type: lifecycle.type,
            expectedStatuses: lifecycle.expectedStatuses,
            transitionStatus: lifecycle.transitionStatus,
            targetVersion: runtime.definition.manifest.version,
            idempotencyKey: input.idempotencyKey,
            actor: workflow.context.userId
              ? { type: "USER", id: workflow.context.userId }
              : { type: "SERVICE", id: "apps" },
            correlationId: workflow.context.requestId,
            snapshot:
              lifecycle.type === "UPDATE"
                ? snapshotManifest(runtime.definition.manifest)
                : undefined,
          });
        } catch (error) {
          if (!(error instanceof AppInstallationCommandError)) {
            throw error;
          }
          return commandFailure(operation, error);
        }
        lifecycleOperationId = begun.operation.id;
        lifecycleOperationType = lifecycle.type;
        break;
      }
      default:
        return assertNever(operation);
    }

    return {
      result: {
        type: operation.type,
        applied: true,
        entityId: workflow.appInstallationId,
        assignmentIds,
        removed,
        errors: [],
      },
      changes: {
        operations: changed
          ? [auditOperation(workflow.appInstallationId, operation, position)]
          : [],
        lifecycleOperationId,
        lifecycleOperationType,
      },
    };
  }
}

function lifecycleFor(type: "VERSION_UPGRADE" | "STATUS_SUSPEND" | "STATUS_RESUME") {
  switch (type) {
    case "VERSION_UPGRADE":
      return {
        type: "UPDATE" as const,
        expectedStatuses: ["ACTIVE", "SUSPENDED", "UPDATE_FAILED"] as const,
        transitionStatus: "UPDATING" as const,
      };
    case "STATUS_SUSPEND":
      return {
        type: "SUSPEND" as const,
        expectedStatuses: ["ACTIVE"] as const,
        transitionStatus: "SUSPENDING" as const,
      };
    case "STATUS_RESUME":
      return {
        type: "RESUME" as const,
        expectedStatuses: ["SUSPENDED"] as const,
        transitionStatus: "RESUMING" as const,
      };
  }
}

function auditOperation(
  appInstallationId: string,
  operation: AppInstallationUpdateOperation,
  position: number,
): AppInstallationAuditOperation {
  const path = operation.type === "SECRET_SET" ? "secrets.*" : operation.fieldPath.join(".");
  let kind: AppInstallationAuditOperation["changes"][number]["kind"] = "SET";
  if (operation.type === "CAPABILITY_ASSIGN") {
    kind = "ADD";
  } else if (operation.type === "CAPABILITY_UNASSIGN") {
    kind = "REMOVE";
  }
  return {
    position,
    type: operation.type,
    action: "UPDATE" as const,
    target: { type: GlobalIdEntity.AppInstallation, id: appInstallationId },
    changes: [{ path, kind }],
  };
}

function invalidCapability(
  operation: Extract<AppInstallationUpdateOperation, { readonly type: "CAPABILITY_ASSIGN" }>,
): AppInstallationUpdateScriptResult {
  const error = {
    message: `Capability "${operation.capability}" is not active`,
    field: operation.fieldPath,
    code: "INVALID_STATE",
  };
  return {
    result: { type: operation.type, applied: false, errors: [error] },
    changes: { operations: [] },
  };
}

function commandFailure(
  operation: AppInstallationUpdateOperation,
  error: AppInstallationCommandError,
): AppInstallationUpdateScriptResult {
  return {
    result: {
      type: operation.type,
      applied: false,
      errors: [{ message: error.message, field: operation.fieldPath, code: error.code }],
    },
    changes: { operations: [] },
  };
}

function notFound(operation: AppInstallationUpdateOperation): AppInstallationUpdateScriptResult {
  const error = {
    message: "App installation not found",
    field: operation.fieldPath,
    code: "NOT_FOUND",
  };
  return {
    result: { type: operation.type, applied: false, errors: [error] },
    changes: { operations: [] },
  };
}

function assertNever(value: never): never {
  throw new Error(`Unsupported App installation operation: ${JSON.stringify(value)}`);
}

function sameStrings(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function sameJson(
  left: Readonly<Record<string, unknown>>,
  right: Readonly<Record<string, unknown>>,
): boolean {
  return JSON.stringify(canonicalize(left)) === JSON.stringify(canonicalize(right));
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Readonly<Record<string, unknown>>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, canonicalize(entry)]),
    );
  }
  return value;
}
