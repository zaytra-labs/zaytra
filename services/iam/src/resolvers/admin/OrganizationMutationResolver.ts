import { ZodResolver } from "@zaytra/graphql-resolver";
import { AuthorizationError } from "@zaytra/service-runtime";
import {
  decodeGlobalIdByType,
  encodeGlobalIdByType,
  GlobalIdEntity,
} from "@zaytra/graphql-global-id";
import { IAMType } from "./IAMType.js";
import type {
  OrganizationCreateResult,
  OrganizationCreateWorkflowInput,
  OrganizationDeleteResult,
  OrganizationDeleteWorkflowInput,
  OrganizationAggregateUpdateWorkflowInput,
  OrganizationAggregateUpdateWorkflowResult,
  OrganizationUpdateOperation,
  OrganizationUpdateOperationResult,
} from "../../workflows/index.js";
import { IAM_AGGREGATE_MUTATIONS_QUEUE } from "../../workflows/index.js";
import { OrganizationOperationType } from "../../api/graphql-admin/generated/types.js";
import type {
  OrganizationCreateInput,
  OrganizationMutationOrganizationDeleteArgs,
  OrganizationMutationOrganizationUpdateArgs,
  OrganizationUpdateInput,
} from "../../api/graphql-admin/generated/types.js";
import { OrganizationCreateInputSchema } from "../../api/graphql-admin/generated/schemas.js";
type OrganizationUserError = { code: string; message: string; field: string[] | null };

function organizationOperationType(
  operation: OrganizationUpdateOperationResult,
): OrganizationOperationType {
  return operation.type === "fields"
    ? OrganizationOperationType.Fields
    : operation.type === "ownership"
      ? OrganizationOperationType.Ownership
      : OrganizationOperationType.Member;
}

/**
 * OrganizationMutation namespace resolver.
 * Handles organization and member operations.
 */
export class OrganizationMutationResolver extends IAMType<Record<string, never>> {
  /**
   * Create a new organization.
   * Uses OrganizationCreateWorkflow to ensure media asset group is created after DB commit.
   */
  @ZodResolver(OrganizationCreateInputSchema())
  async organizationCreate(args: { input: OrganizationCreateInput }) {
    const { input } = args;
    const { kernel } = this.$ctx;
    const broker = kernel.getServices().broker;

    const userId = this.$ctx.currentUser?.id;
    if (!userId) {
      return {
        organization: null,
        userErrors: [
          {
            code: "UNAUTHORIZED",
            message: "You must be logged in to create an organization",
            field: null,
          },
        ],
      };
    }

    const workflowInput: OrganizationCreateWorkflowInput = {
      ...input,
      context: {
        requestId: this.$ctx.requestId,
        requestTimestamp: this.$ctx.requestTimestamp,
        userId,
        organizationId: userId,
        projectId: userId,
        locale: "en",
      },
    };
    const result = await broker.runWorkflow<
      OrganizationCreateResult,
      OrganizationCreateWorkflowInput
    >(
      "iam.organizationCreate",
      workflowInput,
      {
        source: "time-window",
        organizationId: userId,
        actorId: userId,
        resourceId: input.name,
        operation: "organizationCreate",
        content: input,
        requestTimestamp: this.$ctx.requestTimestamp,
        windowMs: 5_000,
      },
      {
        workflowContext: {
          authorization: {
            kind: "admin",
            subject: userId,
            organizationId: userId,
          },
        },
      },
    );

    return {
      organization: result.organization
        ? await this.resolvers.organization(result.organization.id)
        : null,
      userErrors: result.userErrors.map((e) => ({
        code: e.code ?? "UNKNOWN_ERROR",
        message: e.message,
        field: e.field,
      })),
    };
  }

  /**
   * Update organization (name, displayName, logo).
   * The workflow validates and links a new logo before persisting its ID.
   */
  async organizationUpdate(args: OrganizationMutationOrganizationUpdateArgs) {
    let organizationId: string;
    try {
      organizationId = decodeGlobalIdByType(args.organizationId, GlobalIdEntity.Organization);
    } catch {
      const error = organizationUserError("INVALID_ID", "Invalid organization ID", [
        "organizationId",
      ]);
      return { organization: null, operationResults: [], userErrors: [error] };
    }
    const adminContext = this.$ctx.adminContext;
    const actorId = adminContext?.user.id;
    if (!adminContext || !actorId) {
      const error = organizationUserError("UNAUTHENTICATED", "User must be authenticated", null);
      return { organization: null, operationResults: [], userErrors: [error] };
    }
    const context = {
      requestId: this.$ctx.requestId,
      requestTimestamp: this.$ctx.requestTimestamp,
      userId: actorId,
      organizationId,
      projectId: organizationId,
      locale: "en" as const,
    };
    const mapped = mapOrganizationUpdateOperations(
      organizationId,
      actorId,
      context,
      args.operations,
    );
    if (mapped.userErrors.length > 0) {
      return { organization: null, operationResults: [], userErrors: mapped.userErrors };
    }
    const workflowInput: OrganizationAggregateUpdateWorkflowInput = {
      organizationId,
      operations: mapped.operations,
      context,
    };
    const result = await this.$ctx.kernel
      .getServices()
      .broker.runWorkflow<
        OrganizationAggregateUpdateWorkflowResult,
        OrganizationAggregateUpdateWorkflowInput
      >(
        "iam.organizationUpdate",
        workflowInput,
        {
          source: "time-window",
          organizationId,
          actorId,
          resourceId: organizationId,
          operation: "organizationUpdate",
          content: {
            operations: workflowInput.operations.map(organizationOperationSemanticContent),
          },
          requestTimestamp: this.$ctx.requestTimestamp,
          windowMs: 5_000,
        },
        {
          adminContext,
          queueName: IAM_AGGREGATE_MUTATIONS_QUEUE,
          enqueueOptions: {
            queuePartitionKey: `${organizationId}:organization:${organizationId}`,
          },
        },
      );
    return {
      organization: result.organization
        ? await this.resolvers.organization(result.organization.id)
        : null,
      operationResults: await Promise.all(
        result.operationResults.map((operation) =>
          this.mapOrganizationOperationResult(organizationId, operation),
        ),
      ),
      userErrors: result.userErrors,
    };
  }

