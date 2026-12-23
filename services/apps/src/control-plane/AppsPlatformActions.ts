import { loadAdminExtensionCatalog } from "../admin-extensions/loadAdminExtensionCatalog.js";
import { resolveAdminExtensions } from "../admin-extensions/AdminExtensionCatalog.js";
import {
  isProtectedNotification,
  withProtectedNotification,
} from "../runtime/ProtectedNotification.js";
import { AppCapabilityReadinessSchema } from "@zaytra/app-sdk";
import { z } from "zod";
import { KernelError, ZodSchema } from "@zaytra/service-runtime";
import { Inject, Injectable } from "@nestjs/common";
import { AppsCapabilityErrorCodes, type Apps } from "@zaytra/broker-contracts";
import {
  Action,
  BrokerActions,
  InjectBroker,
  ServiceBroker,
  type BrokerCallContext,
} from "@zaytra/service-runtime";
import { AppInstallationStore } from "./AppInstallationStore.js";
import { AppsRuntimeRouter } from "../runtime/AppsRuntimeRouter.js";
import { AppCapabilityContracts } from "../runtime/AppCapabilityContracts.js";
import {
  capabilityFailure,
  passthroughAppFailure,
  structuredAppFailure,
} from "./capability-error-classification.js";
import type { ResolvedCapabilityRoute } from "./types.js";
import type {
  AppInstallationUpdateOperation,
  AppInstallationUpdateWorkflowResult,
} from "../workflows/app-installation-update/dto/index.js";
import {
  APPS_AGGREGATE_MUTATIONS_QUEUE,
  buildAppInstallationQueuePartitionKey,
} from "../workflows/appInstallationWorkflowQueue.js";

function opsDiscovery(ctx: BrokerCallContext) {
  return (
    !ctx.app &&
    !ctx.eventHandler &&
    !ctx.adminContext &&
    ctx.caller.kind === "action" &&
    ctx.caller.service === "iam"
  );
}

@Injectable()
export class AppsPlatformActions extends BrokerActions {
  constructor(
    @InjectBroker("apps") broker: ServiceBroker,
    @Inject(AppInstallationStore)
    private readonly installations: AppInstallationStore,
    @Inject(AppsRuntimeRouter)
    private readonly router: AppsRuntimeRouter,
    @Inject(AppCapabilityContracts)
    private readonly contracts: AppCapabilityContracts,
  ) {
    super(broker);
  }

  @Action("operatorExtensions", { readOnly: true, allowCaller: opsDiscovery })
  @ZodSchema(z.strictObject({ capabilities: z.array(z.string().min(1)) }))
  async operatorExtensions(input: { capabilities: string[] }, ctx: BrokerCallContext) {
    if (!opsDiscovery(ctx)) {
      throw Error("FORBIDDEN");
    }
    const modules = await resolveAdminExtensions(await loadAdminExtensionCatalog(), {
      scope: "operator",
      capabilities: input.capabilities,
      authorize: async () => false,
      installation: async () => null,
    });
    return modules.map(({ owner, ...descriptor }) => ({ ...descriptor, service: owner.code }));
  }

  @Action("auditCommentTarget", { readOnly: true })
  @ZodSchema(z.strictObject({ id: z.uuid(), projectId: z.uuid(), organizationId: z.uuid() }))
  async auditCommentTarget(
    input: { id: string; projectId: string; organizationId: string },
    context: BrokerCallContext,
  ) {
    if (context.app || context.caller.kind !== "action" || context.caller.service !== "audit") {
      throw new KernelError("FORBIDDEN", "FORBIDDEN");
    }
    const app = await this.installations.findById(input.id);
    return {
      valid:
        !!app &&
        app.projectId === input.projectId &&
        app.organizationId === input.organizationId &&
        app.status !== "UNINSTALLED",
    };
  }

  @Action("getCapabilityReadiness")
  async getCapabilityReadiness(
    input: Apps.GetCapabilityReadinessParams,
    context: BrokerCallContext,
  ): Promise<Apps.CapabilityReadiness> {
    // Platform services ask about installations of the tenant they serve; Apps never ask.
    if (context.app || context.caller.kind !== "action") {
      throw new KernelError("FORBIDDEN", "FORBIDDEN");
    }
    return this.capabilityReadiness(input, false);
  }

