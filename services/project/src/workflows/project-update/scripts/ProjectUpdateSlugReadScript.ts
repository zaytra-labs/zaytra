import { BaseScript } from "../../../kernel/BaseScript.js";
import type { ProjectUpdateSlugReadInput } from "../dto/index.js";

/** Resolves the current owner of a globally unique project slug during durable prevalidation. */
export class ProjectUpdateSlugReadScript extends BaseScript<
  ProjectUpdateSlugReadInput,
  string | null
> {
  protected async execute(input: ProjectUpdateSlugReadInput): Promise<string | null> {
    return (await this.repository.project.findByName(input.slug))?.id ?? null;
  }

  protected handleError(error: unknown): string | null {
    throw error;
  }
}
