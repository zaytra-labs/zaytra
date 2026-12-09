import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import {
  assertAppsAuthorized,
  type AppsAuthorizationOperation,
} from "../../../api/graphql-admin/authorization.js";
import {
  AppsUserInputError,
  isAppsUserFacingError,
  toAppsUserErrors,
} from "../../../api/graphql-admin/userErrors.js";
import {
  APPS_AGGREGATE_MUTATIONS_QUEUE,
  buildAppInstallationQueuePartitionKey,
} from "../../../workflows/appInstallationWorkflowQueue.js";
import type {
  AppInstallationCreateSecret,
  AppInstallationCreateWorkflowResult,
} from "../../../workflows/app-installation-create/dto/index.js";
import type { AppInstallationDeleteWorkflowResult } from "../../../workflows/app-installation-delete/dto/index.js";
import type { AppInstallationUpdateWorkflowResult } from "../../../workflows/app-installation-update/dto/index.js";
import { AppsType } from "../AppsType.js";
import {
  AppInstallationCreateInputSchema,
  AppInstallationUpdateInputSchema,
} from "../../../api/graphql-admin/generated/schemas.js";
import type {
  AppsMutationAppInstallationCreateArgs,
  AppsMutationAppInstallationDeleteArgs,
  AppsMutationAppInstallationUpdateArgs,
} from "../../../api/graphql-admin/generated/types.js";
import {
  mapAppInstallationUpdateInput,
  type AppInstallationSecretInput,
} from "../mappers/AppInstallationUpdateMapper.js";
import type { AppInstallationUpdateOperation } from "../../../workflows/app-installation-update/dto/index.js";
import { adminWritableSecretNames } from "@zaytra/app-sdk";
import type {
  IngestedSecret,
  SecretIngressScope,
} from "../../../control-plane/AppInstallationSecretStore.js";

export class AppInstallationMutationResolver extends AppsType<Record<string, never>> {
  async appInstallationCheckReadiness(args: {
    appInstallationId: string;
    capability?: string | null;
  }) {
    try {
      await this.authorize("configure");
      const installationId = this.decodeInstallationId(args.appInstallationId);
      const installation = await this.$ctx.loaders.installation.load(installationId);
      if (!installation)
        throw new AppsUserInputError("Application not found.", ["appInstallationId"], "NOT_FOUND");
      const readiness = await this.$ctx.broker.call(
        "apps.checkCapabilityReadiness",
        {
          installationId,
          organizationId: this.$ctx.project.organizationId,
          projectId: this.$ctx.project.id,
          capability: args.capability ?? null,
        },
        { adminContext: this.$ctx.adminContext },
      );
      return { readiness, userErrors: [] };
    } catch (error) {
      if (!isAppsUserFacingError(error)) throw error;
      return { readiness: null, userErrors: toAppsUserErrors(error) };
    }
  }

  async appInstallationCreate(args: AppsMutationAppInstallationCreateArgs) {
    try {
      await this.authorize("install");
      const input = AppInstallationCreateInputSchema().parse(args.input);
      const appCode = input.appCode.trim();
      const workflowInput = {
        appCode,
        configuration: input.configuration ?? {},
        grantedScopes: input.grantedScopes ?? undefined,
        secrets: await this.ingestCreateSecrets(appCode, normalizeSecrets(input.secrets)),
        context: this.workflowContext(),
      };
      const result = await this.$ctx.broker.runWorkflow<
        AppInstallationCreateWorkflowResult,
        typeof workflowInput
      >(
        "apps.appInstallationCreate",
        workflowInput,
        {
          source: "time-window",
          organizationId: this.$ctx.project.organizationId,
          resourceId: this.$ctx.project.id,
          operation: "appInstallationCreate",
          content: {
            appCode: workflowInput.appCode,
            configuration: workflowInput.configuration,
            grantedScopes: workflowInput.grantedScopes,
            secrets: workflowInput.secrets?.map(({ name, fingerprint }) => ({ name, fingerprint })),
          },
          requestTimestamp: this.$ctx.requestTimestamp,
          windowMs: 5_000,
        },
        { adminContext: this.$ctx.adminContext },
      );
      return {
        appInstallation: result.appInstallation
          ? await this.resolvers.appInstallation(result.appInstallation.id)
          : null,
        operation: result.operation
          ? await this.resolvers.appLifecycleOperation(result.operation.id)
          : null,
        userErrors: result.userErrors,
      };
    } catch (error) {
      if (!isAppsUserFacingError(error)) {
        throw error;
      }
      return {
        appInstallation: null,
        operation: null,
        userErrors: toAppsUserErrors(error),
      };
    }
  }

