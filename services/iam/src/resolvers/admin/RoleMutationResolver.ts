import { AuthorizationError } from "@zaytra/service-runtime";
import { ZodResolver } from "@zaytra/graphql-resolver";
import {
  decodeGlobalIdByType,
  encodeGlobalIdByType,
  GlobalIdEntity,
} from "@zaytra/graphql-global-id";
import { IAMType } from "./IAMType.js";
import type { ServiceContext } from "../../context/types.js";
import {
  IAM_AGGREGATE_MUTATIONS_QUEUE,
  type RoleCreateResult,
  type RoleCreateWorkflowInput,
  type RoleDeleteResult,
  type RoleDeleteWorkflowInput,
  type RoleUpdateOperation,
  type RoleUpdateOperationResult,
  type RoleUpdateWorkflowInput,
  type RoleUpdateWorkflowResult,
} from "../../workflows/index.js";
import type {
  RoleCreateInput,
  RoleMutationRoleDeleteArgs,
  RoleMutationRoleUpdateArgs,
  RoleUpdateInput,
} from "../../api/graphql-admin/generated/types.js";
import { RoleCreateInputSchema } from "../../api/graphql-admin/generated/schemas.js";
import { RoleOperationType } from "../../api/graphql-admin/generated/types.js";

type RoleUserError = { code: string; message: string; field: string[] | null };

/** RoleMutation namespace resolver. */
export class RoleMutationResolver extends IAMType<Record<string, never>> {
  @ZodResolver(RoleCreateInputSchema())
  async roleCreate(args: { input: RoleCreateInput }) {
    const input = args.input;
    const organizationId = decodeGlobalIdByType(input.organizationId, GlobalIdEntity.Organization);
    const adminContext = this.$ctx.adminContext;
    const actorId = adminContext?.user.id;
    if (!adminContext || !actorId) {
      return {
        role: null,
        userErrors: [userError("UNAUTHENTICATED", "User must be authenticated", null)],
      };
    }
    const validationErrors = validateRoleCreate(input);
    if (validationErrors.length > 0) {
      return { role: null, userErrors: validationErrors };
    }
    const workflowInput: RoleCreateWorkflowInput = {
      organizationId,
      domain: input.domain,
      name: input.name,
      displayName: input.displayName,
      description: input.description ?? undefined,
      permissions: input.permissions,
      context: roleWorkflowContext(this.$ctx, organizationId, actorId),
    };
    try {
      const result = await this.$ctx.kernel
        .getServices()
        .broker.runWorkflow<RoleCreateResult, RoleCreateWorkflowInput>(
          "iam.roleCreate",
          workflowInput,
          {
            source: "time-window",
            organizationId,
            actorId,
            resourceId: `${organizationId}:${input.domain}:${input.name}`,
            operation: "roleCreate",
            content: {
              domain: input.domain,
              name: input.name,
              displayName: input.displayName,
              description: input.description,
              permissions: input.permissions,
            },
            requestTimestamp: this.$ctx.requestTimestamp,
            windowMs: 5_000,
          },
          {
            adminContext,
          },
        );
      return {
        role: result.role
          ? await this.resolvers.role({
              organizationId: result.role.organizationId,
              domain: result.role.domain,
              name: result.role.name,
            })
          : null,
        userErrors: mapErrors(result.userErrors),
      };
    } catch (error) {
      if (error instanceof AuthorizationError) {
        return { role: null, userErrors: mapErrors(error.errors) };
      }
      throw error;
    }
  }

