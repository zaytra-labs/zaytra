import { AuthorizationError, ValidationError } from "@zaytra/service-runtime";
import type { Domain } from "../../../casbin/CasbinService.js";
import { BaseScript, Transactional } from "../../../kernel/BaseScript.js";
import type { RoleDeleteResult, RoleDeleteWorkflowInput } from "../dto/index.js";

export class RoleDeleteScript extends BaseScript<RoleDeleteWorkflowInput, RoleDeleteResult> {
  @Transactional()
  protected async execute(input: RoleDeleteWorkflowInput): Promise<RoleDeleteResult> {
    const existing = await this.repository.organization.findRoleByIdForUpdate(
      input.organizationId,
      input.roleId,
    );
    if (!existing) {
      return {
        deletedRoleId: null,
        userErrors: [{ code: "NOT_FOUND", message: "Role not found", field: ["roleId"] }],
      };
    }
    if (existing.isSystem) {
      return {
        deletedRoleId: null,
        userErrors: [
          { code: "SYSTEM_ROLE", message: "Cannot delete system role", field: ["roleId"] },
        ],
      };
    }
    await this.repository.casbin.removeRolePolicies({
      organizationId: input.organizationId,
      role: existing.name,
      domain: existing.domain as Domain,
      transactional: true,
    });
    await this.repository.casbin.removeRoleAssignments({
      organizationId: input.organizationId,
      role: existing.name,
      domain: existing.domain as Domain,
      transactional: true,
    });
    const affectedUserIds = await this.repository.organization.deleteUserRolesByRoleId(
      input.organizationId,
      input.roleId,
    );
    const deleted = await this.repository.organization.deleteRole(
      input.organizationId,
      input.roleId,
    );
    return {
      deletedRoleId: deleted ? input.roleId : null,
      deletedRoleName: deleted?.name,
      affectedUserIds,
      userErrors: [],
    };
  }

  protected handleError(error: unknown): RoleDeleteResult {
    if (error instanceof ValidationError || error instanceof AuthorizationError) {
      throw error;
    }
    throw error;
  }
}
