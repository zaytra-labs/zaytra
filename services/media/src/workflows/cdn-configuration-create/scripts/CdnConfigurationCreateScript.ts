import { BaseScript } from "../../../kernel/BaseScript.js";
import type { UserError } from "../../../kernel/BaseScript.js";
import { CdnDeliveryService } from "../../../infrastructure/cdn/index.js";
import type { CdnConfigurationInput } from "../../../repositories/CdnConfigurationRepository.js";

export class CdnConfigurationCreateScript extends BaseScript<
  CdnConfigurationInput,
  {
    readonly configuration: { readonly id: string } | null;
    readonly userErrors: readonly UserError[];
  }
> {
  protected async execute(params: CdnConfigurationInput) {
    const input = normalize(params);
    const userErrors = new CdnDeliveryService(this.repository).validateConfiguration({
      baseUrl: input.baseUrl,
      signingMode: input.signingMode ?? "NONE",
      secretRef: input.secretRef ?? null,
      transformStrategy: input.transformStrategy ?? "NONE",
      urlTemplate: input.urlTemplate ?? null,
    });
    if (userErrors.length) {
      return { configuration: null, userErrors };
    }
    const assetGroup = await this.getOrCreateProjectAssetGroup();
    const configuration = await this.repository.cdnConfiguration.create(assetGroup.id, input);
    return { configuration: { id: configuration.id }, userErrors: [] };
  }
  protected handleError(error: unknown): never {
    throw error;
  }
}

function normalize(input: CdnConfigurationInput): CdnConfigurationInput {
  return {
    ...input,
    name: input.name.trim(),
    provider: input.provider.trim(),
    baseUrl: input.baseUrl.trim().replace(/\/$/, ""),
    pathPrefix: input.pathPrefix?.trim().replace(/^\/+|\/+$/g, ""),
    signingMode: input.signingMode?.trim(),
    secretRef: input.secretRef?.trim() || null,
    transformStrategy: input.transformStrategy?.trim(),
    urlTemplate: input.urlTemplate?.trim() || null,
  };
}
