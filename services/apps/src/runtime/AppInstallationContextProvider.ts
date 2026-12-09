import { Inject, Injectable } from "@nestjs/common";
import type {
  ActiveAppContextResolutionReference,
  AppContextResolutionReference,
  AppExecutionContext,
  AppInstallationContextProvider,
  AppInstallationStatus,
} from "@zaytra/app-sdk";
import type { GetCurrentProjectResult } from "@zaytra/request-context";
import { InjectBroker, type ServiceBroker } from "@zaytra/service-runtime";
import { AppInstallationStore } from "../control-plane/AppInstallationStore.js";
import type { AppInstallationContextRecord } from "../cache/installationContextCache.js";
import { servingStatuses } from "./AppServingPolicy.js";

export const APP_INSTALLATION_CONTEXT_PROVIDER = Symbol("APP_INSTALLATION_CONTEXT_PROVIDER");

/**
 * The installation is absent, belongs to another App or does not serve this kind of work. Any
 * other error while resolving a context is infrastructure trouble (database, broker) and must not
 * be reported as a missing installation.
 */
export class AppInstallationUnavailableError extends Error {
  constructor(readonly code: "APP_INSTALLATION_NOT_FOUND" | "APP_INSTALLATION_NOT_SERVING") {
    super(code);
    this.name = "AppInstallationUnavailableError";
  }
}

/**
 * Statuses in which an already accepted App workflow keeps running. New work is admitted only for
 * ACTIVE installations; a workflow accepted earlier must still finish while the installation is
 * being updated or suspended.
 */
const DURABLE_CONTINUATION_STATUSES: readonly AppInstallationStatus[] = [
  "ACTIVE",
  "UPDATING",
  "UPDATE_FAILED",
  "SUSPENDING",
  "SUSPENDED",
  "RESUMING",
];

export interface PlatformAppInstallationContextProvider extends AppInstallationContextProvider {
  resolveDurable(
    reference: Readonly<AppContextResolutionReference>,
  ): Promise<Readonly<AppExecutionContext>>;
}

@Injectable()
export class DatabaseAppInstallationContextProvider implements PlatformAppInstallationContextProvider {
  constructor(
    @Inject(AppInstallationStore)
    private readonly installations: AppInstallationStore,
    @InjectBroker("apps") private readonly broker: ServiceBroker,
  ) {}

  /** Statuses follow the serving purpose: ADMISSION (default) needs ACTIVE. */
  async resolve(
    reference: Readonly<AppContextResolutionReference>,
  ): Promise<Readonly<AppExecutionContext>> {
    return this.createContext(
      await this.findInstallation(reference),
      reference,
      servingStatuses(reference.servingPurpose),
    );
  }

  async resolveDurable(
    reference: Readonly<AppContextResolutionReference>,
  ): Promise<Readonly<AppExecutionContext>> {
    return this.createContext(
      await this.findInstallation(reference),
      reference,
      DURABLE_CONTINUATION_STATUSES,
    );
  }

  async resolveActiveById(
    reference: Readonly<AppContextResolutionReference>,
  ): Promise<Readonly<AppExecutionContext>> {
    return this.resolve({ ...reference, servingPurpose: "ADMISSION" });
  }

  /**
   * Public HTTP traffic of an installation (provider callbacks, launch pages of accepted work)
   * is servicing: it keeps working while the installation is updated or a stop protocol runs.
   */
  async resolveServingById(
    reference: Readonly<AppContextResolutionReference>,
  ): Promise<Readonly<AppExecutionContext>> {
    return this.resolve({ ...reference, servingPurpose: "SERVICING" });
  }

