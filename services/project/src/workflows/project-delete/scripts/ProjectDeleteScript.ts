import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { BaseScript } from "../../../kernel/BaseScript.js";
import type { ProjectDeleteScriptInput, ProjectDeleteStepResult } from "../dto/index.js";

export class ProjectDeleteScript extends BaseScript<
  ProjectDeleteScriptInput,
  ProjectDeleteStepResult
> {
  protected async execute(input: ProjectDeleteScriptInput): Promise<ProjectDeleteStepResult> {
    const deletedProjectId = await this.repository.project.delete(
      input.projectId,
      input.organizationId,
    );
    return {
      deletedProjectId,
      auditOperation: deletedProjectId
        ? {
            position: 0,
            type: "projectDelete",
            action: "DELETE",
            target: { type: GlobalIdEntity.Project, id: deletedProjectId },
            changes: [{ path: "project", kind: "REMOVE", before: { state: "OMITTED" } }],
          }
        : null,
    };
  }

  protected handleError(error: unknown): ProjectDeleteStepResult {
    throw error;
  }
}