  @Action("checkCapabilityReadiness")
  async checkCapabilityReadiness(
    input: Apps.GetCapabilityReadinessParams,
    context: BrokerCallContext,
  ): Promise<Apps.CapabilityReadiness> {
    if (
      context.app ||
      context.caller.service !== "apps" ||
      !context.adminContext ||
      context.adminContext.organizationId !== input.organizationId ||
      context.adminContext.project?.id !== input.projectId
    ) {
      throw new KernelError("FORBIDDEN", "FORBIDDEN");
    }
    return this.capabilityReadiness(input, true, context.adminContext!.user.id);
  }

  private async capabilityReadiness(
    input: Apps.GetCapabilityReadinessParams,
    check: boolean,
    actorId?: string,
  ): Promise<Apps.CapabilityReadiness> {
    const installation = await this.installations.findById(input.installationId);
    if (
      !installation ||
      installation.projectId !== input.projectId ||
      installation.organizationId !== input.organizationId
    ) {
      throw new KernelError("FORBIDDEN", "FORBIDDEN");
    }
    const unavailable = (reasonCode: string): Apps.CapabilityReadiness => ({
      capability: input.capability,
      status: "UNAVAILABLE",
      reasonCode,
      mode: null,
      configurationRevision: installation.manifestHash ?? installation.updatedAt,
      checkedAt: null,
    });
    if (installation.status !== "ACTIVE") {
      return unavailable("APP_INSTALLATION_NOT_ACTIVE");
    }
    const snapshots = await this.installations.listManifestSnapshots(installation.id);
    const accepted = snapshots.find(
      (snapshot) => snapshot.manifestHash === installation.manifestHash,
    );
    if (
      !accepted ||
      (input.capability !== null &&
        !accepted.manifest.capabilities.some((capability) => capability.key === input.capability))
    ) {
      return unavailable("APP_CAPABILITY_NOT_DECLARED");
    }
    const action = check
      ? accepted.manifest.lifecycle.checkReadinessAction
      : accepted.manifest.lifecycle.readinessAction;
    if (!action) {
      return unavailable("APP_READINESS_NOT_DECLARED");
    }
    try {
      if (
        !check &&
        this.broker.getActionMetadata(`apps.${installation.appCode}.${action}`)?.readOnly !== true
      ) {
        return unavailable("APP_READINESS_NOT_READ_ONLY");
      }
      const result = AppCapabilityReadinessSchema.parse(
        await this.router.invoke(
          installation.appCode,
          action,
          { capability: input.capability },
          {
            installationId: installation.id,
            ...(actorId ? { actor: { type: "USER" as const, id: actorId } } : {}),
          },
        ),
      );
      if (result.capability !== input.capability) {
        return unavailable("APP_READINESS_INVALID");
      }
      // Do not expose readiness observed across an installation update or deactivation.
      const current = await this.installations.findById(installation.id);
      if (
        current?.status !== "ACTIVE" ||
        current.manifestHash !== installation.manifestHash ||
        current.updatedAt !== installation.updatedAt
      ) {
        return unavailable("APP_READINESS_CHANGED");
      }
      return result;
    } catch {
      return unavailable("APP_READINESS_UNAVAILABLE");
    }
  }

