import { AuthorizationError, ValidationError, type UserError } from "@zaytra/service-runtime";
import type { Domain } from "../../../casbin/CasbinService.js";
import { BaseScript, Transactional } from "../../../kernel/BaseScript.js";
import { RolePermissionPolicy, verifiedRoleActor } from "../../../services/RolePermissionPolicy.js";
import type {
  RoleUpdateOperationResult,
  RoleUpdateScriptInput,
  RoleUpdateScriptResult,
} from "../dto/index.js";

export class RoleUpdateScript extends BaseScript<RoleUpdateScriptInput, RoleUpdateScriptResult> {
  @Transactional()
  protected async execute(input: RoleUpdateScriptInput): Promise<RoleUpdateScriptResult> {
    const existingRole = await this.repository.organization.findRoleByIdForUpdate(
      input.organizationId,
      input.roleId,
    );
    if (!existingRole) {
      return failure(input, "NOT_FOUND", "Role not found", ["roleId"]);
    }
    if (existingRole.isSystem) {
      return failure(input, "SYSTEM_ROLE", "Cannot modify system role", ["roleId"]);
    }

    const fields = input.operations.find((operation) => operation.type === "fields");
    const permissions = input.operations.find((operation) => operation.type === "permissions");
    if (permissions) {
      const permissionErrors = await new RolePermissionPolicy(this.repository).validate({
        organizationId: input.organizationId,
        subject: verifiedRoleActor(this.context, input.organizationId),
        domain: existingRole.domain,
        permissions: permissions.permissions,
        fieldPrefix: permissions.meta.fieldPrefix,
        requirePermissions: false,
      });
      if (permissionErrors.length > 0) {
        return failureWithErrors(input, permissionErrors);
      }
    }
    const fieldChanges = fields
      ? [
          ...(fields.displayName !== undefined && fields.displayName !== existingRole.displayName
            ? ["displayName"]
            : []),
          ...(fields.description !== undefined && fields.description !== existingRole.description
            ? ["description"]
            : []),
        ]
      : [];

    let permissionsChanged = false;
    if (permissions) {
      const current = await this.repository.casbin.getPersistedPoliciesForRoleInDomain(
        input.organizationId,
        existingRole.name,
        existingRole.domain as Domain,
      );
      const currentKeys = current.map((policy) => `${policy.resource}:${policy.action}`).sort();
      const requestedKeys = permissions.permissions
        .map((permission) => `${permission.resource}:${permission.action}`)
        .sort();
      permissionsChanged =
        currentKeys.length !== requestedKeys.length ||
        currentKeys.some((key, index) => key !== requestedKeys[index]);
    }

    if (fieldChanges.length > 0 && fields) {
      await this.repository.organization.updateRole(input.organizationId, input.roleId, {
        displayName: fields.displayName,
        description: fields.description,
      });
    }
    if (permissions && permissionsChanged) {
      await this.repository.casbin.removeRolePolicies({
        organizationId: input.organizationId,
        role: existingRole.name,
        domain: existingRole.domain as Domain,
        transactional: true,
      });
      await Promise.all(
        permissions.permissions.map((permission) =>
          this.repository.casbin.addPolicy({
            organizationId: input.organizationId,
            role: existingRole.name,
            domain: existingRole.domain as Domain,
            resource: permission.resource,
            action: permission.action,
            transactional: true,
          }),
        ),
      );
    }

    const results: RoleUpdateOperationResult[] = input.operations.map((operation) => ({
      type: operation.type,
      applied: operation.type === "fields" ? fieldChanges.length > 0 : permissionsChanged,
      entityId: input.roleId,
      errors: [],
    }));
    const operations = input.operations.flatMap((operation, position) => {
      const paths =
        operation.type === "fields" ? fieldChanges : permissionsChanged ? ["permissions"] : [];
      return paths.length > 0
        ? [
            {
              position,
              type: operation.type,
              action: "UPDATE" as const,
              changes: paths.map((path) => ({ path, kind: "SET" as const })),
            },
          ]
        : [];
    });
    return {
      role: {
        organizationId: input.organizationId,
        domain: existingRole.domain,
        name: existingRole.name,
      },
      results,
      changes: { roleName: existingRole.name, roleDomain: existingRole.domain, operations },
    };
  }

  protected handleError(error: unknown): RoleUpdateScriptResult {
    if (error instanceof ValidationError || error instanceof AuthorizationError) {
      throw error;
    }
    throw error;
  }
}

function failure(
  input: RoleUpdateScriptInput,
  code: string,
  message: string,
  field: string[],
): RoleUpdateScriptResult {
  const errors = [{ code, message, field }];
  return {
    role: null,
    results: input.operations.map((operation) => ({
      type: operation.type,
      applied: false,
      errors,
    })),
    changes: { operations: [] },
  };
}

function failureWithErrors(
  input: RoleUpdateScriptInput,
  errors: readonly UserError[],
): RoleUpdateScriptResult {
  return {
    role: null,
    results: input.operations.map((operation) => ({
      type: operation.type,
      applied: false,
      errors,
    })),
    changes: { operations: [] },
  };
}
