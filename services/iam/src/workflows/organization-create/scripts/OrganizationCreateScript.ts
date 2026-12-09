import {
  BaseScript,
  ZodSchema,
  Transactional,
  ValidationError,
  AuthorizationError,
} from "../../../kernel/BaseScript.js";
import {
  organizationCreateScriptInputSchema,
  type OrganizationCreateScriptParams,
  type OrganizationCreateResult,
} from "../dto/OrganizationCreateDto.js";
import { RolesMeta, roleGrants } from "@zaytra/rbac";
import { ORG_DOMAIN } from "../../../casbin/CasbinService.js";

export class OrganizationCreateScript extends BaseScript<
  OrganizationCreateScriptParams,
  OrganizationCreateResult
> {
  @Transactional()
  @ZodSchema(organizationCreateScriptInputSchema)
  protected async execute(
    params: OrganizationCreateScriptParams,
  ): Promise<OrganizationCreateResult> {
    const { organizationId, name, displayName } = params;
    const userId = this.currentUser.id;

    // Create organization in database
    const result = await this.repository.organization.create({
      id: organizationId,
      name,
      displayName,
    });

    if (!result.success || !result.organization) {
      return {
        organization: null,
        userErrors: [
          {
            code: "ORGANIZATION_CREATE_FAILED",
            message: result.error || "Failed to create organization",
            field: null,
          },
        ],
      };
    }

    const org = result.organization;

    const adminRoleName = "admin";
    const domain = ORG_DOMAIN;

    const organizationRoles = roleGrants("organization");
    const roleKeys = [...organizationRoles.keys()] as Array<keyof typeof RolesMeta.organization>;
    // Batch create all roles in single INSERT
    const roleInputs = roleKeys.map((roleName) => {
      const meta = RolesMeta.organization[roleName];
      return {
        organizationId: org.id,
        domain,
        name: roleName,
        displayName: meta.displayName,
        description: meta.description,
        isSystem: true,
      };
    });

    const createdRolesArray = await this.repository.organization.createRoles(roleInputs);

    const createdRoles = createdRolesArray.reduce(
      (acc, role) => {
        acc[role.name] = role;
        return acc;
      },
      {} as Record<string, (typeof createdRolesArray)[number]>,
    );

    // Batch add all policies in single INSERT
    const allPolicies: Array<{
      role: string;
      domain: typeof ORG_DOMAIN;
      resource: string;
      action: string;
    }> = [];

    for (const [roleName, permissions] of organizationRoles) {
      for (const permission of permissions) {
        allPolicies.push({
          role: roleName,
          domain,
          resource: permission.resource,
          action: permission.action,
        });
      }
    }

    await this.repository.casbin.addPolicies({
      organizationId: org.id,
      policies: allPolicies,
    });

    // Add current user as organization member and owner
    await this.repository.organization.addMember({
      organizationId: org.id,
      userId,
      isOwner: true, // Creator is the owner
    });

    // Create user role assignment in user_role table (assign admin role to creator)
    await this.repository.organization.createUserRole({
      organizationId: org.id,
      userId,
      roleId: createdRoles[adminRoleName].id,
      domain,
      grantedBy: userId,
    });

    // Assign admin role in Casbin for this organization
    await this.repository.casbin.assignRole({
      organizationId: org.id,
      userId,
      role: adminRoleName,
      domain,
      transactional: true,
    });

    // Media asset group is created by OrganizationCreateWorkflow
    // after this transaction commits successfully

    return {
      organization: org,
      userErrors: [],
    };
  }

  protected handleError(error: unknown): OrganizationCreateResult {
    if (error instanceof ValidationError || error instanceof AuthorizationError) {
      return { organization: null, userErrors: error.errors };
    }
    throw error;
  }
}