  async appInstallationUpdate(args: AppsMutationAppInstallationUpdateArgs) {
    try {
      await this.authorize("configure");
      const appInstallationId = this.decodeInstallationId(args.appInstallationId);
      const input = AppInstallationUpdateInputSchema().parse(args.operations);
      const mapped = mapAppInstallationUpdateInput(input);
      if (mapped.errors.length > 0) {
        return {
          appInstallation: null,
          operation: null,
          operationResults: [],
          userErrors: mapped.errors,
        };
      }
      const secretOperations =
        mapped.secrets.length > 0
          ? await this.ingestUpdateSecrets(appInstallationId, mapped.secrets)
          : [];
      const workflowInput = {
        appInstallationId,
        operations: [...mapped.operations, ...secretOperations],
        context: this.workflowContext(),
      };
      const result = await this.$ctx.broker.runWorkflow<
        AppInstallationUpdateWorkflowResult,
        typeof workflowInput
      >(
        "apps.appInstallationUpdate",
        workflowInput,
        {
          source: "time-window",
          organizationId: this.$ctx.project.organizationId,
          resourceId: appInstallationId,
          operation: "appInstallationUpdate",
          // Handles differ per request; the keyed fingerprint identifies a repeated submission.
          content: workflowInput.operations.map((operation) =>
            operation.type === "SECRET_SET"
              ? { type: operation.type, name: operation.name, fingerprint: operation.fingerprint }
              : operation,
          ),
          requestTimestamp: this.$ctx.requestTimestamp,
          windowMs: 5_000,
        },
        {
          adminContext: this.$ctx.adminContext,
          queueName: APPS_AGGREGATE_MUTATIONS_QUEUE,
          enqueueOptions: {
            queuePartitionKey: buildAppInstallationQueuePartitionKey({
              projectId: this.$ctx.project.id,
              appInstallationId,
            }),
          },
        },
      );
      return {
        appInstallation: result.appInstallation
          ? await this.resolvers.appInstallation(result.appInstallation.id)
          : null,
        operation: result.operation
          ? await this.resolvers.appLifecycleOperation(result.operation.id)
          : null,
        operationResults: result.operationResults.map((operationResult) => ({
          ...operationResult,
          entityId: operationResult.entityId
            ? this.encodeId(operationResult.entityId, GlobalIdEntity.AppInstallation)
            : null,
        })),
        userErrors: result.userErrors,
      };
    } catch (error) {
      if (!isAppsUserFacingError(error)) {
        throw error;
      }
      const userErrors = toAppsUserErrors(error, ["operations"]);
      return { appInstallation: null, operation: null, operationResults: [], userErrors };
    }
  }

  async appInstallationDelete(args: AppsMutationAppInstallationDeleteArgs) {
    try {
      await this.authorize("uninstall");
      const appInstallationId = this.decodeInstallationId(args.appInstallationId);
      const workflowInput = { appInstallationId, context: this.workflowContext() };
      const result = await this.$ctx.broker.runWorkflow<
        AppInstallationDeleteWorkflowResult,
        typeof workflowInput
      >(
        "apps.appInstallationDelete",
        workflowInput,
        {
          source: "time-window",
          organizationId: this.$ctx.project.organizationId,
          resourceId: appInstallationId,
          operation: "appInstallationDelete",
          content: { appInstallationId },
          requestTimestamp: this.$ctx.requestTimestamp,
          windowMs: 5_000,
        },
        {
          adminContext: this.$ctx.adminContext,
          queueName: APPS_AGGREGATE_MUTATIONS_QUEUE,
          enqueueOptions: {
            queuePartitionKey: buildAppInstallationQueuePartitionKey({
              projectId: this.$ctx.project.id,
              appInstallationId,
            }),
          },
        },
      );
      return {
        deletedAppInstallationId: result.deletedAppInstallationId
          ? this.encodeId(result.deletedAppInstallationId, GlobalIdEntity.AppInstallation)
          : null,
        operation: result.operation
          ? await this.resolvers.appLifecycleOperation(result.operation.id)
          : null,
        userErrors: result.userErrors,
      };
    } catch (error) {
      if (!isAppsUserFacingError(error)) {
        throw error;
      }
      return {
        deletedAppInstallationId: null,
        operation: null,
        userErrors: toAppsUserErrors(error, ["appInstallationId"]),
      };
    }
  }

