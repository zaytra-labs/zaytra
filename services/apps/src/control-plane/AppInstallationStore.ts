import { AppInstallationReceiverTokenStore } from "./AppInstallationReceiverTokenStore.js";
import { createHash } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import type {
  AppInstallationStatus,
  AppLifecycleOperationType,
  AppManifest,
  AppServingPurpose,
} from "@zaytra/app-sdk";
import type { CacheableOptions } from "@zaytra/cache";
import { Transactional } from "@zaytra/service-runtime";
import { sql } from "drizzle-orm";
import type { AppCapabilityBindingRecord } from "../repositories/capability/AppCapabilityRepository.js";
import type { AppManifestSnapshotRecord } from "../repositories/manifest/AppManifestSnapshotRepository.js";
import { Repository } from "../repositories/Repository.js";
import type {
  AppInstallationRecord,
  AppLifecycleOperationRecord,
  AppManifestSnapshot,
  CapabilityRouteTarget,
  ResolvedCapabilityRoute,
} from "./types.js";
import { snapshotManifest } from "./manifest.js";
import {
  installationContextById,
  installationContextByProjectApp,
  readInstallationContext,
  toInstallationContextRecord,
  type AppInstallationContextRecord,
} from "../cache/installationContextCache.js";

export interface ActorInput {
  readonly type: "USER" | "SERVICE" | "SYSTEM";
  readonly id?: string;
}

export interface BeginInstallInput {
  readonly appCode: string;
  readonly organizationId: string;
  readonly projectId: string;
  readonly targetVersion: string;
  readonly configuration: Readonly<Record<string, unknown>>;
  readonly grantedScopes: readonly string[];
  readonly snapshot: AppManifestSnapshot;
  readonly installedByUserId?: string;
  readonly idempotencyKey: string;
  readonly actor: ActorInput;
  readonly correlationId?: string;
}

export interface BeginExistingOperationInput {
  readonly installationId: string;
  readonly projectId: string;
  readonly type: Exclude<AppLifecycleOperationType, "INSTALL">;
  readonly expectedStatuses: readonly AppInstallationStatus[];
  readonly transitionStatus: AppInstallationStatus;
  readonly targetVersion: string;
  readonly idempotencyKey: string;
  readonly actor: ActorInput;
  readonly correlationId?: string;
  readonly configuration?: Readonly<Record<string, unknown>>;
  readonly grantedScopes?: readonly string[];
  readonly snapshot?: AppManifestSnapshot;
}

export interface BegunLifecycleOperation {
  readonly installation: AppInstallationRecord;
  readonly operation: AppLifecycleOperationRecord;
  readonly duplicate: boolean;
}

export class AppInstallationCommandError extends Error {
  constructor(
    message: string,
    readonly code: "ALREADY_EXISTS" | "INVALID_STATE" | "NOT_FOUND",
  ) {
    super(message);
    this.name = "AppInstallationCommandError";
  }
}

@Injectable()
export class AppInstallationStore {
  protected readonly txManager: Repository["txManager"];

  constructor(
    @Inject(Repository)
    private readonly repository: Repository,
    @Inject(AppInstallationReceiverTokenStore)
    private readonly receiverTokens: AppInstallationReceiverTokenStore,
  ) {
    this.txManager = repository.txManager;
  }

