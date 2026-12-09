import { Transactional } from "@zaytra/service-runtime";
import { BaseScript } from "../../../kernel/BaseScript.js";
import type { ProjectLocaleUpdateInput } from "../dto/index.js";
import type { ProjectSettingsUpdateResult } from "../dto/ProjectSettingsUpdateDto.js";

export class ProjectLocaleUpdateScript extends BaseScript<
  ProjectLocaleUpdateInput,
  ProjectSettingsUpdateResult
> {
  @Transactional()
  protected async execute(input: ProjectLocaleUpdateInput): Promise<ProjectSettingsUpdateResult> {
    const project = await this.repository.project.findByIdForUpdate(input.projectId);
    if (!project || project.organizationId !== input.organizationId) {
      return this.notFound();
    }

    const configured = await this.repository.locale.findByProjectId(input.projectId);
    const current = configured.find(({ code }) => code === input.operation.params.code);
    switch (input.operation.type) {
      case "localeCreate": {
        if (current) {
          return this.failure("Language is already configured", "LOCALE_ALREADY_EXISTS", ["code"]);
        }
        await this.repository.locale.create(input.projectId, input.operation.params);
        break;
      }
      case "localeDelete": {
        if (project.defaultLocale === input.operation.params.code) {
          return this.failure(
            "The default language cannot be deleted",
            "DEFAULT_LOCALE_DELETE_FORBIDDEN",
            ["code"],
          );
        }
        if (!(await this.repository.locale.delete(input.projectId, input.operation.params.code))) {
          return this.failure("Language not found", "NOT_FOUND", ["code"]);
        }
        break;
      }
      case "localeSetDefault": {
        if (!current) {
          return this.failure("Language is not configured for the project", "LOCALE_NOT_FOUND", [
            "code",
          ]);
        }
        if (!current.isActive) {
          await this.repository.locale.setActive(
            input.projectId,
            input.operation.params.code,
            true,
          );
        }
        await this.repository.project.update(input.projectId, {
          defaultLocale: input.operation.params.code,
        });
        break;
      }
      case "localeSetActive": {
        if (!current) {
          return this.failure("Language is not configured for the project", "LOCALE_NOT_FOUND", [
            "code",
          ]);
        }
        if (!input.operation.params.isActive && project.defaultLocale === current.code) {
          return this.failure(
            "The default language cannot be deactivated",
            "DEFAULT_LOCALE_DEACTIVATE_FORBIDDEN",
            ["code"],
          );
        }
        await this.repository.locale.setActive(
          input.projectId,
          input.operation.params.code,
          input.operation.params.isActive,
        );
        break;
      }
    }
    return { project: await this.repository.project.findById(input.projectId), userErrors: [] };
  }

  protected handleError(error: unknown): ProjectSettingsUpdateResult {
    throw error;
  }

  private notFound(): ProjectSettingsUpdateResult {
    return this.failure("Project not found", "NOT_FOUND", null);
  }

  private failure(
    message: string,
    code: string,
    field: string[] | null,
  ): ProjectSettingsUpdateResult {
    return { project: null, userErrors: [{ message, code, field }] };
  }
}
