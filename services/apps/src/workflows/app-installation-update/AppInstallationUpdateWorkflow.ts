import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { aggregateMutationAudit } from "@zaytra/event-contracts";
import type { AppCapabilityReconcileParams } from "@zaytra/app-sdk";
import { Inject, Injectable } from "@nestjs/common";
import {
  eventWorkflowContext,
  AggregateUpdateWorkflow,
  ChildWorkflowStep,
  DBOS,
  InjectBroker,
  Policy,
  ServiceBroker,
  Workflow,
  WorkflowStep,
  type AggregateOperationPlanItem,
  type AggregateOperationRef,
  type AggregatePrevalidation,
  type DurableStepResult,
  type WorkflowExecutionContext,
  emitEvent,
} from "@zaytra/service-runtime";
import { emitPlatformEvent } from "@zaytra/service-runtime/platform";
import { AppsWorkflowKernel } from "../AppsWorkflowKernel.js";
import { TransactionalStep } from "../AppsTransactionalStep.js";
import {
  AppInstallationUpdatePrevalidateScript,
  AppInstallationUpdateScript,
} from "./scripts/index.js";
import type {
  AppInstallationAuditOperation,
  AppInstallationOperationResult,
  AppInstallationUpdateChanges,
  AppInstallationUpdateOperation,
  AppInstallationUpdateWorkflowInput,
  AppInstallationUpdateWorkflowResult,
} from "./dto/index.js";

type AppInstallationStepResult = DurableStepResult<
  AppInstallationOperationResult,
  AppInstallationUpdateChanges
>;

@Injectable()
export class AppInstallationUpdateWorkflow extends AggregateUpdateWorkflow<
  AppInstallationUpdateWorkflowInput,
  AppInstallationUpdateOperation,
  AppInstallationOperationResult,
  AppInstallationUpdateChanges,
  AppInstallationUpdateWorkflowResult