  @Transactional()
  async beginInstall(input: BeginInstallInput): Promise<BegunLifecycleOperation> {
    await this.repository.installation.lockInstallSlot(input.projectId, input.appCode);
    const current = await this.repository.installation.findNonTerminalByProjectAndAppForUpdate(
      input.projectId,
      input.appCode,
    );
    if (current) {
      const duplicate = await this.repository.lifecycleOperation.findByIdempotency(
        current.id,
        input.idempotencyKey,
      );
      if (duplicate) {
        assertDuplicateMatches(duplicate, "INSTALL", input.targetVersion);
        return {
          installation: current,
          operation: duplicate,
          duplicate: true,
        };
      }
      throw new AppInstallationCommandError(
        `App "${input.appCode}" already has a non-terminal installation for this project`,
        "ALREADY_EXISTS",
      );
    }

    const installation = await this.repository.installation.create({
      appCode: input.appCode,
      organizationId: input.organizationId,
      projectId: input.projectId,
      status: "INSTALLING",
      targetVersion: input.targetVersion,
      configuration: input.configuration,
      installedByUserId: input.installedByUserId,
    });
    await this.repository.scope.replace(installation.id, input.grantedScopes);
    await this.repository.manifestSnapshot.save(installation.id, input.snapshot);
    const operation = await this.createOperation({
      installationId: installation.id,
      type: "INSTALL",
      targetVersion: input.targetVersion,
      previousInstallationStatus: "PENDING_CONSENT",
      idempotencyKey: input.idempotencyKey,
      actor: input.actor,
      correlationId: input.correlationId,
    });
    return { installation, operation, duplicate: false };
  }

  @Transactional()
  async beginExistingOperation(
    input: BeginExistingOperationInput,
  ): Promise<BegunLifecycleOperation> {
    const installation = await this.repository.installation.lockByIdAndProject(
      input.installationId,
      input.projectId,
    );
    if (!installation) {
      throw new AppInstallationCommandError(
        `App installation "${input.installationId}" not found`,
        "NOT_FOUND",
      );
    }

    const duplicate = await this.repository.lifecycleOperation.findByIdempotency(
      input.installationId,
      input.idempotencyKey,
    );
    if (duplicate) {
      assertDuplicateMatches(duplicate, input.type, input.targetVersion);
      return { installation, operation: duplicate, duplicate: true };
    }
    if (!input.expectedStatuses.includes(installation.status)) {
      throw new AppInstallationCommandError(
        `Cannot ${input.type.toLowerCase()} App installation "${input.installationId}" from status "${installation.status}"`,
        "INVALID_STATE",
      );
    }
    let previousStatus = installation.status;
    if (input.type === "UPDATE" && installation.status === "UPDATE_FAILED") {
      previousStatus =
        (await this.repository.lifecycleOperation.findLatestFailedUpdatePreviousStatus(
          input.installationId,
        )) ?? previousStatus;
    }

    const updated = await this.repository.installation.update(input.installationId, {
      status: input.transitionStatus,
      targetVersion: input.targetVersion,
      lastErrorCode: null,
      lastErrorMessage: null,
      ...(input.configuration === undefined
        ? {}
        : {
            configuration: input.configuration,
          }),
    });
    if (!updated) {
      throw new Error(
        `App installation "${input.installationId}" disappeared during lifecycle transition`,
      );
    }

    if (input.grantedScopes) {
      await this.repository.scope.replace(input.installationId, input.grantedScopes);
    }
    if (input.snapshot) {
      await this.repository.manifestSnapshot.save(input.installationId, input.snapshot);
    }
    const operation = await this.createOperation({
      installationId: input.installationId,
      type: input.type,
      targetVersion: input.targetVersion,
      previousInstallationStatus: previousStatus,
      idempotencyKey: input.idempotencyKey,
      actor: input.actor,
      correlationId: input.correlationId,
    });

    // Bindings stay enabled while SUSPENDING/UNINSTALLING: accepted work is still serviced until
    // the stop protocol proves there are no obligations. New work is closed by the status
    // (ADMISSION needs ACTIVE) and by the admission gates of the capability owners.
    return { installation: updated, operation, duplicate: false };
  }

  findById(id: string): Promise<AppInstallationRecord | null> {
    return this.repository.installation.findById(id);
  }

  findByIdAndProject(id: string, projectId: string): Promise<AppInstallationRecord | null> {
    return this.repository.installation.findByIdAndProject(id, projectId);
  }

  findNonTerminalByProjectAndApp(
    projectId: string,
    appCode: string,
  ): Promise<AppInstallationRecord | null> {
    return this.repository.installation.findNonTerminalByProjectAndApp(projectId, appCode);
  }

