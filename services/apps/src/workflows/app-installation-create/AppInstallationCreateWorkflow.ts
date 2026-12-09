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
  type WorkflowExecutionContext,
  emitEvent,
} from "@zaytra/service-runtime";
import { AppsWorkflowKernel } from "../AppsWorkflowKernel.js";
import { TransactionalStep } from "../AppsTransactionalStep.js";
import { AppInstallationCreateScript } from "./scripts/index.js";
import type {
  AppInstallationCreateAuditOperation,
  AppInstallationCreateWorkflowInput,
  AppInstallationCreateWorkflowResult,
} from "./dto/index.js";

@Injectable()
export class AppInstallationCreateWorkflow extends BrokerWorkflows<
  AppInstallationCreateWorkflowInput,
  AppInstallationCreateWorkflowResult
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

  @Workflow("appInstallationCreate")
  @Policy<AppInstallationCreateWorkflowInput>({
    resource: "project.apps",
    action: "write",
    organizationId: (_self, input) => input.context.organizationId,
    domain: (_self, input) => `project:${input.context.projectId}`,
  })
  async run(
    input: AppInstallationCreateWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<AppInstallationCreateWorkflowResult> {
    const created = await this.create(input);
    if (!created.installationId || !created.operationId || !created.auditOperation) {
      return { appInstallation: null, operation: null, userErrors: created.userErrors };
    }
    await this.emitCreated(input, created.installationId, created.auditOperation, workflowContext);
    await this.runLifecycle(
      input,
      created.installationId,
      created.operationId,
      "INSTALL",
      workflowContext,
    );
    return {
      appInstallation: { id: created.installationId },
      operation: { id: created.operationId },
      userErrors: [],
    };
  }

  @TransactionalStep()
  private create(input: AppInstallationCreateWorkflowInput) {
    return this.kernel.runScript(
      AppInstallationCreateScript,
      { ...input, idempotencyKey: DBOS.workflowID! },
      input.context,
    );
  }

  @ChildWorkflowStep()
  private runLifecycle(
    input: AppInstallationCreateWorkflowInput,
    installationId: string,
    operationId: string,
    operationType: "INSTALL",
    workflowContext?: WorkflowExecutionContext,
  ) {
    return this.broker.startWorkflow(
      "apps.appInstallationLifecycle",
      {
        installationId,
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
  private emitCreated(
    input: AppInstallationCreateWorkflowInput,
    installationId: string,
    auditOperation: AppInstallationCreateAuditOperation,
    workflowContext?: WorkflowExecutionContext,
  ) {
    return emitEvent(
      this.broker,
      {
        eventType: "appInstallationCreated",
        payload: {
          projectId: input.context.projectId,
          appInstallationId: installationId,
          audit: aggregateMutationAudit("appInstallationCreated", {
            projectId: input.context.projectId,
            action: "CREATE",
            command: "appInstallationCreate",
            aggregate: { type: GlobalIdEntity.AppInstallation, id: installationId },
            operations: [auditOperation],
          }),
        },
        context: { organizationId: input.context.organizationId, userId: input.context.userId },
        subject: { type: GlobalIdEntity.AppInstallation, id: installationId },
        actor: input.context.userId ? { type: "user", id: input.context.userId } : undefined,
        emitKey: `app-installation:${installationId}`,
      },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "emitAppInstallationCreated",
        callId: installationId,
        organizationId: input.context.organizationId,
      },
      { workflowContext: eventWorkflowContext(input.context.organizationId, workflowContext) },
    );
  }
}
