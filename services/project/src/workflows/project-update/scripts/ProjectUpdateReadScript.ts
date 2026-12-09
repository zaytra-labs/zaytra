import { BaseScript } from "../../../kernel/BaseScript.js";
import type { ProjectSemanticSnapshot, ProjectUpdateReadInput } from "../dto/index.js";

export class ProjectUpdateReadScript extends BaseScript<
  ProjectUpdateReadInput,
  ProjectSemanticSnapshot | null
> {
  protected async execute(input: ProjectUpdateReadInput): Promise<ProjectSemanticSnapshot | null> {
    const project = await this.repository.project.findById(input.projectId, input.organizationId);
    if (!project) {
      return null;
    }
    const [settings, locales] = await Promise.all([
      this.repository.projectSettings.findByProjectId(input.projectId),
      this.repository.locale.findByProjectId(input.projectId),
    ]);
    return {
      project: {
        name: project.name,
        displayName: project.displayName,
        email: project.email,
        timezone: project.timezone,
        defaultLocale: project.defaultLocale,
      },
      phones: settings.phones.map(({ phoneNumber }) => phoneNumber),
      address: settings.address ? stripTechnicalFields(settings.address) : null,
      brand: settings.brand ? stripTechnicalFields(settings.brand) : null,
      socialLinks: settings.socialLinks.map(({ platform, url }) => ({ platform, url })),
      locales: locales
        .map(({ code, isActive }) => ({ code, isActive }))
        .sort((left, right) => left.code.localeCompare(right.code)),
    };
  }

  protected handleError(error: unknown): ProjectSemanticSnapshot | null {
    throw error;
  }
}

function stripTechnicalFields(value: Record<string, unknown>): Readonly<Record<string, unknown>> {
  const {
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    projectId: _projectId,
    id: _id,
    ...semantic
  } = value;
  return semantic;
}
