import { AppInstallationReceiverTokenStore } from "../../control-plane/AppInstallationReceiverTokenStore.js";
import { Inject, Injectable } from "@nestjs/common";
import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import {
  BrokerWorkflows,
  ChildWorkflowStep,
  DBOS,
  eventWorkflowContext,
  InjectBroker,
  Policy,
  ServiceBroker,
  SideEffectStep,
  Workflow,
  WorkflowStep,
} from "@zaytra/service-runtime";
import { emitPlatformEvent } from "@zaytra/service-runtime/platform";
import type {
  AppCapabilityAdmissionCloseParams,
  AppCapabilityAdmissionCloseResult,
  AppCapabilityAdmissionReason,
  AppCapabilityAdmissionReopenParams,
} from "@zaytra/app-sdk";
import {
  AppLifecycleGuardUnavailableError,
  AppLifecycleObligationsError,
} from "../../control-plane/AppInstallationStore.js";
import { AppsWorkflowKernel } from "../AppsWorkflowKernel.js";
import { TransactionalStep } from "../AppsTransactionalStep.js";
import {
  AppInstallationLifecyclePrepareScript,
  AppInstallationLifecycleStateScript,
} from "./scripts/index.js";
import type {
  AppInstallationLifecycleWorkflowInput,
  AppInstallationLifecycleWorkflowResult,
  PreparedAppLifecycleInvocation,
} from "./dto/index.js";

@Injectable()
export class AppInstallationLifecycleWorkflow extends BrokerWorkflows<
  AppInstallationLifecycleWorkflowInput,
  AppInstallationLifecycleWorkflowResult
