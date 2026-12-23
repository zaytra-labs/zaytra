import type {
  AppDurableContextRef,
  AppExecutionContext,
  AppManifest,
  AppWorkflow,
  AppWorkflowInvocation,
} from "@zaytra/app-sdk";
import {
  ConfiguredInstance,
  DBOS,
  FatalError,
  Workflow,
  WorkflowStep,
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import { AppContextRunner, bindAppWorkflow } from "./AppContextRunner.js";
import type { PlatformAppInstallationContextProvider } from "./AppInstallationContextProvider.js";
import { restrictGrantedScopes } from "./AppManifestContracts.js";
import {
  APP_SCHEDULE_WORKFLOW_FAILED,
  isAppScheduleWorkflowId,
  type AppScheduleOutcomeRecorder,
} from "./AppScheduleOutcomeStore.js";

interface AppWorkflowActivationInput {
  readonly instanceName: string;
  readonly manifest: AppManifest;
  readonly workflow: AppWorkflow;
  readonly installations: PlatformAppInstallationContextProvider;
  readonly contextRunner: AppContextRunner;
  readonly scheduleOutcomes: AppScheduleOutcomeRecorder;
}

export class AppWorkflowActivation extends ConfiguredInstance {
  private readonly manifest: AppManifest;
  private readonly workflow: AppWorkflow;
  private readonly installations: PlatformAppInstallationContextProvider;
  private readonly contextRunner: AppContextRunner;
  private readonly scheduleOutcomes: AppScheduleOutcomeRecorder;

  constructor(input: AppWorkflowActivationInput) {
    super(input.instanceName);
    this.manifest = input.manifest;
    this.workflow = input.workflow;
    this.installations = input.installations;
    this.contextRunner = input.contextRunner;
    this.scheduleOutcomes = input.scheduleOutcomes;
  }

  @Workflow("appActivation")
  async run(
    invocation: AppWorkflowInvocation<unknown>,
    execution: WorkflowExecutionContext,
  ): Promise<unknown> {
    // The wrapper, not App code, records a scheduled launch's outcome: the dispatcher must not
    // depend on DBOS history, which is removed once the workflow finishes.
    const workflowId = DBOS.workflowID;
    const scheduleLaunchId = isAppScheduleWorkflowId(workflowId) ? workflowId : undefined;
    let result: unknown;
    try {
      result = await this.execute(invocation, execution);
    } catch (error) {
      if (scheduleLaunchId) {
        await this.recordScheduleOutcome(scheduleLaunchId, APP_SCHEDULE_WORKFLOW_FAILED);
      }
      throw error;
    }
    if (scheduleLaunchId) {
      await this.recordScheduleOutcome(scheduleLaunchId, null);
    }
    return result;
  }

  private async execute(
    invocation: AppWorkflowInvocation<unknown>,
    execution: WorkflowExecutionContext,
  ): Promise<unknown> {
    const reference = this.assertInvocation(invocation);
    const resolved = await this.resolveInstallation(reference);
    const context = this.restoreContext(reference, resolved);
    bindAppWorkflow(context, execution);
    return this.contextRunner.run(context, () => this.workflow.run(invocation.input));
  }

  @WorkflowStep({ retry: { maxAttempts: 5, intervalSeconds: 1, backoffRate: 2 } })
  private recordScheduleOutcome(workflowId: string, errorCode: string | null): Promise<void> {
    return this.scheduleOutcomes.record(workflowId, errorCode);
  }

  // A step, so recovery replays the recorded context instead of re-reading the installation; an
  // accepted workflow must finish even if the installation has since moved to UPDATING or SUSPENDED.
  @WorkflowStep({ retry: { maxAttempts: 5, intervalSeconds: 1, backoffRate: 2 } })
  private resolveInstallation(
    reference: AppDurableContextRef,
  ): Promise<Readonly<AppExecutionContext>> {
    return this.installations.resolveDurable({
      appCode: reference.appCode,
      installationId: reference.installationId,
      operationId: reference.operationId,
    });
  }

  private assertInvocation(invocation: AppWorkflowInvocation<unknown>): AppDurableContextRef {
    if (
      !invocation ||
      typeof invocation !== "object" ||
      !invocation.context ||
      invocation.context.schemaVersion !== 1
    ) {
      throw new FatalError(
        "Invalid App workflow invocation",
        undefined,
        "APP_WORKFLOW_CONTEXT_INVALID",
      );
    }
    const reference = invocation.context;
    if (
      reference.appCode !== this.manifest.code ||
      !reference.installationId ||
      !reference.organizationId ||
      !reference.projectId
    ) {
      throw new FatalError(
        "App workflow durable context does not match its runtime",
        undefined,
        "APP_WORKFLOW_CONTEXT_MISMATCH",
      );
    }
    return reference;
  }

  private restoreContext(
    reference: AppDurableContextRef,
    resolved: Readonly<AppExecutionContext>,
  ): Readonly<AppExecutionContext> {
    if (
      resolved.appCode !== reference.appCode ||
      resolved.installationId !== reference.installationId ||
      resolved.organizationId !== reference.organizationId ||
      resolved.projectId !== reference.projectId
    ) {
      throw new FatalError(
        "Resolved App installation does not match durable context",
        undefined,
        "APP_INSTALLATION_CONTEXT_MISMATCH",
      );
    }

    return Object.freeze({
      ...resolved,
      operationId: reference.operationId,
      actor: reference.actor,
      correlationId: reference.correlationId,
      grantedScopes: restrictGrantedScopes(this.manifest, resolved.grantedScopes),
    });
  }
}
