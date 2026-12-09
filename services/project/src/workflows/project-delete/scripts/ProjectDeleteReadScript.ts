import { BaseScript } from "../../../kernel/BaseScript.js";
import type { ProjectDeleteReadInput } from "../dto/index.js";

export class ProjectDeleteReadScript extends BaseScript<ProjectDeleteReadInput, boolean> {
  protected async execute(input: ProjectDeleteReadInput): Promise<boolean> {
    return (await this.repository.project.findById(input.projectId, input.organizationId)) !== null;
  }

  protected handleError(error: unknown): boolean {
    throw error;
  }
}
