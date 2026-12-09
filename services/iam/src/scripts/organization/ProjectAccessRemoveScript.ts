import type { IAM } from "@zaytra/broker-contracts";
import { Transactional } from "@zaytra/service-runtime";
import type { Domain } from "../../casbin/CasbinService.js";
import { BaseScript } from "../../kernel/BaseScript.js";

/* eslint-disable no-await-in-loop -- Compensation removes durable state deterministically. */

export interface ProjectAccessRemoveResult extends IAM.RemoveProjectAccessResult {
  readonly affectedUserIds: readonly string[];
  readonly affectedRoleNames: readonly string[];
}

export class ProjectAccessRemoveScript extends BaseScript<
  IAM.RemoveProjectAccessParams,
  ProjectAccessRemoveResult
> {
  @Transactional()
  protected async execute(
    input: IAM.RemoveProjectAccessParams,
  ): Promise<ProjectAccessRemoveResult> {
    const domain = `project:${input.projectId}` as Domain;
    const [roles, assignments] = await Promise.all([
      this.repository.organization.getRolesByDomain(input.organizationId, domain),
      this.repository.organization.getUserRolesByDomain(input.organizationId, domain),
    ]);

    for (const assignment of assignments) {
      await this.repository.casbin.removeAllRolesInDomain({
        organizationId: input.organizationId,
        userId: assignment.userId,
        domain,
        transactional: true,
      });
    }
    for (const role of roles) {
      await this.repository.casbin.removeRolePolicies({
        organizationId: input.organizationId,
        role: role.name,
        domain,
        transactional: true,
      });
    }
    await this.repository.organization.deleteRolesByDomain(input.organizationId, domain);
    return {
      success: true,
      affectedUserIds: assignments.map(({ userId }) => userId),
      affectedRoleNames: roles.map(({ name }) => name),
    };
  }

  protected handleError(error: unknown): ProjectAccessRemoveResult {
    throw error;
  }
}
