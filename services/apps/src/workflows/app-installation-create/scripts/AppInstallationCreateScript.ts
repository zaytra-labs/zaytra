import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { AppInstallationCommandError } from "../../../control-plane/AppInstallationStore.js";
import { snapshotManifest } from "../../../control-plane/manifest.js";
import { adminWritableSecretNames } from "@zaytra/app-sdk";
import type { AppsWorkflowScript, AppsWorkflowServices } from "../../AppsWorkflowKernel.js";
import type {
  AppInstallationCreateAuditOperation,
  AppInstallationCreateScriptResult,
  AppInstallationCreateWorkflowInput,
} from "../dto/index.js";

export class AppInstallationCreateScript implements AppsWorkflowScript<
  AppInstallationCreateWorkflowInput & { readonly idempotencyKey: string },
  AppInstallationCreateScriptResult
> {
  constructor(private readonly services: AppsWorkflowServices) {}

  async run(
    input: AppInstallationCreateWorkflowInput & { readonly idempotencyKey: string },
  ): Promise<AppInstallationCreateScriptResult> {
    const runtime = this.services.runtimes.get(input.appCode.trim());
    if (!runtime || runtime.status !== "READY") {
      return failure(`App runtime "${input.appCode}" is not ready`, ["input", "appCode"]);
    }
    const manifest = runtime.definition.manifest;
    const grantedScopes = input.grantedScopes ?? manifest.permissions;
    const declared = new Set(manifest.permissions);
    const unknown = [...new Set(grantedScopes)].filter((scope) => !declared.has(scope));
    if (unknown.length > 0) {
      return failure(
        `App "${manifest.code}" cannot receive undeclared scopes: ${unknown.join(", ")}`,
        ["input", "grantedScopes"],
        "INVALID_SCOPE",
      );
    }

    let begun: Awaited<ReturnType<AppsWorkflowServices["installations"]["beginInstall"]>>;
    try {
      begun = await this.services.installations.beginInstall({
        appCode: manifest.code,
        organizationId: input.context.organizationId,
        projectId: input.context.projectId,
        targetVersion: manifest.version,
        configuration: input.configuration,
        grantedScopes: [...new Set(grantedScopes)].sort(),
        snapshot: snapshotManifest(manifest),
        installedByUserId: input.context.userId,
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
      return failure(error.message, ["input", "appCode"], error.code);
    }
    // Applying an ingested secret is idempotent per request key, so a replay repeats it safely.
    for (const secret of input.secrets ?? []) {
      await this.services.secrets.applyIngress(
        {
          organizationId: input.context.organizationId,
          projectId: input.context.projectId,
          appCode: manifest.code,
          installationId: begun.installation.id,
          actorId: secret.ingressActorId,
          adminWritable: adminWritableSecretNames(manifest),
        },
        {
          name: secret.name,
          secretHandle: secret.secretHandle,
          requestKey: `${input.idempotencyKey}:secret:${secret.name}`,
        },
      );
    }
    return {
      installationId: begun.installation.id,
      operationId: begun.operation.id,
      auditOperation: createAuditOperation({
        installationId: begun.installation.id,
        appCode: manifest.code,
        hasConfiguration: Object.keys(input.configuration).length > 0,
        hasScopes: grantedScopes.length > 0,
        hasSecrets: Boolean(input.secrets && input.secrets.length > 0),
      }),
      userErrors: [],
    };
  }
}

function failure(
  message: string,
  field: readonly string[],
  code = "INVALID_INPUT",
): AppInstallationCreateScriptResult {
  return {
    installationId: null,
    operationId: null,
    auditOperation: null,
    userErrors: [{ message, field, code }],
  };
}

function createAuditOperation(input: {
  readonly installationId: string;
  readonly appCode: string;
  readonly hasConfiguration: boolean;
  readonly hasScopes: boolean;
  readonly hasSecrets: boolean;
}): AppInstallationCreateAuditOperation {
  const changes: Array<{
    readonly path: string;
    readonly kind: "SET" | "ADD";
    readonly after?: { readonly state: "VISIBLE"; readonly value: string };
  }> = [
    {
      path: "appCode",
      kind: "SET",
      after: { state: "VISIBLE", value: input.appCode },
    },
  ];
  if (input.hasConfiguration) {
    changes.push({ path: "configuration", kind: "SET" });
  }
  if (input.hasScopes) {
    changes.push({ path: "scopes", kind: "ADD" });
  }
  if (input.hasSecrets) {
    changes.push({ path: "secrets.*", kind: "SET" });
  }
  return {
    position: 0 as const,
    type: "appInstallationCreate" as const,
    action: "CREATE" as const,
    target: { type: GlobalIdEntity.AppInstallation, id: input.installationId },
    changes,
  };
}
