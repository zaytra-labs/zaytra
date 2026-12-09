import { BaseScript } from "../../../kernel/BaseScript.js";
import type { UserError } from "../../../kernel/BaseScript.js";

export class CdnConfigurationDeleteScript extends BaseScript<
  { readonly id: string },
  { readonly deletedConfigurationId: string | null; readonly userErrors: readonly UserError[] }
> {
  protected async execute(params: { readonly id: string }) {
    const assetGroup = await this.repository.assetGroup.findByOwner("project", this.projectId);
    if (!assetGroup) {
      return notFound();
    }
    const deleted = await this.repository.cdnConfiguration.delete(assetGroup.id, params.id);
    return deleted ? { deletedConfigurationId: params.id, userErrors: [] } : notFound();
  }
  protected handleError(error: unknown): never {
    throw error;
  }
}

function notFound() {
  return {
    deletedConfigurationId: null,
    userErrors: [{ message: "CDN configuration not found", code: "NOT_FOUND" }],
  };
}