  async roleUpdate(args: RoleMutationRoleUpdateArgs) {
    let organizationId: string;
    let roleId: string;
    try {
      organizationId = decodeGlobalIdByType(args.organizationId, GlobalIdEntity.Organization);
      roleId = decodeGlobalIdByType(args.roleId, GlobalIdEntity.Role);
    } catch {
      const error = userError("INVALID_ID", "Invalid role scope", null);
      return { role: null, operationResults: [], userErrors: [error] };
    }
    const mapped = mapRoleUpdateOperations(args.operations);
    if (mapped.userErrors.length > 0) {
      return { role: null, operationResults: [], userErrors: mapped.userErrors };
    }
    const adminContext = this.$ctx.adminContext;
    const actorId = adminContext?.user.id;
    if (!adminContext || !actorId) {
      const error = userError("UNAUTHENTICATED", "User must be authenticated", null);
      return { role: null, operationResults: [], userErrors: [error] };
    }
    const workflowInput: RoleUpdateWorkflowInput = {
      organizationId,
      roleId,
      operations: mapped.operations,
      context: roleWorkflowContext(this.$ctx, organizationId, actorId),
    };
    try {
      const result = await this.$ctx.kernel
        .getServices()
        .broker.runWorkflow<RoleUpdateWorkflowResult, RoleUpdateWorkflowInput>(
          "iam.roleUpdate",
          workflowInput,
          {
            source: "time-window",
            organizationId,
            actorId,
            resourceId: roleId,
            operation: "roleUpdate",
            content: { operations: workflowInput.operations },
            requestTimestamp: this.$ctx.requestTimestamp,
            windowMs: 5_000,
          },
          {
            adminContext,
            queueName: IAM_AGGREGATE_MUTATIONS_QUEUE,
            enqueueOptions: { queuePartitionKey: `${organizationId}:role:${roleId}` },
          },
        );
      return {
        role: result.role
          ? await this.resolvers.role({
              organizationId: result.role.organizationId,
              domain: result.role.domain,
              name: result.role.name,
            })
          : null,
        operationResults: result.operationResults.map(mapRoleOperationResult),
        userErrors: mapErrors(result.userErrors),
      };
    } catch (error) {
      if (error instanceof AuthorizationError) {
        return { role: null, operationResults: [], userErrors: mapErrors(error.errors) };
      }
      throw error;
    }
  }

  async roleDelete(args: RoleMutationRoleDeleteArgs) {
    let organizationId: string;
    let roleId: string;
    try {
      organizationId = decodeGlobalIdByType(args.organizationId, GlobalIdEntity.Organization);
      roleId = decodeGlobalIdByType(args.roleId, GlobalIdEntity.Role);
    } catch {
      return {
        deletedRoleId: null,
        userErrors: [userError("INVALID_ID", "Invalid role scope", null)],
      };
    }
    const adminContext = this.$ctx.adminContext;
    const actorId = adminContext?.user.id;
    if (!adminContext || !actorId) {
      return {
        deletedRoleId: null,
        userErrors: [userError("UNAUTHENTICATED", "User must be authenticated", null)],
      };
    }
    const workflowInput: RoleDeleteWorkflowInput = {
      organizationId,
      roleId,
      context: roleWorkflowContext(this.$ctx, organizationId, actorId),
    };
    try {
      const result = await this.$ctx.kernel
        .getServices()
        .broker.runWorkflow<RoleDeleteResult, RoleDeleteWorkflowInput>(
          "iam.roleDelete",
          workflowInput,
          {
            source: "time-window",
            organizationId,
            actorId,
            resourceId: roleId,
            operation: "roleDelete",
            content: { roleId },
            requestTimestamp: this.$ctx.requestTimestamp,
            windowMs: 5_000,
          },
          {
            adminContext,
            queueName: IAM_AGGREGATE_MUTATIONS_QUEUE,
            enqueueOptions: { queuePartitionKey: `${organizationId}:role:${roleId}` },
          },
        );
      return {
        deletedRoleId: result.deletedRoleId
          ? encodeGlobalIdByType(result.deletedRoleId, GlobalIdEntity.Role)
          : null,
        userErrors: mapErrors(result.userErrors),
      };
    } catch (error) {
      if (error instanceof AuthorizationError) {
        return { deletedRoleId: null, userErrors: mapErrors(error.errors) };
      }
      throw error;
    }
  }
}

function roleWorkflowContext(context: ServiceContext, organizationId: string, actorId: string) {
  return {
    requestId: context.requestId,
    requestTimestamp: context.requestTimestamp,
    userId: actorId,
    organizationId,
    projectId: organizationId,
    locale: "en",
  };
}