  async resolveActive(
    reference: Readonly<ActiveAppContextResolutionReference>,
  ): Promise<Readonly<AppExecutionContext>> {
    const projectResult = await this.broker.call<GetCurrentProjectResult, { name: string }>(
      "project.getCurrentProject",
      { name: reference.projectName },
    );
    const project = projectResult?.project;
    if (!project) {
      throw new Error(`Project "${reference.projectName}" not found`);
    }

    const installation = await this.installations.findContextByProjectAndApp(
      project.id,
      reference.appCode,
      liveForOperation(reference),
    );
    if (!installation || installation.status !== "ACTIVE") {
      throw new Error(`Active App installation for "${reference.appCode}" was not found`);
    }
    if (installation.organizationId !== project.organizationId) {
      throw new Error("App installation organization mismatch");
    }

    const context = await this.createContext(installation, reference, ["ACTIVE"]);
    return Object.freeze({ ...context, locale: project.defaultLocale });
  }

  private async findInstallation(
    reference: Readonly<AppContextResolutionReference>,
  ): Promise<AppInstallationContextRecord> {
    const installation = await this.installations.findContextById(
      reference.installationId,
      liveForOperation(reference),
    );
    if (!installation || installation.appCode !== reference.appCode) {
      throw new AppInstallationUnavailableError("APP_INSTALLATION_NOT_FOUND");
    }
    return installation;
  }

  private async createContext(
    installation: AppInstallationContextRecord,
    reference: Readonly<AppContextResolutionReference | ActiveAppContextResolutionReference>,
    allowedStatuses: readonly AppInstallationStatus[],
  ): Promise<Readonly<AppExecutionContext>> {
    let actor: AppExecutionContext["actor"] = { type: "SYSTEM" };
    let correlationId: string | undefined;
    const operationId = "operationId" in reference ? reference.operationId : undefined;
    if (operationId) {
      const operation = await this.installations.findOperationById(operationId);
      if (
        !operation ||
        operation.installationId !== installation.id ||
        (operation.status !== "PENDING" && operation.status !== "RUNNING")
      ) {
        throw new Error(`App lifecycle operation "${operationId}" is not active`);
      }
      const allowedStatuses = operationAllowedStatuses(operation.type);
      if (!allowedStatuses.includes(installation.status)) {
        throw new Error(
          `App installation status "${installation.status}" does not allow ${operation.type}`,
        );
      }
      actor = {
        type: operation.actorType,
        ...(operation.actorId ? { id: operation.actorId } : {}),
      };
      correlationId = operation.correlationId ?? undefined;
    } else if (!allowedStatuses.includes(installation.status)) {
      throw new AppInstallationUnavailableError("APP_INSTALLATION_NOT_SERVING");
    }

    // A lifecycle operation runs against the version it installs; any other work runs against the
    // version the installation has accepted, independent of the deployed App code.
    const appVersion = operationId
      ? (installation.targetVersion ?? installation.installedVersion)
      : installation.installedVersion;
    if (!appVersion) {
      throw new Error(`App installation "${installation.id}" has no accepted version`);
    }

    const grantedScopes = installation.grantedScopes;
    return Object.freeze({
      appCode: installation.appCode,
      installationId: installation.id,
      organizationId: installation.organizationId,
      projectId: installation.projectId,
      appVersion,
      grantedScopes,
      operationId,
      actor,
      correlationId,
    });
  }
}

/** Lifecycle operations are rare and need the current status: they always read the database. */
function liveForOperation(
  reference: Readonly<AppContextResolutionReference | ActiveAppContextResolutionReference>,
): { readonly cache?: "no-store" } {
  return "operationId" in reference && reference.operationId ? { cache: "no-store" } : {};
}

function operationAllowedStatuses(
  type: "INSTALL" | "UPDATE" | "SUSPEND" | "RESUME" | "UNINSTALL",
): readonly AppInstallationStatus[] {
  switch (type) {
    case "INSTALL":
      return ["INSTALLING", "INSTALL_FAILED"];
    case "UPDATE":
      return ["UPDATING", "UPDATE_FAILED"];
    case "SUSPEND":
      return ["SUSPENDING"];
    case "RESUME":
      return ["RESUMING"];
    case "UNINSTALL":
      return ["UNINSTALLING", "UNINSTALL_FAILED"];
  }
}
