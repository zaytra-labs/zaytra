import { BaseScript, ZodSchema, Transactional, ValidationError } from "../../kernel/BaseScript.js";
import { AuthorizationError, type UserError } from "@zaytra/service-runtime";
import {
  InvitedMember,
  memberInviteInputSchema,
  type MemberInviteParams,
  type MemberInviteResult,
} from "./dto/MemberInviteDto.js";
import type { Domain } from "../../casbin/CasbinService.js";
import { RolePermissionPolicy } from "../../services/RolePermissionPolicy.js";

/**
 * MemberInviteScript - Invite a user to organization with role assignments
 *
 * Flow:
 * 1. Check authorization (org.members:write required)
 * 2. Find user by email (must exist in system)
 * 3. Add user as organization member (if not already)
 * 4. For each role assignment:
 *    - Find role in the specified domain
 *    - Create user_role record
 *    - Assign role in Casbin
 * 5. Return the first role assignment as the member result
 */
export class MemberInviteScript extends BaseScript<MemberInviteParams, MemberInviteResult> {
  @Transactional()
  @ZodSchema(memberInviteInputSchema)
  protected async execute(params: MemberInviteParams): Promise<MemberInviteResult> {
    const { organizationId, invitedBy, email, roles } = params;

    // 1. Find user by email
    const user = await this.repository.user.findByEmail(email);
    if (!user) {
      return {
        member: null,
        userErrors: [
          {
            code: "USER_NOT_FOUND",
            message: `User with email "${email}" not found. User must sign up first.`,
            field: ["email"],
          },
        ],
      };
    }

    // 2. Reject an existing membership before validating or writing assignments.
    const existingMember = await this.repository.organization.findMember(organizationId, user.id);

    if (existingMember) {
      return alreadyMember(email);
    }

    const duplicateDomains = roles.filter(
      ({ domain }, index) => roles.findIndex((candidate) => candidate.domain === domain) !== index,
    );
    if (duplicateDomains.length > 0) {
      return {
        member: null,
        userErrors: [
          {
            code: "DUPLICATE_DOMAIN",
            message: `Only one role may be assigned in domain "${duplicateDomains[0]!.domain}"`,
            field: ["roles"],
          },
        ],
      };
    }

    // Validate every assignment before the first write.
    const permissionPolicy = new RolePermissionPolicy(this.repository);
    const roleValidations = await Promise.all(
      roles.map(async (roleAssignment, index) => {
        const targetRole = await this.repository.organization.findRoleForUpdate(
          organizationId,
          roleAssignment.domain,
          roleAssignment.role,
        );
        if (!targetRole) {
          const error: UserError = {
            code: "ROLE_NOT_FOUND",
            message: `Role "${roleAssignment.role}" not found in domain "${roleAssignment.domain}"`,
            field: ["roles", String(index)],
          };
          return { roleAssignment, targetRole, errors: [error] };
        }
        const errors = await permissionPolicy.validateRoleGrant({
          organizationId,
          subject: invitedBy,
          domain: roleAssignment.domain,
          roleName: roleAssignment.role,
          field: ["roles", String(index)],
        });
        return { roleAssignment, targetRole, errors };
      }),
    );
    const roleErrors = roleValidations.flatMap(({ errors }) => errors);
    if (roleErrors.length > 0) {
      return { member: null, userErrors: roleErrors };
    }
    const resolvedRoles = roleValidations.flatMap(({ roleAssignment, targetRole }) =>
      targetRole ? [{ roleAssignment, targetRole }] : [],
    );

    const addedMember = await this.repository.organization.addMemberIfAbsent({
      organizationId,
      userId: user.id,
      invitedBy,
    });
    if (!addedMember) {
      return alreadyMember(email);
    }

    // 3. Assign the prevalidated roles atomically with the membership.
    const assignments = await Promise.all(
      resolvedRoles.map(async ({ roleAssignment, targetRole }) => {
        const { domain, role: roleName } = roleAssignment;
        const userRole = await this.repository.organization.createUserRole({
          organizationId,
          userId: user.id,
          roleId: targetRole.id,
          domain,
          grantedBy: invitedBy,
        });
        await this.repository.casbin.assignRole({
          organizationId,
          userId: user.id,
          role: roleName,
          domain: domain as Domain,
          transactional: true,
        });

        this.logger.debug(
          { userId: user.id, organizationId, domain, roleName },
          "MemberInviteScript: Role assigned successfully",
        );
        return {
          id: userRole.id,
          userId: user.id,
          role: roleName,
          domain,
          organizationId,
          grantedAt: userRole.grantedAt,
          grantedBy: userRole.grantedBy,
        };
      }),
    );
    const firstAssignment: InvitedMember | null = assignments[0] ?? null;

    if (!firstAssignment) {
      throw new Error("Validated member invitation produced no role assignments");
    }

    return {
      member: firstAssignment,
      userErrors: [],
    };
  }

  protected handleError(error: unknown): MemberInviteResult {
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

function alreadyMember(email: string): MemberInviteResult {
  return {
    member: null,
    userErrors: [
      {
        code: "USER_ALREADY_MEMBER",
        message: `User with email "${email}" is already a member of the organization.`,
        field: ["email"],
      },
    ],
  };
}