> {
  constructor(
    @InjectBroker("apps") broker: ServiceBroker,
    @Inject(AppsWorkflowKernel) private readonly kernel: AppsWorkflowKernel,
    @Inject(AppInstallationReceiverTokenStore)
    private readonly tokens: AppInstallationReceiverTokenStore,
  ) {
    super(broker);
  }

  get transactionKernel(): AppsWorkflowKernel {
    return this.kernel;
  }

  @Workflow("appInstallationLifecycle")
  @Policy<AppInstallationLifecycleWorkflowInput>({
    resource: "project.apps",
    action: (_self, input) => (input.operationType === "UNINSTALL" ? "admin" : "write"),
    organizationId: (_self, input) => input.organizationId,
    domain: (_self, input) => `project:${input.projectId}`,
  })
  async run(
    input: AppInstallationLifecycleWorkflowInput,
  ): Promise<AppInstallationLifecycleWorkflowResult> {
    await this.markRunning(input);
    let result: AppInstallationLifecycleWorkflowResult;
    const scope = await this.stopProtocolScope(input);
    const owned: AdmissionGate[] = [];
    try {
      for (const gate of scope.closing) {
        // A guard that cannot run is a refusal, not a failed transition: a failed UNINSTALL would
        // leave accepted work without servicing.
        const closed = await this.closeAdmission(input, gate, scope.reason).catch(
          (error: unknown) => {
            throw new AppLifecycleGuardUnavailableError(error);
          },
        );
        if (closed.closedByRequest) {
          owned.push(gate);
        }
        const blocking =
          input.operationType === "UPDATE"
            ? closed.requiredOperations.filter((operation) =>
                gate.removedOperations.includes(operation),
              )
            : closed.blockers.map((blocker) => `${blocker.reason}=${blocker.count}`);
        if (blocking.length) {
          throw new AppLifecycleObligationsError(
            blocking.map((reason) => `${gate.capability}:${reason}`),
          );
        }
      }
      const invocation = await this.prepare(input);
      if (invocation.kind === "WORKFLOW") {
        await this.runPreparedWorkflow(invocation);
      }
      if (invocation.kind === "ACTION") {
        await this.invokePreparedAction(invocation);
      }
      result = await this.complete(input);
    } catch (error) {
      await this.fail(input, error);
      // The command's fate is settled (refused or failed), so the gate it closed is released; the
      // installation status keeps new work closed wherever it is not ACTIVE.
      // Reopen is a no-op unless this request holds the gate, so it also covers a close whose
      // answer was lost.
      for (const gate of scope.closing) {
        await this.reopenAdmission(input, gate, input.operationId);
      }
      throw error;
    }
    if (input.operationType === "UPDATE") {
      for (const gate of owned) {
        await this.reopenAdmission(input, gate, input.operationId);
      }
    }
    if (input.operationType === "RESUME" && scope.gated.length) {
      const suspension = await this.suspensionRequest(input);
      if (suspension) {
        for (const gate of scope.gated) {
          await this.reopenAdmission(input, gate, suspension);
        }
      }
    }
    if (result.status === "ACTIVE") {
      await this.notifyEndpoint(input);
      if (input.operationType === "INSTALL") {
        await this.emitInitialSecrets(input);
      }
    }
    return result;
  }

  @WorkflowStep() private async initialSecrets(input: AppInstallationLifecycleWorkflowInput) {
    const installation = await this.kernel.repository.installation.findById(input.installationId);
    const secretNames = await this.kernel.repository.secret.listActiveNames(input.installationId);
    return installation && secretNames.length
      ? {
          installationId: installation.id,
          appCode: installation.appCode,
          organizationId: input.organizationId,
          projectId: input.projectId,
          operationId: input.operationId,
          secretNames,
        }
      : null;
  }
  private async emitInitialSecrets(input: AppInstallationLifecycleWorkflowInput) {
    const payload = await this.initialSecrets(input);
    if (!payload) {
      return;
    }
    await emitPlatformEvent(
      this.broker,
      {
        eventType: "app.installation.secrets_changed",
        payload,
        context: { organizationId: input.organizationId },
        subject: { type: GlobalIdEntity.AppInstallation, id: input.installationId },
        actor: { type: "service", id: "apps" },
        emitKey: input.installationId,
      },
      {
        source: "workflow",
        organizationId: input.organizationId,
        workflowId: DBOS.workflowID!,
        stepId: "emitInitialSecrets",
        callId: input.operationId,
      },
      { workflowContext: eventWorkflowContext(input.organizationId, this.workflowExecution) },
    );
  }
  @WorkflowStep() private async endpointInput(input: AppInstallationLifecycleWorkflowInput) {
    const installation = await this.kernel.repository.installation.findById(input.installationId);
    if (!installation) {
      return null;
    }
    const token = await this.tokens.current(input.installationId);
    if (!token.tokenId) {
      return null;
    }
    return {
      installationId: input.installationId,
      tokenId: token.tokenId,
      appCode: installation.appCode,
      reason: "ISSUED" as const,
      organizationId: input.organizationId,
      projectId: input.projectId,
    };
  }
  private async notifyEndpoint(input: AppInstallationLifecycleWorkflowInput) {
    const endpoint = await this.endpointInput(input);
    if (!endpoint) {
      return;
    }
    const result = await this.broker.runWorkflow<{ endpointConfirmed: boolean }>(
      "apps.appEndpointChanged",
      endpoint,
      {
        source: "workflow",
        organizationId: input.organizationId,
        workflowId: DBOS.workflowID!,
        stepId: "endpointChanged",
        callId: endpoint.tokenId,
      },
      { workflowContext: eventWorkflowContext(input.organizationId, this.workflowExecution) },
    );
    if (!result.endpointConfirmed) {
      await this.broker.startWorkflow(
        "apps.appEndpointRepair",
        endpoint,
        {
          source: "workflow",
          organizationId: input.organizationId,
          workflowId: DBOS.workflowID!,
          stepId: "endpointRepair",
          callId: endpoint.tokenId,
        },
        { workflowContext: eventWorkflowContext(input.organizationId, this.workflowExecution) },
      );
    }
  }

  /**
   * Which admission gates this command closes. Every bound capability whose contract declares an
   * admission gate is closed before SUSPEND or UNINSTALL, and before an UPDATE that drops a
   * SERVICING operation accepted obligations may still need. Bindings are the accepted state; the
   * runtime manifest is the target.
   */
  @WorkflowStep()
  private async stopProtocolScope(input: AppInstallationLifecycleWorkflowInput): Promise<{
    readonly gated: AdmissionGate[];
    readonly closing: AdmissionGate[];
    readonly reason: AppCapabilityAdmissionReason;
  }> {
    const { contracts, runtimes } = this.kernel.services;
    const installation = await this.kernel.repository.installation.findById(input.installationId);
    const bindings = await this.kernel.repository.capability.listByInstallation(
      input.installationId,
    );
    const manifest = installation
      ? runtimes.get(installation.appCode)?.definition.manifest
      : undefined;
    const gated: AdmissionGate[] = [];
    for (const capability of new Set(bindings.map((binding) => binding.capability))) {
      const admission = contracts.admission(capability);
      if (!admission) {
        continue;
      }
      const bound = bindings
        .filter((binding) => binding.capability === capability)
        .map((binding) => binding.operation);
      const target = new Set(
        Object.keys(
          manifest?.capabilities.find((entry) => entry.key === capability)?.operations ?? {},
        ),
      );
      gated.push({
        capability,
        closeAction: admission.closeAction,
        reopenAction: admission.reopenAction,
        removedOperations: contracts
          .servicingOperations(capability)
          .filter((operation) => bound.includes(operation) && !target.has(operation)),
      });
    }
    const closing = gated.filter(
      (gate) =>
        input.operationType === "SUSPEND" ||
        input.operationType === "UNINSTALL" ||
        (input.operationType === "UPDATE" && gate.removedOperations.length > 0),
    );
    return {
      gated,
      closing,
      reason:
        input.operationType === "UNINSTALL" || input.operationType === "UPDATE"
          ? input.operationType
          : "SUSPEND",
    };
  }

  @WorkflowStep()
  private closeAdmission(
    input: AppInstallationLifecycleWorkflowInput,
    gate: AdmissionGate,
    reason: AppCapabilityAdmissionReason,
  ) {
    return this.broker.call<AppCapabilityAdmissionCloseResult, AppCapabilityAdmissionCloseParams>(
      gate.closeAction,
      {
        organizationId: input.organizationId,
        projectId: input.projectId,
        installationId: input.installationId,
        capability: gate.capability,
        requestId: input.operationId,
        reason,
      },
    );
  }

  @WorkflowStep()
  private reopenAdmission(
    input: AppInstallationLifecycleWorkflowInput,
    gate: AdmissionGate,
    requestId: string,
  ) {
    return this.broker.call<unknown, AppCapabilityAdmissionReopenParams>(gate.reopenAction, {
      organizationId: input.organizationId,
      projectId: input.projectId,
      installationId: input.installationId,
      capability: gate.capability,
      requestId,
    });
  }

  /** The suspension whose gate a successful RESUME releases. */
  @WorkflowStep()
  private async suspensionRequest(input: AppInstallationLifecycleWorkflowInput) {
    const operations = await this.kernel.repository.lifecycleOperation.listByInstallation(
      input.installationId,
    );
    return (
      operations.find(
        (operation) => operation.type === "SUSPEND" && operation.status === "SUCCEEDED",
      )?.id ?? null
    );
  }

  @TransactionalStep()
  private async markRunning(input: AppInstallationLifecycleWorkflowInput): Promise<void> {
    await this.kernel.runScript(
      AppInstallationLifecycleStateScript,
      {
        action: "MARK_RUNNING",
        operationId: input.operationId,
        installationId: input.installationId,
        projectId: input.projectId,
      },
      input.context,
    );
  }

  @WorkflowStep()
  private prepare(input: AppInstallationLifecycleWorkflowInput) {
    return this.kernel.runScript(
      AppInstallationLifecyclePrepareScript,
      { workflow: input, parentWorkflowId: DBOS.workflowID! },
      input.context,
    );
  }

  @ChildWorkflowStep()
  private runPreparedWorkflow(
    invocation: Extract<PreparedAppLifecycleInvocation, { kind: "WORKFLOW" }>,
  ) {
    return this.kernel.services.router.runPreparedWorkflow(
      invocation.invocation,
      this.workflowExecution,
    );
  }

  @SideEffectStep()
  private invokePreparedAction(
    invocation: Extract<PreparedAppLifecycleInvocation, { kind: "ACTION" }>,
  ) {
    return this.kernel.services.router.invoke<void, { readonly installationId: string }>(
      invocation.appCode,
      invocation.action,
      invocation.input,
      invocation.contextRef,
    );
  }

  @TransactionalStep()
  private async complete(
    input: AppInstallationLifecycleWorkflowInput,
  ): Promise<AppInstallationLifecycleWorkflowResult> {
    const result = await this.kernel.runScript(
      AppInstallationLifecycleStateScript,
      {
        action: "COMPLETE",
        operationId: input.operationId,
        installationId: input.installationId,
        projectId: input.projectId,
      },
      input.context,
    );
    if (result.action !== "COMPLETE") {
      throw new Error("Lifecycle completion result is invalid");
    }
    return {
      installationId: result.installationId,
      status: result.status,
      application: result.application,
      deleteAuditOperation: result.deleteAuditOperation,
    };
  }

  @TransactionalStep()
  private async fail(input: AppInstallationLifecycleWorkflowInput, error: unknown): Promise<void> {
    await this.kernel.runScript(
      AppInstallationLifecycleStateScript,
      {
        action: "FAIL",
        operationId: input.operationId,
        installationId: input.installationId,
        projectId: input.projectId,
        error: normalizeError(error),
      },
      input.context,
    );
  }
}

interface AdmissionGate {
  readonly capability: string;
  readonly closeAction: string;
  readonly reopenAction: string;
  /** SERVICING operations still bound that the target manifest no longer declares. */
  readonly removedOperations: string[];
}

function normalizeError(error: unknown): { readonly name: string; readonly message: string } {
  return error instanceof Error
    ? { name: error.name, message: error.message }
    : { name: "Error", message: String(error) };
}
