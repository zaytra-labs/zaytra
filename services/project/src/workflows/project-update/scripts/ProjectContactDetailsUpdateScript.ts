import { Transactional, ZodSchema } from "@zaytra/service-runtime";
import { ProjectSettingsUpdateScript } from "./ProjectSettingsUpdateScript.js";
import {
  projectContactDetailsUpdateSchema,
  type ProjectContactDetailsUpdateParams,
  type ProjectSettingsUpdateResult,
} from "../dto/ProjectSettingsUpdateDto.js";

export class ProjectContactDetailsUpdateScript extends ProjectSettingsUpdateScript<ProjectContactDetailsUpdateParams> {
  @ZodSchema(projectContactDetailsUpdateSchema)
  @Transactional()
  protected async execute(
    params: ProjectContactDetailsUpdateParams,
  ): Promise<ProjectSettingsUpdateResult> {
    const project = await this.findProject(params);
    if (!project) {
      return this.notFound();
    }

    const slugOwner = await this.repository.project.findByName(params.slug);
    if (slugOwner && slugOwner.id !== params.projectId) {
      return {
        project: null,
        userErrors: [
          {
            message: "A project with this slug already exists",
            code: "DUPLICATE_VALUE",
            field: ["slug"],
          },
        ],
      };
    }

    await this.repository.project.update(params.projectId, {
      name: params.slug,
      displayName: params.name,
      email: params.email,
    });
    await this.repository.projectSettings.replacePhones(params.projectId, params.phoneNumbers);

    return this.success(params.projectId);
  }
}
