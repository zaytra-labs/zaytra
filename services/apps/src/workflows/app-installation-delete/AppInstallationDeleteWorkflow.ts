import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { aggregateMutationAudit } from "@zaytra/event-contracts";
import { Inject, Injectable } from "@nestjs/common";
import {
  eventWorkflowContext,
  BrokerWorkflows,
  ChildWorkflowStep,
  DBOS,
  InjectBroker,
  Policy,
  ServiceBroker,
  Workflow,
  WorkflowStep,
  type WorkflowExecutionContext,
  emitEvent,
} from "@zaytra/service-runtime";
import { AppsWorkflowKernel } from "../AppsWorkflowKernel.js";
import { TransactionalStep } from "../AppsTransactionalStep.js";
import {
  AppInstallationDeletePrevalidateScript,
  AppInstallationDeleteScript,
} from "./scripts/index.js";
import type {
  AppInstallationDeleteAuditOperation,
  AppInstallationDeleteLifecycleResult,
  AppInstallationDeleteWorkflowInput,
  AppInstallationDeleteWorkflowResult,
} from "./dto/index.js";

@Injectable()
export class AppInstallationDeleteWorkflow extends BrokerWorkflows<
  AppInstallationDeleteWorkflowInput,
  AppInstallationDeleteWorkflowResult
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

  @Workflow("appInstallationDelete")
  @Policy<AppInstallationDeleteWorkflowInput>({
    resource: "project.apps",
    action: "admin",
    organizationId: (_self, input) => input.context.organizationId,
    domain: (_self, input) => `project:${input.context.projectId}`,
  })
  async run(
    input: AppInstallationDeleteWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<AppInstallationDeleteWorkflowResult> {
    const validation = await this.prevalidate(input);
    if (!validation.valid || !validation.targetVersion) {
      return {
        deletedAppInstallationId: null,
        operation: null,
        userErrors: validation.userErrors,
      };
    }
    const begun = await this.beginDelete(input, validation.targetVersion);
    if (!begun.operationId) {
      return { deletedAppInstallationId: null, operation: null, userErrors: begun.userErrors };
    }
    const lifecycle = await this.runLifecycle(input, begun.operationId, workflowContext);
    if (!lifecycle.deleteAuditOperation || !lifecycle.application) {
      throw new Error("App installation delete lifecycle returned no checkpointed audit operation");
    }
    await this.emitDeleted(
      input,
      lifecycle.deleteAuditOperation,
      lifecycle.application,
      workflowContext,
    );
    return {
      deletedAppInstallationId: input.appInstallationId,
      operation: { id: begun.operationId },
      userErrors: [],
    };
  }

  @WorkflowStep()
  private prevalidate(input: AppInstallationDeleteWorkflowInput) {
    return this.kernel.runScript(AppInstallationDeletePrevalidateScript, input, input.context);
  }

  @TransactionalStep()
  private beginDelete(input: AppInstallationDeleteWorkflowInput, targetVersion: string) {
    return this.kernel.runScript(
      AppInstallationDeleteScript,
      { ...input, targetVersion, idempotencyKey: DBOS.workflowID! },
      input.context,
    );
  }

  @ChildWorkflowStep()
  private runLifecycle(
    input: AppInstallationDeleteWorkflowInput,
    operationId: string,
    workflowContext?: WorkflowExecutionContext,
  ) {
    return this.broker.runWorkflow<AppInstallationDeleteLifecycleResult>(
      "apps.appInstallationLifecycle",
      {
        installationId: input.appInstallationId,
        operationId,
        organizationId: input.context.organizationId,
        projectId: input.context.projectId,
        operationType: "UNINSTALL",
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
  private emitDeleted(
    input: AppInstallationDeleteWorkflowInput,
    auditOperation: AppInstallationDeleteAuditOperation,
    application: import("@zaytra/event-contracts").CommandApplicationFact,
    workflowContext?: WorkflowExecutionContext,
  ) {
    return emitEvent(
      this.broker,
      {
        eventType: "appInstallationDeleted",
        audit: aggregateMutationAudit("appInstallationDeleted", {
          projectId: input.context.projectId,
          action: "DELETE",
          command: "appInstallationDelete",
          aggregate: { type: GlobalIdEntity.AppInstallation, id: input.appInstallationId },
          applications: [application],
          operations: [auditOperation],
        }),
        payload: {
          projectId: input.context.projectId,
          appInstallationId: input.appInstallationId,
        },
        context: { organizationId: input.context.organizationId, userId: input.context.userId },
        subject: { type: GlobalIdEntity.AppInstallation, id: input.appInstallationId },
        actor: input.context.userId ? { type: "user", id: input.context.userId } : undefined,
        emitKey: `app-installation:${input.appInstallationId}:deleted`,
      },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "emitAppInstallationDeleted",
        callId: input.appInstallationId,
        organizationId: input.context.organizationId,
      },
      { workflowContext: eventWorkflowContext(input.context.organizationId, workflowContext) },
    );
  }
}
