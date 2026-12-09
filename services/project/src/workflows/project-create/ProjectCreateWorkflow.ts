import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { Inject, Injectable } from "@nestjs/common";
import { aggregateMutationAudit } from "@zaytra/event-contracts";
import type { IAM, Media } from "@zaytra/broker-contracts";
import { RolesMeta, roleGrants } from "@zaytra/rbac";
import {
  eventWorkflowContext,
  BrokerWorkflows,
  ChildWorkflowStep,
  commitWorkflowCompensations,
  DBOS,
  InjectBroker,
  Policy,
  ServiceBroker,
  SideEffectStep,
  SideEffectNotAppliedError,
  RetryableError,
  Workflow,
  WorkflowStep,
  AuthorizationError,
  type UserError,
  type WorkflowExecutionContext,
  emitEvent,
} from "@zaytra/service-runtime";
import { v7 as uuidv7 } from "uuid";
import { Kernel } from "../../kernel/Kernel.js";
import type { RunScriptContext } from "../../kernel/types.js";
import { validateProjectSettings } from "../../scripts/project/projectSettingsRules.js";
import { projectCreateInputSchema } from "../../scripts/project/dto/ProjectCreateDto.js";
import { TransactionalStep } from "../ProjectTransactionalStep.js";
import type {
  ProjectCreateAuditOperation,
  ProjectCreateStepResult,
  ProjectCreateWorkflowInput,
  ProjectCreateWorkflowOutput,
} from "./dto/index.js";
import {
  ProjectCreateCompensateScript,
  ProjectCreateReadScript,
  ProjectCreateScript,
} from "./scripts/index.js";

function buildProjectRoles(): IAM.RoleConfig[] {
  return [...roleGrants("project")].map(([roleName, grants]) => ({
    name: roleName,
    displayName: RolesMeta.project[roleName as keyof typeof RolesMeta.project].displayName,
    description: RolesMeta.project[roleName as keyof typeof RolesMeta.project].description,
    permissions: grants.map(({ resource, action }) => ({ resource, action })),
  }));
}

const PROJECT_PROVISION_RETRY = {
  maxAttempts: 3,
  intervalSeconds: 1,
  backoffRate: 2,
} as const;

