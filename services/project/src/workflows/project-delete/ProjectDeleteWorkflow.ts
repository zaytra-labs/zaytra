import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { Inject, Injectable } from "@nestjs/common";
import { aggregateMutationAudit } from "@zaytra/event-contracts";
import type { IAM, Media } from "@zaytra/broker-contracts";
import {
  eventWorkflowContext,
  type WorkflowExecutionContext,
  BrokerWorkflows,
  ChildWorkflowStep,
  DBOS,
  InjectBroker,
  Policy,
  ServiceBroker,
  SideEffectStep,
  Workflow,
  WorkflowStep,
  emitEvent,
} from "@zaytra/service-runtime";
import { Kernel } from "../../kernel/Kernel.js";
import type { RunScriptContext } from "../../kernel/types.js";
import { TransactionalStep } from "../ProjectTransactionalStep.js";
import type {
  ProjectDeleteAuditOperation,
  ProjectDeleteWorkflowInput,
  ProjectDeleteWorkflowOutput,
} from "./dto/index.js";
import { ProjectDeleteReadScript, ProjectDeleteScript } from "./scripts/index.js";

@Injectable()
export class ProjectDeleteWorkflow extends BrokerWorkflows<
  ProjectDeleteWorkflowInput,
  ProjectDeleteWorkflowOutput
> {
  constructor(
    @InjectBroker("project") broker: ServiceBroker,
    @Inject(Kernel) private readonly kernel: Kernel,
  ) {
    super(broker);
  }

  get transactionKernel(): Kernel {
    return this.kernel;
  }

  @Workflow("projectDelete")
  @Policy<ProjectDeleteWorkflowInput>({
    resource: "org.projects",
    action: "admin",
    organizationId: (_self, input) => input.organizationId,
  })
  run(
    input: ProjectDeleteWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<ProjectDeleteWorkflowOutput> {
    const context: RunScriptContext = { ...input.context };
    return this.kernel.runWithWorkflowContext(context, async () => {
      if (!(await this.projectExists(input, context))) {
        return {
          deletedProjectId: null,
          userErrors: [{ message: "Project not found", code: "NOT_FOUND", field: ["projectId"] }],
        };
      }

      const deleted = await this.deleteProject(input, context);
      if (!deleted.deletedProjectId || !deleted.auditOperation) {
        return {
          deletedProjectId: null,
          userErrors: [{ message: "Project not found", code: "NOT_FOUND", field: ["projectId"] }],
        };
      }

      await this.deleteMediaAssetGroup(input.projectId);
      await this.notifyEntityDeleted(input.projectId);
      await this.removeProjectAccess(input);
      await this.emitProjectDeleted(input, deleted.auditOperation, workflowContext);
      return { deletedProjectId: deleted.deletedProjectId, userErrors: [] };
    });
  }

  @WorkflowStep()
  private projectExists(input: ProjectDeleteWorkflowInput, context: RunScriptContext) {
    return this.kernel.runScript(
      ProjectDeleteReadScript,
      { projectId: input.projectId, organizationId: input.organizationId },
      context,
    );
  }

  @TransactionalStep()
  private deleteProject(input: ProjectDeleteWorkflowInput, context: RunScriptContext) {
    return this.kernel.runScript(
      ProjectDeleteScript,
      { projectId: input.projectId, organizationId: input.organizationId },
      context,
    );
  }

  @SideEffectStep()
  private async deleteMediaAssetGroup(projectId: string): Promise<void> {
    const result = await this.broker.call<
      Media.DeleteAssetGroupResult,
      Media.DeleteAssetGroupParams
    >("media.deleteAssetGroup", { ownerType: "project", ownerId: projectId });
    if (result.userErrors.length > 0) {
      throw new Error(result.userErrors[0]?.message ?? "Failed to delete media asset group");
    }
  }

  @SideEffectStep()
  private async notifyEntityDeleted(projectId: string): Promise<void> {
    await this.broker.call<Media.EntityDeletedResult, Media.EntityDeletedParams>(
      "media.entityDeleted",
      {
        entityRef: { service: "project", entityType: "project", entityId: projectId },
      },
    );
  }

  @ChildWorkflowStep()
  private async removeProjectAccess(input: ProjectDeleteWorkflowInput): Promise<void> {
    const result = await this.broker.runWorkflow<
      IAM.RemoveProjectAccessResult,
      IAM.RemoveProjectAccessParams
    >(
      "iam.projectAccessRemove",
      {
        organizationId: input.organizationId,
        projectId: input.projectId,
      },
      { source: "workflow", workflowId: DBOS.workflowID!, stepId: "projectAccessRemove" },
      {
        workflowContext: {
          service: { organizationId: input.organizationId, projectId: input.projectId },
        },
      },
    );
    if (!result.success) {
      throw new Error(result.error ?? "Failed to remove project access");
    }
  }

  @ChildWorkflowStep()
  private async emitProjectDeleted(
    input: ProjectDeleteWorkflowInput,
    operation: ProjectDeleteAuditOperation,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    await emitEvent(
      this.broker,
      {
        eventType: "projectDeleted",
        payload: {
          projectId: input.projectId,
          organizationId: input.organizationId,
          audit: aggregateMutationAudit("projectDeleted", {
            projectId: input.projectId,
            action: "DELETE",
            command: "projectDelete",
            aggregate: { type: GlobalIdEntity.Project, id: input.projectId },
            operations: [operation],
          }),
        },
        context: { organizationId: input.organizationId, userId: input.userId },
        subject: { type: GlobalIdEntity.Project, id: input.projectId },
        actor: input.userId ? { type: "user", id: input.userId } : undefined,
        emitKey: `project:${input.projectId}`,
      },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "emitProjectDeleted",
        callId: input.projectId,
        organizationId: input.organizationId,
      },
      { workflowContext: eventWorkflowContext(input.organizationId, workflowContext) },
    );
  }
}
