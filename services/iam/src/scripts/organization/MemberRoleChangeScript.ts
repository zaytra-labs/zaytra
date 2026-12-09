import { BaseScript, ZodSchema, Transactional, ValidationError } from "../../kernel/BaseScript.js";
import { AuthorizationError } from "@zaytra/service-runtime";
import { z } from "zod";
import type { Domain } from "../../casbin/CasbinService.js";
import { RolePermissionPolicy } from "../../services/RolePermissionPolicy.js";
import {
  memberRoleChangeInputSchema,
  type MemberRoleChangeParams,
  type MemberRoleChangeResult,
} from "./dto/MemberRoleChangeDto.js";

export interface MemberRoleChangeScriptParams extends MemberRoleChangeParams {
  readonly actorId: string;
}

const memberRoleChangeScriptInputSchema = memberRoleChangeInputSchema.extend({
  actorId: z.string().min(1, "Actor ID is required"),
});

/**
 * MemberRoleChangeScript - Change member's role in the organization
 *
 * Owner's role cannot be changed - use OwnershipTransferScript instead.
 */
export class MemberRoleChangeScript extends BaseScript<
  MemberRoleChangeScriptParams,
  MemberRoleChangeResult
> {
  @Transactional()
  @ZodSchema(memberRoleChangeScriptInputSchema)
  protected async execute(params: MemberRoleChangeScriptParams): Promise<MemberRoleChangeResult> {
    const { organizationId, userId, domain, role } = params;

    if (params.actorId === userId) {
      return {
        member: null,
        userErrors: [
          {
            code: "FORBIDDEN",
            message: "Users cannot change their own role",
            field: ["userId"],
          },
        ],
      };
    }

    const initialAssignment = await this.repository.organization.findUserRole(
      organizationId,
      userId,
      domain,
    );
    if (!initialAssignment) {
      return {
        member: null,
        userErrors: [
          {
            code: "MEMBER_NOT_FOUND",
            message: "User does not have a role in this domain",
            field: ["userId"],
          },
        ],
      };
    }

    const lockedRoles = await this.repository.organization.findRolesForAssignmentUpdate(
      organizationId,
      domain,
      role,
      initialAssignment.roleId,
    );
    const member = await this.repository.organization.findMemberForUpdate(organizationId, userId);
    if (!member) {
      return memberNotFound();
    }
    if (member.isOwner) {
      return {
        member: null,
        userErrors: [
          {
            code: "CANNOT_CHANGE_OWNER_ROLE",
            message: "Cannot change organization owner's role. Transfer ownership first.",
            field: ["userId"],
          },
        ],
      };
    }
    const targetRole = lockedRoles.find(
      (candidate) => candidate.domain === domain && candidate.name === role,
    );
    if (!targetRole) {
      return {
        member: null,
        userErrors: [
          {
            code: "ROLE_NOT_FOUND",
            message: `Role '${role}' not found in domain '${domain}'`,
            field: ["role"],
          },
        ],
      };
    }
    const currentRole = lockedRoles.find(
      (candidate) => candidate.id === initialAssignment.roleId && candidate.domain === domain,
    );
    const existingUserRole = await this.repository.organization.findUserRoleForUpdate(
      organizationId,
      userId,
      domain,
    );
    if (!currentRole || !existingUserRole) {
      return memberNotFound();
    }
    if (existingUserRole.roleId !== currentRole.id) {
      throw new Error("Member role changed concurrently");
    }
    if (currentRole.id === targetRole.id) {
      return success(organizationId, userId, domain, targetRole.name);
    }

    if (
      domain === "org" &&
      currentRole.isSystem &&
      currentRole.name === "admin" &&
      targetRole.name !== "admin"
    ) {
      const adminCount = await this.repository.organization.countUserRolesByRoleId(
        organizationId,
        currentRole.id,
      );
      if (adminCount <= 1) {
        return {
          member: null,
          userErrors: [
            {
              code: "CANNOT_CHANGE_LAST_ADMIN_ROLE",
              message: "Cannot change the last organization administrator's role",
              field: ["userId"],
            },
          ],
        };
      }
    }

    const permissionErrors = await new RolePermissionPolicy(this.repository).validateRoleGrant({
      organizationId,
      subject: params.actorId,
      domain,
      roleName: targetRole.name,
      field: ["role"],
    });
    if (permissionErrors.length > 0) {
      return { member: null, userErrors: [...permissionErrors] };
    }

    // Update user role in database
    const updatedAssignment = await this.repository.organization.updateUserRole(
      existingUserRole.id,
      targetRole.id,
    );
    if (!updatedAssignment) {
      throw new Error("Member role assignment disappeared during update");
    }

    // Update casbin - remove old role and assign new one
    await this.repository.casbin.removeRole({
      organizationId,
      userId,
      role: currentRole.name,
      domain: domain as Domain,
      transactional: true,
    });

    await this.repository.casbin.assignRole({
      organizationId,
      userId,
      role,
      domain: domain as Domain,
      transactional: true,
    });

    return success(organizationId, userId, domain, targetRole.name);
  }

  protected handleError(error: unknown): MemberRoleChangeResult {
    if (error instanceof ValidationError) {
      return {
        member: null,
        userErrors: error.errors,
      };
    }

    if (error instanceof AuthorizationError) {
      return {
        member: null,
        userErrors: [
          {
            code: "FORBIDDEN",
            message: error.message,
            field: [],
          },
        ],
      };
    }

    throw error;
  }
}

function memberNotFound(): MemberRoleChangeResult {
  return {
    member: null,
    userErrors: [
      {
        code: "MEMBER_NOT_FOUND",
        message: "User does not have a role in this domain",
        field: ["userId"],
      },
    ],
  };
}

function success(
  organizationId: string,
  userId: string,
  domain: string,
  role: string,
): MemberRoleChangeResult {
  return {
    member: { userId, role, domain, organizationId },
    userErrors: [],
  };
}