  /** Installation and its granted scopes for an execution context; cached per installation. */
  findContextById(
    id: string,
    options?: CacheableOptions,
  ): Promise<AppInstallationContextRecord | null> {
    return readInstallationContext(
      installationContextById,
      id,
      async () => {
        const installation = await this.repository.installation.findById(id);
        return installation ? this.withGrantedScopes(installation) : null;
      },
      { ...options, inTransaction: this.txManager.isInTransaction() },
    );
  }

  /** Non-terminal installation of an App in a project for an execution context; cached. */
  findContextByProjectAndApp(
    projectId: string,
    appCode: string,
    options?: CacheableOptions,
  ): Promise<AppInstallationContextRecord | null> {
    return readInstallationContext(
      installationContextByProjectApp,
      { projectId, appCode },
      async () => {
        const installation = await this.repository.installation.findNonTerminalByProjectAndApp(
          projectId,
          appCode,
        );
        return installation ? this.withGrantedScopes(installation) : null;
      },
      { ...options, inTransaction: this.txManager.isInTransaction() },
    );
  }

  private async withGrantedScopes(
    installation: AppInstallationRecord,
  ): Promise<AppInstallationContextRecord> {
    return toInstallationContextRecord(
      installation,
      await this.repository.scope.listGranted(installation.id),
    );
  }

  findOperationById(id: string): Promise<AppLifecycleOperationRecord | null> {
    return this.repository.lifecycleOperation.findById(id);
  }

  listGrantedScopes(installationId: string): Promise<readonly string[]> {
    return this.repository.scope.listGranted(installationId);
  }

  listByProject(
    projectId: string,
    statuses?: readonly AppInstallationStatus[],
  ): Promise<AppInstallationRecord[]> {
    return this.repository.installation.listByProject(projectId, statuses);
  }

  listByOrganization(
    organizationId: string,
    statuses?: readonly AppInstallationStatus[],
  ): Promise<AppInstallationRecord[]> {
    return this.repository.installation.listByOrganization(organizationId, statuses);
  }

  listOperations(installationId: string): Promise<AppLifecycleOperationRecord[]> {
    return this.repository.lifecycleOperation.listByInstallation(installationId);
  }

  listManifestSnapshots(installationId: string): Promise<AppManifestSnapshotRecord[]> {
    return this.repository.manifestSnapshot.listByInstallation(installationId);
  }

  listCapabilityBindings(installationId: string): Promise<AppCapabilityBindingRecord[]> {
    return this.repository.capability.listByInstallation(installationId);
  }

  @Transactional()
  async markOperationRunning(operationId: string): Promise<void> {
    if (await this.repository.lifecycleOperation.markRunning(operationId)) {
      return;
    }
    const current = await this.repository.lifecycleOperation.findById(operationId);
    if (current?.status !== "RUNNING") {
      throw new Error(`Lifecycle operation "${operationId}" is not pending or running`);
    }
  }

