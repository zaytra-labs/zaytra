import { deletionPayload, replayProjectDeletion, tenantDelete } from "./deletion.js";
import { organizationContext } from "./organizationContext.js";
import { AuthorizationError } from "@zaytra/service-runtime";
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { IAMType } from "./IAMType.js";
import type {
  MutationProjectCreateArgs,
  MutationProjectUpdateArgs,
  MutationProjectDeleteArgs,
} from "../../api/graphql-admin/generated/types.js";
import { authorize } from "../../services/authorize.js";
import { projectIdentitySchema } from "../../services/project/projectIdentity.js";
import { invalidIdentity, failure, notFound } from "../../services/project/projectErrors.js";
import {
  projectCreateSchema,
  type ProjectCreateWorkflowInput,
  type ProjectCreateResult,
} from "../../workflows/project-create/dto/index.js";
import {
  identityPath,
  type ProjectUpdateWorkflowInput,
  type ProjectUpdateResult,
} from "../../workflows/project-update/dto/index.js";
import { IAM_AGGREGATE_MUTATIONS_QUEUE } from "../../workflows/iamAggregateMutationQueue.js";
import { decodeProjectArgument } from "./projectArguments.js";

type ProjectResult = ProjectCreateResult | ProjectUpdateResult;

export class ProjectMutationResolver extends IAMType<Record<string, never>> {
  async projectCreate({ input }: MutationProjectCreateArgs) {
    const organizationId = decodeProjectArgument(input.organizationId, GlobalIdEntity.Organization);
    if (!organizationId) {
      return {
        project: null,
        userErrors: [
          {
            code: "INVALID_ID",
            field: ["input", "organizationId"],
            message: "Invalid organization ID",
          },
        ],
      };
    }
    const ctx = this.$ctx.adminContext;
    if (!ctx) {
      return { project: null, userErrors: unauthenticated().userErrors };
    }
    if (ctx.organizationId !== organizationId) {
      return {
        project: null,
        userErrors: failure("NOT_FOUND", "Organization not found", ["input", "organizationId"])
          .userErrors,
      };
    }
    const parsed = projectCreateSchema.safeParse({
      name: input.name,
      displayName: input.displayName,
      status: input.status?.toLowerCase(),
    });
    if (!parsed.success) {
      return { project: null, userErrors: invalidIdentity(parsed.error, ["input"]).userErrors };
    }
    const command = { ...this.actor(ctx.user.id, organizationId), identity: parsed.data };
    const result = await this.execute("projectCreate", command);
    // The claims of the request are older than the command, and a repeat returns an earlier outcome.
    const [readable] = result.projectId
      ? await authorize(this.$ctx.kernel.repository.authorization, { organizationId }, [
          { userId: ctx.user.id, domain: "org", resource: "org.projects", action: "read" },
        ])
      : [];
    return {
      project:
        result.projectId && readable
          ? this.resolvers.projectFromOrganization({ id: result.projectId, organizationId })
          : null,
      userErrors: result.userErrors,
    };
  }

  async projectUpdate({ projectId: id, operations }: MutationProjectUpdateArgs) {
    const ctx = this.$ctx.adminContext;
    const projectId = decodeProjectArgument(id, GlobalIdEntity.Project);
    const parsed = projectIdentitySchema.safeParse(operations.identity);
    let result: ProjectResult;
    if (!projectId) {
      result = invalidId();
    } else if (!ctx) {
      result = unauthenticated();
    } else if (!ctx.organizationId || ctx.project?.id !== projectId) {
      result = notFound();
    } else if (!parsed.success) {
      result = invalidIdentity(parsed.error, identityPath);
    } else {
      result = await this.execute("projectUpdate", {
        projectId,
        ...this.actor(ctx.user.id, ctx.organizationId),
        identity: parsed.data,
      });
    }
    if (result.projectId) {
      this.$ctx.loaders.project.clearAll();
    }
    return {
      project:
        result.projectId && ctx?.organizationId
          ? this.resolvers.project({ id: result.projectId, organizationId: ctx.organizationId })
          : null,
      operationResults: [
        {
          type: "IDENTITY_UPDATE",
          applied: result.applied,
          entityId: result.projectId
            ? encodeGlobalIdByType(result.projectId, GlobalIdEntity.Project)
            : null,
          errors: result.userErrors,
        },
      ],
      userErrors: result.userErrors,
    };
  }

  async projectDelete({ projectId: id, commandKey }: MutationProjectDeleteArgs) {
    const ctx = this.$ctx.adminContext;
    const projectId = decodeProjectArgument(id, GlobalIdEntity.Project);
    if (!projectId) {
      return invalidId();
    }
    if (!ctx) {
      return unauthenticated();
    }
    try {
      const result =
        ctx.organizationId === null
          ? await replayProjectDeletion(this.$ctx.kernel, ctx, projectId, commandKey)
          : await tenantDelete(
              this.$ctx.kernel,
              ctx,
              { kind: "delete", projectId, organizationId: ctx.organizationId },
              commandKey,
            );
      if (!result.error) {
        this.$ctx.loaders.project.clearAll();
      }
      return deletionPayload(result, "projectId", id);
    } catch (error) {
      if (!(error instanceof AuthorizationError)) {
        throw error;
      }
      return { projectId: null, userErrors: error.errors };
    }
  }

  private actor(userId: string, organizationId: string) {
    return {
      requestId: this.$ctx.requestId,
      requestTimestamp: this.$ctx.requestTimestamp,
      locale: "en",
      organizationId,
      userId,
    };
  }

  private async execute(
    ...[operation, command]:
      ["projectCreate", ProjectCreateWorkflowInput] | ["projectUpdate", ProjectUpdateWorkflowInput]
  ): Promise<ProjectResult> {
    const { organizationId, userId } = command;
    const projectId = "projectId" in command ? command.projectId : undefined;
    const ctx = this.$ctx.adminContext;
    // Project creation uses the organization policy independently of UI selection.
    try {
      const adminContext =
        operation === "projectUpdate" ? ctx : organizationContext(ctx, organizationId);
      return await this.$ctx.kernel.getServices().broker.runWorkflow<ProjectResult, typeof command>(
        `iam.${operation}`,
        command,
        {
          source: "time-window",
          organizationId,
          actorId: userId,
          resourceId: projectId ?? organizationId,
          operation,
          content: command.identity,
          requestTimestamp: this.$ctx.requestTimestamp,
          windowMs: 5000,
        },
        {
          adminContext,
          ...(projectId
            ? {
                queueName: IAM_AGGREGATE_MUTATIONS_QUEUE,
                enqueueOptions: { queuePartitionKey: `${organizationId}:project:${projectId}` },
              }
            : {}),
        },
      );
    } catch (error) {
      if (!(error instanceof AuthorizationError)) {
        throw error;
      }
      return { projectId: null, applied: false, userErrors: error.errors };
    }
  }
}
function invalidId() {
  return failure("INVALID_ID", "Invalid project ID", ["projectId"]);
}
function unauthenticated() {
  return failure("UNAUTHENTICATED", "Verified admin context required", null);
}
