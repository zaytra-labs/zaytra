import { AuthorizationError, ValidationError } from "@zaytra/service-runtime";
import { BaseScript } from "../../../kernel/BaseScript.js";
import type { Project } from "../../../repositories/index.js";
import type {
  ProjectSettingsMutationContext,
  ProjectSettingsUpdateResult,
} from "../dto/ProjectSettingsUpdateDto.js";

export abstract class ProjectSettingsUpdateScript<
  TParams extends ProjectSettingsMutationContext,
> extends BaseScript<TParams, ProjectSettingsUpdateResult> {
  protected findProject(params: TParams): Promise<Project | null> {
    return this.repository.project.findById(params.projectId, params.organizationId);
  }

  protected async success(projectId: string): Promise<ProjectSettingsUpdateResult> {
    const project = await this.repository.project.findById(projectId);
    return { project, userErrors: [] };
  }

  protected notFound(): ProjectSettingsUpdateResult {
    return {
      project: null,
      userErrors: [{ message: "Project not found", code: "NOT_FOUND", field: null }],
    };
  }

  protected handleError(error: unknown): ProjectSettingsUpdateResult {
    if (error instanceof ValidationError || error instanceof AuthorizationError) {
      return { project: null, userErrors: error.errors };
    }

    // Database exceptions must escape the transactional step. PostgreSQL marks
    // the transaction as aborted after a constraint violation, so converting
    // one to a value would make the DBOS completion checkpoint impossible.
    throw error;
  }
}