  @Action("executeCapability")
  async executeCapability(
    params: Apps.ExecuteCapabilityParams,
    context: BrokerCallContext,
  ): Promise<Apps.ExecuteCapabilityResult> {
    if (
      context.caller.kind !== "action" ||
      context.app ||
      !params.projectId?.trim() ||
      !params.capability?.trim() ||
      !params.operation?.trim()
    ) {
      throw new Error("Invalid capability invocation");
    }
    const purpose = params.purpose ?? "ADMISSION";
    // Servicing and configuration calls continue accepted work of one pinned installation; they
    // are granted per operation and never widen what a non-active installation may be asked.
    if (
      purpose !== "ADMISSION" &&
      (!params.installationId ||
        !this.contracts.isServingOperation(params.capability, params.operation, purpose))
    ) {
      throw new Error("Invalid capability invocation");
    }
    let route: ResolvedCapabilityRoute | null;
    try {
      if (!params.installationId) {
        route = await this.installations.resolveCapabilityRoute(
          params.projectId,
          params.capability,
          params.operation,
          params.target ? normalizeTarget(params.target) : undefined,
        );
      } else if (purpose === "ADMISSION") {
        route = await this.installations.resolveActiveProjectCapabilityRouteForInstallation(
          params.projectId,
          params.capability,
          params.operation,
          params.installationId,
        );
      } else {
        route = await this.installations.resolveProjectCapabilityRouteForInstallation(
          params.projectId,
          params.capability,
          params.operation,
          params.installationId,
          purpose,
        );
      }
    } catch (error) {
      throw capabilityFailure(
        AppsCapabilityErrorCodes.routeResolutionFailed,
        {
          source: "PLATFORM",
          effect: "NOT_APPLIED",
          installationId: params.installationId ?? null,
        },
        true,
        error,
      );
    }
    if (!route) {
      throw await this.missingRoute(params);
    }
    let data: unknown;
    try {
      const invoke = () =>
        this.router.invoke(route.appCode, route.targetAction, params.input, {
          installationId: route.installationId,
          servingPurpose: purpose,
          correlationId: params.correlationId,
        });
      if (isProtectedNotification(params.input)) {
        if (
          context.caller.service !== "notifications" ||
          params.capability !== "notifications" ||
          params.operation !== "deliver" ||
          purpose !== "ADMISSION" ||
          params.projectId !== params.input.projectId ||
          route.installationId !== params.installationId
        ) {
          throw new Error("Protected notification admission denied");
        }
        data = await withProtectedNotification(route.installationId, params.input, invoke);
      } else {
        data = await invoke();
      }
    } catch (error) {
      // The capability owner decides whether App errors reach it unchanged or only as a code.
      if (this.contracts.structuredFailures(params.capability)) {
        throw structuredAppFailure(error, route);
      }
      throw passthroughAppFailure(error);
    }
    return {
      capabilityRouteId: route.capabilityRouteId,
      installationId: route.installationId,
      appCode: route.appCode,
      appVersion: route.appVersion,
      routeRevision: route.routeRevision,
      data,
    };
  }

  /**
   * A pinned installation without an active route either never declared the operation (absent
   * capability) or is temporarily not serving it, for example while it is updated or suspended.
   */
  private async missingRoute(params: Apps.ExecuteCapabilityParams) {
    const bound = params.installationId
      ? await this.installations.isCapabilityOperationBound(
          params.projectId,
          params.capability,
          params.operation,
          params.installationId,
        )
      : true;
    return capabilityFailure(
      bound
        ? AppsCapabilityErrorCodes.routeUnavailable
        : AppsCapabilityErrorCodes.operationUndeclared,
      { source: "PLATFORM", effect: "NOT_APPLIED", installationId: params.installationId ?? null },
      bound,
    );
  }

  @Action("listCapabilityRoutes")
  async listCapabilityRoutes(
    params: Apps.ListCapabilityRoutesParams,
    context: BrokerCallContext,
  ): Promise<Apps.ListCapabilityRoutesResult> {
    if (
      context.caller.kind !== "action" ||
      context.app ||
      !params.projectId?.trim() ||
      !params.capability?.trim() ||
      !params.operation?.trim()
    ) {
      throw new Error("Invalid capability route query");
    }
    const purpose = params.purpose ?? "ADMISSION";
    let routes: readonly ResolvedCapabilityRoute[];
    if (purpose === "ADMISSION") {
      routes = await this.installations.listActiveProjectCapabilityRoutes(
        params.projectId,
        params.capability,
        params.operation,
      );
    } else {
      // CONFIGURATION listing answers "is the operation bound" for revalidation, so it lists any
      // declared operation; execution under CONFIGURATION stays limited by the contract.
      if (
        !params.installationId ||
        (purpose === "SERVICING" &&
          !this.contracts.isServingOperation(params.capability, params.operation, purpose))
      ) {
        throw new Error("Invalid capability route query");
      }
      const route = await this.installations.resolveProjectCapabilityRouteForInstallation(
        params.projectId,
        params.capability,
        params.operation,
        params.installationId,
        purpose,
      );
      routes = route ? [route] : [];
    }
    return {
      routes: routes.map(
        ({ capabilityRouteId, installationId, appCode, appVersion, routeRevision }) => ({
          capabilityRouteId,
          installationId,
          appCode,
          appVersion,
          routeRevision,
        }),
      ),
    };
  }

