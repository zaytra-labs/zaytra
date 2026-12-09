import {
  ZodSchema,
  AuthorizationError,
  Transactional,
  ValidationError,
} from "@zaytra/service-runtime";
import { z } from "zod";
import { BaseScript } from "../../kernel/BaseScript.js";
import { RolePermissionPolicy } from "../../services/RolePermissionPolicy.js";
import {
  assignRoleInputSchema,
  type AssignRoleParams,
  type AssignRoleResult,
} from "./dto/AssignRoleDto.js";

export interface AssignRoleScriptParams extends AssignRoleParams {
  readonly actorId: string;
}

const assignRoleScriptInputSchema = assignRoleInputSchema.extend({
  actorId: z.string().min(1, "Actor ID is required"),
});

export class AssignRoleScript extends BaseScript<AssignRoleScriptParams, AssignRoleResult> {
  @Transactional()
  @ZodSchema(assignRoleScriptInputSchema)
  protected async execute(params: AssignRoleScriptParams): Promise<AssignRoleResult> {
    const { userId, organizationId, domain, roleName } = params;

    // Find role by name in the domain
    const role = await this.repository.organization.findRoleForUpdate(
      organizationId,
      domain,
      roleName,
    );

    if (!role) {
      return {
        success: false,
        error: `Role "${roleName}" not found in domain "${domain}"`,
      };
    }

    const member = await this.repository.organization.findMemberForUpdate(organizationId, userId);
    if (!member) {
      return {
        success: false,
        error: "User is not a member of this organization",
      };
    }

    const existingAssignment = await this.repository.organization.findUserRoleForUpdate(
      organizationId,
      userId,
      domain,
    );
    if (existingAssignment?.roleId === role.id) {
      return { success: true };
    }
    if (existingAssignment) {
      return {
        success: false,
        error: "User already has a different role in this domain",
      };
    }

    const permissionErrors = await new RolePermissionPolicy(this.repository).validateRoleGrant({
      organizationId,
      subject: params.actorId,
      domain,
      roleName,
      field: ["roleName"],
    });
    const firstPermissionError = permissionErrors[0];
    if (firstPermissionError) {
      return { success: false, error: firstPermissionError.message };
    }

    // Create user role assignment in database
    await this.repository.organization.createUserRole({
      organizationId,
      userId,
      roleId: role.id,
      domain,
      grantedBy: params.actorId,
    });

    // Assign role in Casbin
    await this.repository.casbin.assignRole({
      organizationId,
      userId,
      role: roleName,
      domain,
      transactional: true,
    });

    this.logger.debug(
      { userId, organizationId, domain, roleName },
      "AssignRoleScript: Role assigned successfully",
    );

    return { success: true };
  }

  protected handleError(error: unknown): AssignRoleResult {
    if (error instanceof AuthorizationError || error instanceof ValidationError) {
      return {
        success: false,
        error: error.message,
      };
    }
    throw error;
  }
}
