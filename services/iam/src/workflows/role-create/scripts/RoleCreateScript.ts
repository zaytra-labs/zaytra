import { AuthorizationError, ValidationError } from "@zaytra/service-runtime";
import type { Domain } from "../../../casbin/CasbinService.js";
import { BaseScript, Transactional } from "../../../kernel/BaseScript.js";
import { RolePermissionPolicy, verifiedRoleActor } from "../../../services/RolePermissionPolicy.js";
import type { RoleCreateResult, RoleCreateWorkflowInput } from "../dto/index.js";

export class RoleCreateScript extends BaseScript<RoleCreateWorkflowInput, RoleCreateResult> {
  @Transactional()
  protected async execute(input: RoleCreateWorkflowInput): Promise<RoleCreateResult> {
    const permissionErrors = await new RolePermissionPolicy(this.repository).validate({
      organizationId: input.organizationId,
      subject: verifiedRoleActor(this.context, input.organizationId),
      domain: input.domain,
      permissions: input.permissions,
      fieldPrefix: ["permissions"],
      requirePermissions: true,
    });
    if (permissionErrors.length > 0) {
      return { role: null, userErrors: permissionErrors };
    }

    const existing = await this.repository.organization.findRole(
      input.organizationId,
      input.domain,
      input.name,
    );
    if (existing) {
      return {
        role: null,
        userErrors: [{ code: "DUPLICATE", message: "Role already exists", field: ["name"] }],
      };
    }
    const role = await this.repository.organization.createRoleIfAbsent({
      organizationId: input.organizationId,
      domain: input.domain,
      name: input.name,
      displayName: input.displayName,
      description: input.description,
      isSystem: false,
    });
    if (!role) {
      return {
        role: null,
        userErrors: [{ code: "DUPLICATE", message: "Role already exists", field: ["name"] }],
      };
    }
    await Promise.all(
      input.permissions.map((permission) =>
        this.repository.casbin.addPolicy({
          organizationId: input.organizationId,
          role: input.name,
          domain: input.domain as Domain,
          resource: permission.resource,
          action: permission.action,
          transactional: true,
        }),
      ),
    );
    return {
      role: {
        id: role.id,
        organizationId: role.organizationId,
        domain: role.domain,
        name: role.name,
      },
      userErrors: [],
    };
  }

  protected handleError(error: unknown): RoleCreateResult {
    if (error instanceof ValidationError || error instanceof AuthorizationError) {
      throw error;
    }
    throw error;
  }
}
