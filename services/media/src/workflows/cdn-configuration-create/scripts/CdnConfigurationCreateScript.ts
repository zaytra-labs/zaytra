import { BaseScript } from "../../../kernel/BaseScript.js";
import type { UserError } from "../../../kernel/BaseScript.js";
import { CdnDeliveryService, normalizeConfiguration } from "../../../infrastructure/cdn/index.js";
import type { CdnConfigurationInput } from "../../../repositories/CdnConfigurationRepository.js";

export class CdnConfigurationCreateScript extends BaseScript<
  CdnConfigurationInput,
  {
    readonly configuration: { readonly id: string } | null;
    readonly userErrors: readonly UserError[];
  }
> {
  protected async execute(params: CdnConfigurationInput) {
    const { values: input, userErrors: fieldErrors } = normalizeConfiguration(params);
    if (fieldErrors.length) {
      return { configuration: null, userErrors: fieldErrors };
    }
    const userErrors = new CdnDeliveryService().validateConfiguration({
      baseUrl: input.baseUrl,
      transformConfig: input.transformConfig ?? {},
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
    if (!configuration) {
      return {
        configuration: null,
        userErrors: [
          {
            field: ["name"],
            code: "ALREADY_EXISTS",
            message: "A CDN configuration with this name already exists",
          },
        ],
      };
    }
    return { configuration: { id: configuration.id }, userErrors: [] };
  }
  protected handleError(error: unknown): never {
    throw error;
  }
}