  /** Stages the secrets of a new installation before the durable create binds them to it. */
  private async ingestCreateSecrets(
    appCode: string,
    secrets: readonly { readonly name: string; readonly value: string }[] | undefined,
  ): Promise<readonly AppInstallationCreateSecret[] | undefined> {
    if (!secrets || secrets.length === 0) return undefined;
    const manifest = this.$ctx.runtimes.get(appCode)?.definition.manifest;
    const adminWritable = manifest ? adminWritableSecretNames(manifest) : new Set<string>();
    const denied = secrets.find((secret) => !adminWritable.has(secret.name));
    if (denied) {
      throw new AppsUserInputError(`Secret "${denied.name}" is managed by the App`, [
        "input",
        "secrets",
      ]);
    }
    const actorId = this.ingressActorId();
    const ingested = await this.ingest(
      {
        organizationId: this.$ctx.project.organizationId,
        projectId: this.$ctx.project.id,
        appCode,
        installationId: null,
        actorId,
        adminWritable,
      },
      secrets,
      ["input", "secrets"],
    );
    return ingested.map((secret) => ({ ...secret, ingressActorId: actorId }));
  }

  /**
   * Stages write-only platform secrets of an update outside the durable workflow. Only the
   * handles reach its input; App-managed names are rejected before anything is stored.
   */
  private async ingestUpdateSecrets(
    appInstallationId: string,
    secrets: readonly AppInstallationSecretInput[],
  ): Promise<AppInstallationUpdateOperation[]> {
    const installation = await this.$ctx.installations.findById(appInstallationId);
    if (
      !installation ||
      installation.projectId !== this.$ctx.project.id ||
      installation.organizationId !== this.$ctx.project.organizationId
    ) {
      throw new AppsUserInputError("appInstallationId is invalid", ["appInstallationId"]);
    }
    const manifest = this.$ctx.runtimes.get(installation.appCode)?.definition.manifest;
    const adminWritable = manifest ? adminWritableSecretNames(manifest) : new Set<string>();
    const denied = secrets.find((secret) => !adminWritable.has(secret.name));
    if (denied) {
      throw new AppsUserInputError(`Secret "${denied.name}" is managed by the App`, [
        ...denied.fieldPath,
        "name",
      ]);
    }
    const actorId = this.ingressActorId();
    const ingested = await this.ingest(
      {
        organizationId: this.$ctx.project.organizationId,
        projectId: this.$ctx.project.id,
        appCode: installation.appCode,
        installationId: appInstallationId,
        actorId,
        adminWritable,
      },
      secrets,
      ["operations", "secrets"],
    );
    return ingested.map((secret, index) => ({
      type: "SECRET_SET" as const,
      name: secret.name,
      secretHandle: secret.secretHandle,
      fingerprint: secret.fingerprint,
      ingressActorId: actorId,
      fieldPath: secrets[index]!.fieldPath,
    }));
  }

  private async ingest(
    scope: SecretIngressScope,
    secrets: readonly { readonly name: string; readonly value: string }[],
    field: readonly string[],
  ): Promise<readonly IngestedSecret[]> {
    try {
      return await this.$ctx.secrets.ingest(
        scope,
        secrets.map(({ name, value }) => ({ name, value })),
      );
    } catch (error) {
      if (
        error instanceof Error &&
        ["SECRET_INPUT_INVALID", "APP_SECRET_APP_MANAGED"].includes(error.message)
      ) {
        throw new AppsUserInputError("secrets is invalid", [...field]);
      }
      throw error;
    }
  }

  /** The actor an ingress binds its ciphertext to; the durable apply must present the same one. */
  private ingressActorId(): string {
    return this.$ctx.hasUser ? `user:${this.$ctx.user.id}` : `request:${this.$ctx.requestId}`;
  }

  private authorize(operation: AppsAuthorizationOperation): Promise<void> {
    return assertAppsAuthorized(this.authProvider, this.$ctx, operation);
  }

  private decodeInstallationId(globalId: string): string {
    try {
      return this.decodeId(globalId, GlobalIdEntity.AppInstallation);
    } catch {
      throw new AppsUserInputError("appInstallationId is invalid", ["appInstallationId"]);
    }
  }

  private workflowContext() {
    return {
      organizationId: this.$ctx.project.organizationId,
      projectId: this.$ctx.project.id,
      locale: this.$ctx.project.defaultLocale,
      requestId: this.$ctx.requestId,
      userId: this.$ctx.hasUser ? this.$ctx.user.id : undefined,
    };
  }
}

function normalizeSecrets(
  secrets: readonly { readonly name: string; readonly value: string }[] | null | undefined,
): readonly { readonly name: string; readonly value: string }[] | undefined {
  if (!secrets) {
    return undefined;
  }
  const names = new Set<string>();
  return secrets.map((secret) => {
    const name = secret.name.trim();
    if (!name || name.length > 128 || names.has(name)) {
      throw new AppsUserInputError(
        "secrets is invalid: names must be unique and between 1 and 128 characters",
        ["input", "secrets"],
      );
    }
    names.add(name);
    return { name, value: secret.value };
  });
}