  @Transactional()
  async completeOperation(
    operationId: string,
    manifest: AppManifest,
  ): Promise<AppInstallationRecord> {
    const operation = await this.repository.lifecycleOperation.lockById(operationId);
    if (!operation) {
      throw new Error(`Lifecycle operation "${operationId}" not found`);
    }
    const installation = await this.repository.installation.findById(operation.installationId);
    if (!installation) {
      throw new Error(`App installation "${operation.installationId}" not found`);
    }
    if (operation.status === "SUCCEEDED") {
      return installation;
    }

    let nextStatus: AppInstallationStatus;
    const update: Parameters<Repository["installation"]["update"]>[1] = {
      targetVersion: null,
      lastErrorCode: null,
      lastErrorMessage: null,
    };
    switch (operation.type) {
      case "INSTALL":
        nextStatus = "ACTIVE";
        update.installedVersion = operation.targetVersion;
        update.manifestHash = snapshotManifest(manifest).hash;
        update.installedAt = new Date().toISOString();
        update.healthStatus = "HEALTHY";
        await this.repository.capability.sync(installation, manifest);
        break;
      case "UPDATE":
        nextStatus = operation.previousInstallationStatus === "SUSPENDED" ? "SUSPENDED" : "ACTIVE";
        update.installedVersion = operation.targetVersion;
        update.manifestHash = snapshotManifest(manifest).hash;
        await this.repository.capability.sync(installation, manifest);
        if (nextStatus === "SUSPENDED") {
          await this.repository.capability.setEnabled(installation.id, false);
        }
        break;
      case "SUSPEND":
        nextStatus = "SUSPENDED";
        update.suspendedAt = new Date().toISOString();
        await this.repository.capability.setEnabled(installation.id, false);
        break;
      case "RESUME":
        nextStatus = "ACTIVE";
        update.suspendedAt = null;
        await this.repository.capability.setEnabled(installation.id, true);
        break;
      case "UNINSTALL":
        nextStatus = "UNINSTALLED";
        update.uninstalledAt = new Date().toISOString();
        update.healthStatus = "UNKNOWN";
        update.configuration = {};
        update.installedByUserId = null;
        await this.repository.db.execute(sql`
          DELETE FROM apps.app_installation_schedules
          WHERE installation_id = ${installation.id}::uuid
        `);
        await this.repository.capability.deleteByInstallation(installation.id);
        await this.repository.scope.revokeAll(installation.id);
        await this.repository.secret.deleteAll(installation.id);
        break;
    }
    if (operation.type === "UNINSTALL" || !manifest.http.public) {
      await this.receiverTokens.revoke(installation.id);
      await this.receiverTokens.purge(installation.id);
    } else if (["INSTALL", "UPDATE", "RESUME"].includes(operation.type)) {
      await this.receiverTokens.issue(installation.id);
    }
    update.status = nextStatus;

    const completed = await this.repository.installation.update(installation.id, update);
    if (!completed) {
      throw new Error(
        `App installation "${installation.id}" disappeared while completing operation`,
      );
    }
    await this.repository.lifecycleOperation.markSucceeded(operationId);
    return completed;
  }

  @Transactional()
  async failOperation(operationId: string, error: unknown): Promise<void> {
    const operation = await this.repository.lifecycleOperation.lockById(operationId);
    if (!operation || operation.status === "SUCCEEDED") {
      return;
    }
    const normalized = normalizeError(error);
    // A stop or update refused by the obligations guard changed nothing: the installation returns
    // to the state it served from, with the refusal reason, instead of a failed transition.
    const refused =
      normalized.code === APP_LIFECYCLE_OBLIGATIONS_OPEN ||
      normalized.code === APP_LIFECYCLE_GUARD_UNAVAILABLE;
    const failureStatus: AppInstallationStatus =
      refused && operation.type !== "INSTALL"
        ? (operation.previousInstallationStatus ?? "ACTIVE")
        : operation.type === "INSTALL"
          ? "INSTALL_FAILED"
          : operation.type === "UPDATE"
            ? "UPDATE_FAILED"
            : operation.type === "UNINSTALL"
              ? "UNINSTALL_FAILED"
              : operation.previousInstallationStatus === "SUSPENDED"
                ? "SUSPENDED"
                : "ACTIVE";

    await this.repository.installation.update(operation.installationId, {
      status: failureStatus,
      lastErrorCode: normalized.code,
      lastErrorMessage: normalized.message,
      targetVersion: null,
      healthStatus: refused ? "HEALTHY" : "UNHEALTHY",
    });
    await this.repository.lifecycleOperation.markFailed(operationId, normalized);
    if (operation.type === "SUSPEND" || operation.type === "RESUME") {
      await this.repository.capability.setEnabled(
        operation.installationId,
        failureStatus === "ACTIVE",
      );
    }
  }

  resolveCapabilityRoute(
    projectId: string,
    capability: string,
    operation: string,
    target?: CapabilityRouteTarget,
  ): Promise<ResolvedCapabilityRoute | null> {
    return this.repository.capability.resolveRoute(projectId, capability, operation, target);
  }

  listActiveProjectCapabilityRoutes(
    projectId: string,
    capability: string,
    operation: string,
  ): Promise<ResolvedCapabilityRoute[]> {
    return this.repository.capability.listActiveProjectRoutes(projectId, capability, operation);
  }