@Injectable()
export class ProjectCreateWorkflow extends BrokerWorkflows<
  ProjectCreateWorkflowInput,
  ProjectCreateWorkflowOutput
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

  @Workflow("projectCreate")
  @Policy<ProjectCreateWorkflowInput>({
    resource: "org.projects",
    action: "write",
    organizationId: (_self, input) => input.organizationId,
    subject: (_self, input) => input.userId,
  })
  run(
    input: ProjectCreateWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<ProjectCreateWorkflowOutput> {
    const context: RunScriptContext = { ...input.context };
    return this.kernel.runWithWorkflowContext(context, async () => {
      this.assertConsistentContext(input, workflowContext);

      const validation = await this.prevalidate(input, context);
      if (validation.length > 0) {
        return { projectId: null, organizationId: input.organizationId, userErrors: validation };
      }

      const projectId = await this.generateId();
      let created: ProjectCreateStepResult;
      try {
        created = await this.createProject(input, projectId, context);
      } catch (error) {
        if (isProjectNameConflict(error)) {
          return {
            projectId: null,
            organizationId: input.organizationId,
            userErrors: [projectNameConflictError()],
          };
        }
        throw error;
      }
      if (!created.projectId || !created.auditOperation) {
        return {
          projectId: null,
          organizationId: input.organizationId,
          userErrors: created.userErrors,
        };
      }

      await this.provisionProject(projectId, input);
      commitWorkflowCompensations();

      await this.emitProjectCreated(projectId, input, created.auditOperation, workflowContext);
      return { projectId, organizationId: input.organizationId, userErrors: [] };
    });
  }

  private assertConsistentContext(
    input: ProjectCreateWorkflowInput,
    workflowContext: WorkflowExecutionContext | undefined,
  ): void {
    const authorization = workflowContext?.authorization;
    if (
      input.context.organizationId === input.organizationId &&
      input.context.userId === input.userId &&
      authorization?.kind === "admin" &&
      authorization.organizationId === input.organizationId &&
      authorization.subject === input.userId
    ) {
      return;
    }

    throw new AuthorizationError(
      [{ code: "FORBIDDEN", message: "Project create context is inconsistent", field: null }],
      "org.projects",
      "write",
    );
  }

  @WorkflowStep()
  private async prevalidate(input: ProjectCreateWorkflowInput, context: RunScriptContext) {
    const parsed = projectCreateInputSchema.safeParse({
      organizationId: input.organizationId,
      name: input.name,
      displayName: input.displayName,
      locales: input.locales,
      status: input.status,
      timezone: input.timezone,
      email: input.email,
    });
    const errors: UserError[] = parsed.success
      ? []
      : parsed.error.issues.map((issue) => ({
          message: issue.message,
          code: "INVALID_INPUT",
          field: ["input", ...issue.path.map(String)],
        }));
    errors.push(
      ...validateProjectSettings({
        locales: [...input.locales],
        defaultLocale: input.locales[0],
      }),
    );
    const availability = await this.kernel.runScript(
      ProjectCreateReadScript,
      { type: "nameAvailable", name: input.name },
      context,
    );
    if (availability.type !== "nameAvailable") {
      throw new Error("Project create read result mismatch");
    }
    if (!availability.available) {
      errors.push(projectNameConflictError());
    }
    return errors;
  }

  @WorkflowStep()
  private async generateId(): Promise<string> {
    return uuidv7();
  }

  @TransactionalStep()
  private createProject(
    input: ProjectCreateWorkflowInput,
    projectId: string,
    context: RunScriptContext,
  ) {
    return this.kernel.runScript(ProjectCreateScript, { ...input, projectId }, context);
  }

  @TransactionalStep()
  private compensateCreateProject(
    input: ProjectCreateWorkflowInput,
    projectId: string,
    context: RunScriptContext,
  ) {
    return this.kernel.runScript(
      ProjectCreateCompensateScript,
      { projectId, organizationId: input.organizationId },
      context,
    );
  }

  private async provisionProject(
    projectId: string,
    input: ProjectCreateWorkflowInput,
  ): Promise<void> {
    await this.provisionAccess(projectId, input);
    try {
      await this.createMediaAssetGroup(projectId, input);
    } catch (error) {
      await this.compensateProvisionAccess(projectId, input);
      throw error;
    }
  }

  @ChildWorkflowStep()
  private async provisionAccess(
    projectId: string,
    input: ProjectCreateWorkflowInput,
  ): Promise<void> {
    const result = await this.broker.runWorkflow<
      IAM.ProvisionProjectAccessResult,
      IAM.ProvisionProjectAccessParams
    >(
      "iam.projectAccessProvision",
      {
        projectId,
        organizationId: input.organizationId,
        userId: input.userId,
        roles: buildProjectRoles(),
      },
      { source: "workflow", workflowId: DBOS.workflowID!, stepId: "projectAccessProvision" },
      {
        workflowContext: { service: { organizationId: input.organizationId, projectId } },
      },
    );
    if (!result.success) {
      throw new SideEffectNotAppliedError(
        `PROJECT_ACCESS_PROVISION_FAILED organizationId=${input.organizationId} projectId=${projectId}: ${result.error ?? "Failed to provision project access"}`,
      );
    }
  }

  @ChildWorkflowStep()
  private async compensateProvisionAccess(
    projectId: string,
    input: ProjectCreateWorkflowInput,
  ): Promise<void> {
    const result = await this.broker.runWorkflow<
      IAM.RemoveProjectAccessResult,
      IAM.RemoveProjectAccessParams
    >(
      "iam.projectAccessRemove",
      { projectId, organizationId: input.organizationId },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "compensateProjectAccessProvision",
      },
      { workflowContext: { service: { organizationId: input.organizationId, projectId } } },
    );
    if (!result.success) {
      throw new Error(
        `PROJECT_ACCESS_COMPENSATION_FAILED organizationId=${input.organizationId} projectId=${projectId}: ${result.error ?? "Failed to remove project access"}`,
      );
    }
  }

  @SideEffectStep({
    retry: PROJECT_PROVISION_RETRY,
    compensateOnFailure: true,
    stopCompensationOnFailure: true,
  })
  private async createMediaAssetGroup(
    projectId: string,
    input: ProjectCreateWorkflowInput,
  ): Promise<void> {
    const result = await this.broker.call<
      Media.ProvisionProjectAssetGroupResult,
      Media.ProvisionProjectAssetGroupParams
    >("media.provisionProjectAssetGroup", {
      projectId,
      organizationId: input.organizationId,
      userId: input.userId,
    });
    const failureMessage = result.userErrors[0]?.message ?? "Media asset group failed";
    if (!result.assetGroup) {
      const message = `PROJECT_MEDIA_PROVISION_FAILED projectId=${projectId}: ${failureMessage}`;
      if (result.userErrors.some(({ code }) => code === "INTERNAL_ERROR")) {
        throw new RetryableError(message);
      }
      throw new SideEffectNotAppliedError(message);
    }
    if (
      result.userErrors.length > 0 ||
      result.assetGroup.ownerType !== "project" ||
      result.assetGroup.ownerId !== projectId
    ) {
      throw new Error(`PROJECT_MEDIA_PROVISION_FAILED projectId=${projectId}: ${failureMessage}`);
    }
  }

  private async compensateCreateMediaAssetGroup(
    projectId: string,
    input: ProjectCreateWorkflowInput,
  ): Promise<void> {
    const result = await this.broker.call<
      Media.RemoveProjectAssetGroupResult,
      Media.RemoveProjectAssetGroupParams
    >("media.removeProjectAssetGroup", {
      projectId,
      organizationId: input.organizationId,
      userId: input.userId,
    });
    if (result.userErrors.length > 0) {
      throw new Error(
        `PROJECT_MEDIA_COMPENSATION_FAILED projectId=${projectId}: ${result.userErrors[0]?.message ?? "Failed to remove Media asset group"}`,
      );
    }
  }

  @ChildWorkflowStep()
  private async emitProjectCreated(
    id: string,
    input: ProjectCreateWorkflowInput,
    operation: ProjectCreateAuditOperation,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    await emitEvent(
      this.broker,
      {
        eventType: "projectCreated",
        payload: {
          projectId: id,
          organizationId: input.organizationId,
          name: input.name,
          displayName: input.displayName,
          defaultLocale: input.locales[0],
          locales: [...input.locales],
          audit: aggregateMutationAudit("projectCreated", {
            projectId: id,
            action: "CREATE",
            command: "projectCreate",
            aggregate: { type: GlobalIdEntity.Project, id },
            operations: [operation],
          }),
        },
        context: { organizationId: input.organizationId, userId: input.userId },
        subject: { type: GlobalIdEntity.Project, id },
        actor: { type: "user", id: input.userId },
        emitKey: `project:${id}`,
      },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "emitProjectCreated",
        callId: id,
        organizationId: input.organizationId,
      },
      { workflowContext: eventWorkflowContext(input.organizationId, workflowContext) },
    );
  }
}

function projectNameConflictError(): UserError {
  return {
    message: "A project with this name already exists",
    code: "DUPLICATE_VALUE",
    field: ["input", "name"],
  };
}

function isProjectNameConflict(error: unknown): boolean {
  let candidate: unknown = error;
  const seen = new Set<unknown>();

  while (typeof candidate === "object" && candidate !== null && !seen.has(candidate)) {
    seen.add(candidate);
    const record = candidate as Record<string, unknown>;
    if (record.code === "23505" && record.constraint === "project_name_key") {
      return true;
    }
    candidate = record.cause;
  }

  return false;
}