  private async mapOrganizationOperationResult(
    organizationId: string,
    operation: OrganizationUpdateOperationResult,
  ) {
    const memberValue = operation.member as
      | {
          userId: string;
          role: string;
          domain: string;
          organizationId: string;
        }
      | undefined;
    const member = memberValue
      ? await this.resolvers.member({
          userId: memberValue.userId,
          role: memberValue.role,
          domain: memberValue.domain,
          organizationId: memberValue.organizationId,
        })
      : null;
    const type = organizationOperationType(operation);
    const entityId =
      operation.entityId && operation.type === "fields"
        ? encodeGlobalIdByType(operation.entityId, GlobalIdEntity.Organization)
        : operation.entityId && operation.type === "ownership"
          ? encodeGlobalIdByType(operation.entityId, GlobalIdEntity.User)
          : operation.entityId
            ? encodeGlobalIdByType(operation.entityId, GlobalIdEntity.Member)
            : null;
    return {
      type,
      applied: operation.applied,
      entityId,
      member,
      errors: operation.errors,
    };
  }

  /** Soft-delete the organization aggregate root through its dedicated workflow. */
  async organizationDelete(args: OrganizationMutationOrganizationDeleteArgs) {
    const organizationId = decodeGlobalIdByType(args.organizationId, GlobalIdEntity.Organization);
    const broker = this.$ctx.kernel.getServices().broker;

    const userId = this.$ctx.currentUser?.id ?? this.$ctx.adminContext?.user.id;
    if (!userId) {
      return {
        deletedOrganizationId: null,
        userErrors: [{ code: "UNAUTHORIZED", message: "User must be authenticated", field: null }],
      };
    }
    const workflowInput: OrganizationDeleteWorkflowInput = {
      organizationId,
      context: {
        requestId: this.$ctx.requestId,
        requestTimestamp: this.$ctx.requestTimestamp,
        userId,
        organizationId,
        projectId: organizationId,
        locale: "en",
      },
    };
    let result: OrganizationDeleteResult;
    try {
      result = await broker.runWorkflow<OrganizationDeleteResult, OrganizationDeleteWorkflowInput>(
        "iam.organizationDelete",
        workflowInput,
        {
          source: "time-window",
          organizationId,
          actorId: userId,
          resourceId: organizationId,
          operation: "organizationDelete",
          content: { organizationId },
          requestTimestamp: this.$ctx.requestTimestamp,
          windowMs: 5_000,
        },
        {
          adminContext: this.$ctx.adminContext,
          queueName: IAM_AGGREGATE_MUTATIONS_QUEUE,
          enqueueOptions: {
            queuePartitionKey: `${organizationId}:organization:${organizationId}`,
          },
        },
      );
    } catch (error) {
      if (!(error instanceof AuthorizationError)) {
        throw error;
      }
      return { deletedOrganizationId: null, userErrors: error.errors };
    }

    return {
      deletedOrganizationId: result.deletedOrganizationId
        ? encodeGlobalIdByType(result.deletedOrganizationId, GlobalIdEntity.Organization)
        : null,
      userErrors: result.userErrors.map((e) => ({
        code: e.code ?? "UNKNOWN_ERROR",
        message: e.message,
        field: e.field,
      })),
    };
  }
}

function organizationUserError(
  code: string,
  message: string,
  field: string[] | null,
): OrganizationUserError {
  return { code, message, field };
}