  resolveProjectCapabilityRouteForInstallation(
    projectId: string,
    capability: string,
    operation: string,
    installationId: string,
    purpose: AppServingPurpose,
  ): Promise<ResolvedCapabilityRoute | null> {
    return this.repository.capability.resolveProjectRouteForInstallation(
      projectId,
      capability,
      operation,
      installationId,
      purpose,
    );
  }

  resolveActiveProjectCapabilityRouteForInstallation(
    projectId: string,
    capability: string,
    operation: string,
    installationId: string,
  ): Promise<ResolvedCapabilityRoute | null> {
    return this.repository.capability.resolveActiveProjectRouteForInstallation(
      projectId,
      capability,
      operation,
      installationId,
    );
  }

  isCapabilityOperationBound(
    projectId: string,
    capability: string,
    operation: string,
    installationId: string,
  ): Promise<boolean> {
    return this.repository.capability.isOperationBound(
      projectId,
      capability,
      operation,
      installationId,
    );
  }

  private createOperation(input: {
    readonly installationId: string;
    readonly type: AppLifecycleOperationType;
    readonly targetVersion: string;
    readonly previousInstallationStatus: AppInstallationStatus;
    readonly idempotencyKey: string;
    readonly actor: ActorInput;
    readonly correlationId?: string;
  }): Promise<AppLifecycleOperationRecord> {
    return this.repository.lifecycleOperation.create({
      installationId: input.installationId,
      type: input.type,
      targetVersion: input.targetVersion,
      previousInstallationStatus: input.previousInstallationStatus,
      idempotencyKey: input.idempotencyKey,
      workflowId: lifecycleWorkflowId(
        input.installationId,
        input.type,
        input.targetVersion,
        input.idempotencyKey,
      ),
      actorType: input.actor.type,
      actorId: input.actor.id,
      correlationId: input.correlationId,
    });
  }
}

/** Error name of a lifecycle command refused because obligations still bind the installation. */
export const APP_LIFECYCLE_OBLIGATIONS_OPEN = "APP_LIFECYCLE_OBLIGATIONS_OPEN";
/** The obligations guard could not run (owner unavailable); the command changed nothing. */
export const APP_LIFECYCLE_GUARD_UNAVAILABLE = "APP_LIFECYCLE_GUARD_UNAVAILABLE";

export class AppLifecycleGuardUnavailableError extends Error {
  constructor(cause: unknown) {
    super("Failed to check capability obligations; retry the command later.", { cause });
    this.name = APP_LIFECYCLE_GUARD_UNAVAILABLE;
  }
}

/**
 * Refusal of a stop, uninstall or update while a capability owner still reports obligations. The
 * message is a safe list of blocker reasons and counts; it never names resources or people.
 */
export class AppLifecycleObligationsError extends Error {
  constructor(reasons: readonly string[]) {
    super(`There are unfinished obligations: ${reasons.join(", ")}`);
    this.name = APP_LIFECYCLE_OBLIGATIONS_OPEN;
  }
}

function lifecycleWorkflowId(
  installationId: string,
  operation: AppLifecycleOperationType,
  targetVersion: string,
  idempotencyKey: string,
): string {
  const requestHash = createHash("sha256").update(idempotencyKey).digest("hex").slice(0, 16);
  return `apps:lifecycle:${installationId}:${operation}:${targetVersion}:${requestHash}`;
}

function assertDuplicateMatches(
  operation: AppLifecycleOperationRecord,
  expectedType: AppLifecycleOperationType,
  expectedTargetVersion: string,
): void {
  if (operation.type !== expectedType || operation.targetVersion !== expectedTargetVersion) {
    throw new Error(
      `App lifecycle idempotency key is already used for ${operation.type}:${operation.targetVersion}`,
    );
  }
}

function normalizeError(error: unknown): {
  readonly code: string;
  readonly message: string;
} {
  if (error instanceof Error) {
    return {
      code: error.name || "APP_LIFECYCLE_ERROR",
      message: error.message,
    };
  }
  return {
    code: "APP_LIFECYCLE_ERROR",
    message: String(error),
  };
}
