import { BaseScript } from "../../../kernel/BaseScript.js";
import type { ProjectCreateReadQuery, ProjectCreateReadResult } from "../dto/index.js";

export class ProjectCreateReadScript extends BaseScript<
  ProjectCreateReadQuery,
  ProjectCreateReadResult
> {
  protected async execute(query: ProjectCreateReadQuery): Promise<ProjectCreateReadResult> {
    switch (query.type) {
      case "nameAvailable":
        return {
          type: query.type,
          available: (await this.repository.project.findByName(query.name)) === null,
        };
      case "projectExists":
        return {
          type: query.type,
          exists:
            (await this.repository.project.findById(query.projectId, query.organizationId)) !==
            null,
        };
    }
  }

  protected handleError(error: unknown): ProjectCreateReadResult {
    throw error;
  }
}
