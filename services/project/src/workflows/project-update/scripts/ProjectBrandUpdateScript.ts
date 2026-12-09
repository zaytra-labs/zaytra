import { Transactional, ZodSchema } from "@zaytra/service-runtime";
import { ProjectSettingsUpdateScript } from "./ProjectSettingsUpdateScript.js";
import {
  projectBrandUpdateSchema,
  type ProjectBrandUpdateParams,
  type ProjectSettingsUpdateResult,
} from "../dto/ProjectSettingsUpdateDto.js";

export class ProjectBrandUpdateScript extends ProjectSettingsUpdateScript<ProjectBrandUpdateParams> {
  @ZodSchema(projectBrandUpdateSchema)
  @Transactional()
  protected async execute(params: ProjectBrandUpdateParams): Promise<ProjectSettingsUpdateResult> {
    if (!(await this.findProject(params))) {
      return this.notFound();
    }

    const { projectId, organizationId: _organizationId, ...brand } = params;
    await this.repository.projectSettings.upsertBrand(projectId, brand);
    return this.success(projectId);
  }
}
