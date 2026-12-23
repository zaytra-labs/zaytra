import { projectCapacity } from "../../../repositories/organization/capacity.js";
import { BaseScript, Transactional } from "../../../kernel/BaseScript.js";
import { projectCommand } from "../../mutationAuthorization.js";
import { RolesMeta } from "@zaytra/rbac";
import { nameTaken } from "../../../services/project/projectErrors.js";
import type { ProjectCreateParams, ProjectCreateResult } from "../dto/index.js";

export class ProjectCreateScript extends BaseScript<ProjectCreateParams, ProjectCreateResult> {
  @Transactional()
  protected async execute({
    context,
    identity,
    access,
  }: ProjectCreateParams): Promise<ProjectCreateResult> {
    const { project } = this.repository;
    const { organizationId, projectId, userId } = context;
    const decision = await projectCommand(
      this.repository,
      this.context,
      context,
      access,
      "projectCreate",
    );
    if (decision.kind === "rejected") {
      return { projectId: null, applied: false, userErrors: [decision.error] };
    }
    const capacity = await projectCapacity(
      this.repository.txManager.getConnection(),
      organizationId,
    );
    if (capacity) {
      return {
        projectId: null,
        applied: false,
        userErrors: [{ code: capacity, message: "Project capacity unavailable", field: null }],
      };
    }
    const { catalog } = decision.policy;
    const created = await project.create({ id: projectId, organizationId, ...identity });
    if (!created) {
      return nameTaken(["input"]);
    }
    const scope = { kind: "project", organizationId, projectId } as const;
    const roles = await this.repository.role.createRoles(
      scope,
      catalog.roleNames("project").map((name) => {
        const meta = RolesMeta.project[name as keyof typeof RolesMeta.project];
        return {
          name,
          displayName: meta?.displayName ?? name,
          description: meta?.description,
        };
      }),
      catalog,
    );
    const admin = roles.find((role) => role.name === "admin");
    if (!admin) {
      throw new Error("Missing project administrator role");
    }
    await this.repository.role.createUserRole({
      scope,
      userId,
      roleId: admin.id,
      grantedBy: userId,
    });
    return { projectId, applied: true, userErrors: [] };
  }

  protected handleError(error: unknown): never {
    throw error;
  }
}
