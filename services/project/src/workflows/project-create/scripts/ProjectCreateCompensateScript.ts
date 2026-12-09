import { BaseScript } from "../../../kernel/BaseScript.js";
import type { ProjectCreateCompensateInput } from "../dto/index.js";

export class ProjectCreateCompensateScript extends BaseScript<ProjectCreateCompensateInput, void> {
  protected async execute(input: ProjectCreateCompensateInput): Promise<void> {
    const deletedProjectId = await this.repository.project.delete(
      input.projectId,
      input.organizationId,
    );
    if (deletedProjectId !== input.projectId) {
      throw new Error(
        `PROJECT_CREATE_LOCAL_COMPENSATION_FAILED organizationId=${input.organizationId} projectId=${input.projectId}`,
      );
    }
  }

  protected handleError(error: unknown): void {
    throw error;
  }
}
