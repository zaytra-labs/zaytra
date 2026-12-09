import { Transactional, ZodSchema } from "@zaytra/service-runtime";
import { ProjectSettingsUpdateScript } from "./ProjectSettingsUpdateScript.js";
import {
  projectAddressUpdateSchema,
  type ProjectAddressUpdateParams,
  type ProjectSettingsUpdateResult,
} from "../dto/ProjectSettingsUpdateDto.js";

export class ProjectAddressUpdateScript extends ProjectSettingsUpdateScript<ProjectAddressUpdateParams> {
  @ZodSchema(projectAddressUpdateSchema)
  @Transactional()
  protected async execute(
    params: ProjectAddressUpdateParams,
  ): Promise<ProjectSettingsUpdateResult> {
    if (!(await this.findProject(params))) {
      return this.notFound();
    }

    const { projectId, organizationId: _organizationId, ...address } = params;
    await this.repository.projectSettings.upsertAddress(projectId, address);
    return this.success(projectId);
  }
}