> {
  constructor(
    @InjectBroker("apps") broker: ServiceBroker,
    @Inject(AppsWorkflowKernel) private readonly kernel: AppsWorkflowKernel,
  ) {
    super(broker);
  }

  get transactionKernel(): AppsWorkflowKernel {
    return this.kernel;
  }

  @Workflow("appInstallationUpdate")
  @Policy<AppInstallationUpdateWorkflowInput>({
    resource: "project.apps",
    action: (_self, input) =>
      input.operations.some(
        (operation) =>
          operation.type === "RECEIVER_TOKEN_ROTATE" ||
          operation.type === "RECEIVER_TOKEN_REVOKE" ||
          operation.type === "SECRET_SET",
      )
        ? "admin"
        : "write",
    organizationId: (_self, input) => input.context.organizationId,
    domain: (_self, input) => `project:${input.context.projectId}`,
  })
  run(
    input: AppInstallationUpdateWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<AppInstallationUpdateWorkflowResult> {
    return this.executeAggregateUpdate(input, workflowContext);
  }

  protected operations(input: AppInstallationUpdateWorkflowInput) {
    return input.operations;
  }

  @WorkflowStep()
  protected prevalidateAggregate(input: AppInstallationUpdateWorkflowInput) {
    return this.kernel.runScript(AppInstallationUpdatePrevalidateScript, input, input.context);
  }

  protected planOperations(
    operations: readonly AggregateOperationRef<AppInstallationUpdateOperation>[],
  ): readonly AggregateOperationPlanItem[] {
    return operations.map(({ position }) => ({ positions: [position] }));
  }

  protected async applyPlanItem(
    input: AppInstallationUpdateWorkflowInput,
    item: AggregateOperationPlanItem,
  ): Promise<ReadonlyMap<number, AppInstallationStepResult>> {
    if (item.positions.length !== 1) {
      throw new Error("App installation operations are applied independently");
    }
    const position = item.positions[0]!;
    return new Map([[position, await this.applyOperation(input, position)]]);
  }

  @TransactionalStep()
  private applyOperation(
    input: AppInstallationUpdateWorkflowInput,
    position: number,
  ): Promise<AppInstallationStepResult> {
    return this.kernel.runScript(
      AppInstallationUpdateScript,
      {
        workflow: input,
        operation: input.operations[position]!,
        position,
        idempotencyKey: `${DBOS.workflowID!}:${position}`,
      },
      input.context,
    );
  }

  protected initialChanges(): AppInstallationUpdateChanges {
    return { operations: [] };
  }

  protected mergeChanges(
    target: AppInstallationUpdateChanges,
    source: AppInstallationUpdateChanges | null,
  ): void {
    if (!source) {
      return;
    }
    target.operations.push(...source.operations);
    if (source.lifecycleOperationId) {
      Object.assign(target, {
        lifecycleOperationId: source.lifecycleOperationId,
        lifecycleOperationType: source.lifecycleOperationType,
      });
    }
  }

  protected hasActualChanges(changes: AppInstallationUpdateChanges): boolean {
    return changes.operations.length > 0;
  }

  protected prevalidationFailure(
    input: AppInstallationUpdateWorkflowInput,
    validation: AggregatePrevalidation,
  ): AppInstallationUpdateWorkflowResult {
    const operationResults = input.operations.map((operation, position) => ({
      type: operation.type,
      applied: false,
      errors: (validation.errorsByOperationIndex[position] ??
        validation.userErrors) as AppInstallationOperationResult["errors"],
    }));
    return {
      appInstallation: null,
      operation: null,
      operationResults,
      userErrors: validation.userErrors as AppInstallationUpdateWorkflowResult["userErrors"],
    };
  }

  protected async successResult(
    input: AppInstallationUpdateWorkflowInput,
    operationResults: readonly AppInstallationOperationResult[],
    changes: AppInstallationUpdateChanges,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<AppInstallationUpdateWorkflowResult> {
    if (this.hasActualChanges(changes)) {
      await this.emitUpdated(input, changes.operations, workflowContext);
    }
    if (changes.lifecycleOperationId && changes.lifecycleOperationType) {
      await this.runLifecycle(
        input,
        changes.lifecycleOperationId,
        changes.lifecycleOperationType,
        workflowContext,
      );
    }
    const revoked = operationResults.some(
      (result) => result.type === "RECEIVER_TOKEN_REVOKE" && result.applied,
    );
    if (revoked) {
      for (const target of await this.reconcileTargets(input))
        await this.reconcileRevokedInstallation(input, target);
    }
    if (
      revoked ||
      operationResults.some((result) => result.type === "RECEIVER_TOKEN_ROTATE" && result.applied)
    ) {
      const endpoint = await this.receiverEndpoint(input, revoked ? "REVOKED" : "ROTATED");
      if (endpoint) {
        const result = await this.broker.runWorkflow<{ endpointConfirmed: boolean }>(
          "apps.appEndpointChanged",
          endpoint,
          {
            source: "workflow",
            organizationId: input.context.organizationId,
            workflowId: DBOS.workflowID!,
            stepId: "rotatedEndpoint",
            callId: endpoint.tokenId,
          },
          { workflowContext: eventWorkflowContext(input.context.organizationId, workflowContext) },
        );
        if (!result.endpointConfirmed)
          await this.broker.startWorkflow(
            "apps.appEndpointRepair",
            endpoint,
            {
              source: "workflow",
              organizationId: input.context.organizationId,
              workflowId: DBOS.workflowID!,
              stepId: "repairRotatedEndpoint",
              callId: endpoint.tokenId,
            },
            {
              workflowContext: eventWorkflowContext(input.context.organizationId, workflowContext),
            },
          );
      }
    }
    const secretNames = input.operations.flatMap((operation, index) =>
      operation.type === "SECRET_SET" && operationResults[index]?.applied ? [operation.name] : [],
    );
    if (secretNames.length) await this.emitSecretsChanged(input, [...new Set(secretNames)].sort());
    return {
      appInstallation: operationResults.some((result) => result.applied)
        ? { id: input.appInstallationId }
        : null,
      operation: changes.lifecycleOperationId ? { id: changes.lifecycleOperationId } : null,
      operationResults,
      userErrors: operationResults.flatMap((result) => result.errors),
    };
  }

  /** Bound capabilities whose owners reconcile accepted work after a receiver revocation. */
  @WorkflowStep() private async reconcileTargets(input: AppInstallationUpdateWorkflowInput) {
    const bindings = await this.kernel.repository.capability.listByInstallation(
      input.appInstallationId,
    );
    return [...new Set(bindings.map((binding) => binding.capability))].flatMap((capability) => {
      const action = this.kernel.services.contracts.admission(capability)?.reconcileAction;
      return action ? [{ capability, action }] : [];
    });
  }

  /**
   * Callbacks promised to the revoked URLs are lost: the capability owner brings the
   * installation's open obligations forward and records the revocation as an incident.
   */
  @WorkflowStep() private reconcileRevokedInstallation(
    input: AppInstallationUpdateWorkflowInput,
    target: { readonly capability: string; readonly action: string },
  ) {
    return this.broker.call<unknown, AppCapabilityReconcileParams>(target.action, {
      organizationId: input.context.organizationId,
      projectId: input.context.projectId,
      installationId: input.appInstallationId,
      capability: target.capability,
      reason: "RECEIVER_TOKEN_REVOKED",
      requestedAt: new Date().toISOString(),
    });
  }

  @WorkflowStep() private async receiverEndpoint(
    input: AppInstallationUpdateWorkflowInput,
    reason: "ROTATED" | "REVOKED",
  ) {
    const installation = await this.kernel.repository.installation.findById(
      input.appInstallationId,
    );
    const token = await this.kernel.services.receiverTokens.current(input.appInstallationId);
    return installation && token.tokenId
      ? {
          installationId: installation.id,
          appCode: installation.appCode,
          tokenId: token.tokenId,
          reason,
          projectId: input.context.projectId,
          organizationId: input.context.organizationId,
        }
      : null;
  }
  @WorkflowStep() private async appCode(installationId: string) {
    return (await this.kernel.repository.installation.findById(installationId))!.appCode;
  }
  private async emitSecretsChanged(
    input: AppInstallationUpdateWorkflowInput,
    secretNames: string[],
  ) {
    const appCode = await this.appCode(input.appInstallationId);
    return emitPlatformEvent(
      this.broker,
      {
        eventType: "app.installation.secrets_changed",
        payload: {
          installationId: input.appInstallationId,
          appCode,
          projectId: input.context.projectId,
          organizationId: input.context.organizationId,
          operationId: DBOS.workflowID!,
          secretNames,
        },
        context: { organizationId: input.context.organizationId },
        subject: { type: GlobalIdEntity.AppInstallation, id: input.appInstallationId },
        actor: { type: "service", id: "apps" },
        emitKey: input.appInstallationId,
      },
      {
        source: "workflow",
        organizationId: input.context.organizationId,
        workflowId: DBOS.workflowID!,
        stepId: "emitSecretsChanged",
        callId: input.appInstallationId,
      },
      { workflowContext: eventWorkflowContext(input.context.organizationId) },
    );
  }

  @ChildWorkflowStep()
  private runLifecycle(
    input: AppInstallationUpdateWorkflowInput,
    operationId: string,
    operationType: "UPDATE" | "SUSPEND" | "RESUME",
    workflowContext?: WorkflowExecutionContext,
  ) {
    return this.broker.startWorkflow(
      "apps.appInstallationLifecycle",
      {
        installationId: input.appInstallationId,
        operationId,
        organizationId: input.context.organizationId,
        projectId: input.context.projectId,
        operationType,
        context: input.context,
      },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "runAppInstallationLifecycle",
        callId: operationId,
        organizationId: input.context.organizationId,
      },
      { workflowContext },
    );
  }

  @ChildWorkflowStep()
  private emitUpdated(
    input: AppInstallationUpdateWorkflowInput,
    operations: readonly AppInstallationAuditOperation[],
    workflowContext?: WorkflowExecutionContext,
  ) {
    return emitEvent(
      this.broker,
      {
        eventType: "appInstallationUpdated",
        payload: {
          projectId: input.context.projectId,
          appInstallationId: input.appInstallationId,
          audit: aggregateMutationAudit("appInstallationUpdated", {
            projectId: input.context.projectId,
            action: "UPDATE",
            command: "appInstallationUpdate",
            aggregate: { type: GlobalIdEntity.AppInstallation, id: input.appInstallationId },
            operations,
          }),
        },
        context: { organizationId: input.context.organizationId, userId: input.context.userId },
        subject: { type: GlobalIdEntity.AppInstallation, id: input.appInstallationId },
        actor: input.context.userId ? { type: "user", id: input.context.userId } : undefined,
        emitKey: `app-installation:${input.appInstallationId}`,
      },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "emitAppInstallationUpdated",
        callId: input.appInstallationId,
        organizationId: input.context.organizationId,
      },
      { workflowContext: eventWorkflowContext(input.context.organizationId, workflowContext) },
    );
  }
}