function mapRoleUpdateOperations(input: RoleUpdateInput): {
  operations: RoleUpdateOperation[];
  userErrors: RoleUserError[];
} {
  const operations: RoleUpdateOperation[] = [];
  const userErrors: RoleUserError[] = [];
  if (input.displayName != null || input.description != null) {
    if (
      input.displayName != null &&
      (input.displayName.length < 1 || input.displayName.length > 128)
    ) {
      userErrors.push(
        userError("INVALID_INPUT", "Display name must contain 1 to 128 characters", [
          "operations",
          "displayName",
        ]),
      );
    }
    if (input.description != null && input.description.length > 512) {
      userErrors.push(
        userError("INVALID_INPUT", "Description must contain at most 512 characters", [
          "operations",
          "description",
        ]),
      );
    }
    operations.push({
      type: "fields",
      displayName: input.displayName ?? undefined,
      description: input.description ?? undefined,
      meta: { fieldPrefix: ["operations"] },
    });
  }
  if (input.permissions != null) {
    const seen = new Set<string>();
    input.permissions.forEach((permission, index) => {
      const key = `${permission.resource}:${permission.action}`;
      if (!permission.resource) {
        userErrors.push(
          userError("INVALID_INPUT", "Permission resource is required", [
            "operations",
            "permissions",
            String(index),
            "resource",
          ]),
        );
      } else if (seen.has(key)) {
        userErrors.push(
          userError("INVALID_INPUT", "Duplicate role permission", [
            "operations",
            "permissions",
            String(index),
          ]),
        );
      }
      seen.add(key);
    });
    operations.push({
      type: "permissions",
      permissions: input.permissions,
      meta: { fieldPrefix: ["operations", "permissions"] },
    });
  }
  if (operations.length === 0) {
    userErrors.push(
      userError("INVALID_INPUT", "At least one role operation is required", ["operations"]),
    );
  }
  return { operations, userErrors };
}

function validateRoleCreate(input: RoleCreateInput): RoleUserError[] {
  const errors: RoleUserError[] = [];
  if (!/^[a-z0-9_-]{1,64}$/.test(input.name)) {
    errors.push(userError("INVALID_INPUT", "Invalid role name", ["input", "name"]));
  }
  if (input.displayName.length < 1 || input.displayName.length > 128) {
    errors.push(userError("INVALID_INPUT", "Invalid role display name", ["input", "displayName"]));
  }
  if ((input.description?.length ?? 0) > 512) {
    errors.push(
      userError("INVALID_INPUT", "Role description is too long", ["input", "description"]),
    );
  }
  if (input.permissions.length === 0) {
    errors.push(
      userError("INVALID_INPUT", "At least one permission is required", ["input", "permissions"]),
    );
  }
  const seenPermissions = new Set<string>();
  input.permissions.forEach((permission, index) => {
    const key = `${permission.resource}:${permission.action}`;
    if (!permission.resource) {
      errors.push(
        userError("INVALID_INPUT", "Permission resource is required", [
          "input",
          "permissions",
          String(index),
          "resource",
        ]),
      );
    } else if (seenPermissions.has(key)) {
      errors.push(
        userError("INVALID_INPUT", "Duplicate role permission", [
          "input",
          "permissions",
          String(index),
        ]),
      );
    }
    seenPermissions.add(key);
  });
  return errors;
}

function mapRoleOperationResult(result: RoleUpdateOperationResult) {
  return {
    type: result.type === "fields" ? RoleOperationType.Fields : RoleOperationType.Permissions,
    applied: result.applied,
    entityId: result.entityId ? encodeGlobalIdByType(result.entityId, GlobalIdEntity.Role) : null,
    errors: mapErrors(result.errors),
  };
}

function mapErrors(
  errors: readonly { code?: string | null; message: string; field?: readonly string[] | null }[],
) {
  return errors.map((error) => ({
    code: error.code ?? "UNKNOWN_ERROR",
    message: error.message,
    field: error.field ? [...error.field] : null,
  }));
}

function userError(code: string, message: string, field: string[] | null): RoleUserError {
  return { code, message, field };
}