  @Action("assignCapability")
  async assignCapability(
    params: Apps.AssignCapabilityParams,
    context: BrokerCallContext,
  ): Promise<Apps.AssignCapabilityResult> {
    assertPlatformCaller(context);
    const target = normalizeTarget(params.target);
    const operation: AppInstallationUpdateOperation = {
      type: "CAPABILITY_ASSIGN",
      capability: required(params.capability, "capability"),
      target,
      precedence: normalizePrecedence(params.precedence),
      fieldPath: ["operations", "capabilityAssignments"],
    };
    const result = await this.runCapabilityUpdate(params, context, operation);
    return { assignmentIds: [...(result.operationResults[0]?.assignmentIds ?? [])] };
  }

  @Action("unassignCapability")
  async unassignCapability(
    params: Apps.UnassignCapabilityParams,
    context: BrokerCallContext,
  ): Promise<Apps.UnassignCapabilityResult> {
    assertPlatformCaller(context);
    const operation: AppInstallationUpdateOperation = {
      type: "CAPABILITY_UNASSIGN",
      capability: required(params.capability, "capability"),
      target: normalizeTarget(params.target),
      fieldPath: ["operations", "capabilityAssignments"],
    };
    const result = await this.runCapabilityUpdate(params, context, operation);
    return { removed: result.operationResults[0]?.removed ?? 0 };
  }

  private async runCapabilityUpdate(
    params: Apps.AssignCapabilityParams | Apps.UnassignCapabilityParams,
    context: BrokerCallContext,
    operation: AppInstallationUpdateOperation,
  ): Promise<AppInstallationUpdateWorkflowResult> {
    const organizationId = required(params.organizationId, "organizationId");
    const projectId = required(params.projectId, "projectId");
    const appInstallationId = required(params.installationId, "installationId");
    const requestId = required(params.requestId, "requestId");
    const locale = required(params.locale, "locale");
    const adminContext = context.adminContext;
    if (!Number.isFinite(params.requestTimestamp)) {
      throw new Error("requestTimestamp is required");
    }
    if (
      !adminContext ||
      adminContext.organizationId !== organizationId ||
      adminContext.project?.id !== projectId
    ) {
      throw new Error("Capability assignment Admin context does not match its tenant");
    }
    const workflowInput = {
      appInstallationId,
      operations: [operation] as const,
      context: {
        organizationId,
        projectId,
        locale,
        requestId,
        userId: adminContext.user.id,
      },
    };
    const result = await this.broker.runWorkflow<AppInstallationUpdateWorkflowResult>(
      "apps.appInstallationUpdate",
      workflowInput,
      {
        source: "time-window",
        organizationId,
        resourceId: appInstallationId,
        operation: "appInstallationUpdate",
        content: workflowInput.operations,
        requestTimestamp: params.requestTimestamp,
        windowMs: 5_000,
      },
      {
        adminContext,
        queueName: APPS_AGGREGATE_MUTATIONS_QUEUE,
        enqueueOptions: {
          queuePartitionKey: buildAppInstallationQueuePartitionKey({
            projectId,
            appInstallationId,
          }),
        },
      },
    );
    const first = result.operationResults[0];
    if (!first?.applied) {
      throw new Error(first?.errors[0]?.message ?? "Capability assignment was not applied");
    }
    return result;
  }
}

function assertPlatformCaller(context: BrokerCallContext): void {
  if (context.caller.kind !== "action" || context.app || !context.adminContext) {
    throw new Error("Capability assignments require an authorized platform caller");
  }
}

function normalizePrecedence(value: number | undefined): number {
  const precedence = value ?? 0;
  if (!Number.isSafeInteger(precedence)) {
    throw new Error("precedence must be a safe integer");
  }
  return precedence;
}

function normalizeTarget(target: Apps.CapabilityTarget) {
  return {
    aggregate: required(target?.aggregate, "target.aggregate"),
    aggregateId: required(target?.aggregateId, "target.aggregateId"),
    domain: required(target?.domain, "target.domain"),
  };
}

function required(value: string | undefined, field: string): string {
  const normalized = value?.trim();
  if (!normalized) {
    throw new Error(`${field} is required`);
  }
  return normalized;
}
