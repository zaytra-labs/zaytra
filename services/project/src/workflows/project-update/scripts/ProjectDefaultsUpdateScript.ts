import { Transactional, ZodSchema } from "@zaytra/service-runtime";
import { ProjectSettingsUpdateScript } from "./ProjectSettingsUpdateScript.js";
import {
  projectDefaultsUpdateSchema,
  type ProjectDefaultsUpdateParams,
  type ProjectSettingsUpdateResult,
} from "../dto/ProjectSettingsUpdateDto.js";

export class ProjectDefaultsUpdateScript extends ProjectSettingsUpdateScript<ProjectDefaultsUpdateParams> {
  @ZodSchema(projectDefaultsUpdateSchema)
  @Transactional()
  protected async execute(
    params: ProjectDefaultsUpdateParams,
  ): Promise<ProjectSettingsUpdateResult> {
    if (!(await this.findProject(params))) {
      return this.notFound();
    }

    await this.repository.project.update(params.projectId, {
      timezone: params.timezone,
    });
    return this.success(params.projectId);
  }
}
