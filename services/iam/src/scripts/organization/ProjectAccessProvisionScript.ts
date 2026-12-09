import type { IAM } from "@zaytra/broker-contracts";
import { Transactional } from "@zaytra/service-runtime";
import type { Domain, Resource } from "../../casbin/CasbinService.js";
import { BaseScript } from "../../kernel/BaseScript.js";

/* eslint-disable no-await-in-loop -- IAM role provisioning is intentionally ordered. */

export interface ProjectAccessProvisionResult extends IAM.ProvisionProjectAccessResult {
  readonly affectedRoleNames: readonly string[];
}

export class ProjectAccessProvisionScript extends BaseScript<
  IAM.ProvisionProjectAccessParams,
  ProjectAccessProvisionResult
> {
  @Transactional()
  protected async execute(
    input: IAM.ProvisionProjectAccessParams,
  ): Promise<ProjectAccessProvisionResult> {
    const domain = `project:${input.projectId}` as Domain;
    for (const roleConfig of input.roles) {
      const role =
        (await this.repository.organization.findRole(
          input.organizationId,
          domain,
          roleConfig.name,
        )) ??
        (await this.repository.organization.createRole({
          organizationId: input.organizationId,
          domain,
          name: roleConfig.name,
          displayName: roleConfig.displayName,
          description: roleConfig.description,
          isSystem: true,
        }));
      for (const permission of roleConfig.permissions) {
        await this.repository.casbin.addPolicy({
          organizationId: input.organizationId,
          role: roleConfig.name,
          domain,
          resource: permission.resource as Resource,
          action: permission.action,
          transactional: true,
        });
      }
      if (roleConfig.name === "admin") {
        const assignment = await this.repository.organization.findUserRole(
          input.organizationId,
          input.userId,
          domain,
        );
        if (assignment && assignment.roleId !== role.id) {
          throw new Error("Project administrator already has a different role assignment");
        }
        if (!assignment) {
          await this.repository.organization.createUserRole({
            organizationId: input.organizationId,
            userId: input.userId,
            roleId: role.id,
            domain,
            grantedBy: input.userId,
          });
        }
        await this.repository.casbin.assignRole({
          organizationId: input.organizationId,
          userId: input.userId,
          role: roleConfig.name,
          domain,
          transactional: true,
        });
      }
    }
    return { success: true, affectedRoleNames: input.roles.map(({ name }) => name) };
  }

  protected handleError(error: unknown): ProjectAccessProvisionResult {
    throw error;
  }
}