function mapOrganizationUpdateOperations(
  organizationId: string,
  actorId: string,
  context: OrganizationAggregateUpdateWorkflowInput["context"],
  input: OrganizationUpdateInput,
): { operations: OrganizationUpdateOperation[]; userErrors: OrganizationUserError[] } {
  const operations: OrganizationUpdateOperation[] = [];
  const userErrors: OrganizationUserError[] = [];
  if (input.fields) {
    if (
      input.fields.name === undefined &&
      input.fields.displayName === undefined &&
      input.fields.logoId === undefined
    ) {
      userErrors.push(
        organizationUserError(
          "INVALID_INPUT",
          "Organization fields operation must contain at least one field",
          ["operations", "fields"],
        ),
      );
    }
    let nextLogoId: string | null | undefined;
    if (input.fields.logoId !== undefined) {
      if (input.fields.logoId) {
        try {
          nextLogoId = decodeGlobalIdByType(input.fields.logoId, GlobalIdEntity.File);
        } catch {
          nextLogoId = input.fields.logoId;
        }
      } else {
        nextLogoId = null;
      }
    }
    if (
      input.fields.name !== undefined ||
      input.fields.displayName !== undefined ||
      input.fields.logoId !== undefined
    ) {
      operations.push({
        type: "fields",
        fieldPath: ["operations", "fields"],
        command: {
          organizationId,
          name: input.fields.name ?? undefined,
          displayName: input.fields.displayName ?? undefined,
          logoId: nextLogoId,
          nextLogoId,
          context,
        },
      });
    }
  }
  if (input.ownership) {
    try {
      operations.push({
        type: "ownership",
        fieldPath: ["operations", "ownership"],
        command: {
          organizationId,
          newOwnerId: decodeGlobalIdByType(input.ownership.newOwnerId, GlobalIdEntity.User),
        },
      });
    } catch {
      userErrors.push(
        organizationUserError("INVALID_ID", "Invalid new owner ID", [
          "operations",
          "ownership",
          "newOwnerId",
        ]),
      );
    }
  }
  for (const [memberIndex, member] of (input.members ?? []).entries()) {
    const memberPath = ["operations", "members", String(memberIndex)];
    const fieldPath = [
      ...memberPath,
      member.action === "INVITE"
        ? "invite"
        : member.action === "REMOVE"
          ? "remove"
          : member.action === "CHANGE_ROLE"
            ? "changeRole"
            : "removeAccess",
    ];
    const selected =
      member.action === "INVITE"
        ? member.invite
        : member.action === "REMOVE"
          ? member.remove
          : member.action === "CHANGE_ROLE"
            ? member.changeRole
            : member.removeAccess;
    if (!selected) {
      userErrors.push(
        organizationUserError(
          "INVALID_INPUT",
          `Member operation ${member.action} requires its matching input`,
          memberPath,
        ),
      );
      continue;
    }
    try {
      if (member.action === "INVITE" && member.invite) {
        operations.push({
          type: "memberInvite",
          fieldPath,
          command: {
            organizationId,
            invitedBy: actorId,
            email: member.invite.email,
            roles: member.invite.roles,
          },
        });
      } else if (member.action === "REMOVE" && member.remove) {
        operations.push({
          type: "memberRemove",
          fieldPath,
          command: {
            organizationId,
            userId: decodeGlobalIdByType(member.remove.userId, GlobalIdEntity.User),
          },
        });
      } else if (member.action === "CHANGE_ROLE" && member.changeRole) {
        operations.push({
          type: "memberRoleChange",
          fieldPath,
          command: {
            organizationId,
            userId: decodeGlobalIdByType(member.changeRole.userId, GlobalIdEntity.User),
            domain: member.changeRole.domain,
            role: member.changeRole.role,
          },
        });
      } else if (member.removeAccess) {
        operations.push({
          type: "memberAccessRemove",
          fieldPath,
          command: {
            organizationId,
            userId: decodeGlobalIdByType(member.removeAccess.userId, GlobalIdEntity.User),
            domain: member.removeAccess.domain,
          },
        });
      }
    } catch {
      userErrors.push(
        organizationUserError("INVALID_ID", "Invalid member operation user ID", [
          ...fieldPath,
          "userId",
        ]),
      );
    }
  }
  if (operations.length === 0 && userErrors.length === 0) {
    userErrors.push(
      organizationUserError("INVALID_INPUT", "At least one organization operation is required", [
        "operations",
      ]),
    );
  }
  return { operations, userErrors };
}

function organizationOperationSemanticContent(operation: OrganizationUpdateOperation) {
  switch (operation.type) {
    case "fields":
      return {
        type: operation.type,
        name: operation.command.name,
        displayName: operation.command.displayName,
        logoId: operation.command.nextLogoId,
      };
    case "ownership":
      return { type: operation.type, newOwnerId: operation.command.newOwnerId };
    case "memberInvite":
      return {
        type: operation.type,
        email: operation.command.email,
        roles: operation.command.roles,
      };
    case "memberRemove":
      return { type: operation.type, userId: operation.command.userId };
    case "memberRoleChange":
      return {
        type: operation.type,
        userId: operation.command.userId,
        domain: operation.command.domain,
        role: operation.command.role,
      };
    case "memberAccessRemove":
      return {
        type: operation.type,
        userId: operation.command.userId,
        domain: operation.command.domain,
      };
  }
}
