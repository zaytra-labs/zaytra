import { BaseScript } from "../../kernel/BaseScript.js";
import type { UserError } from "../../kernel/BaseScript.js";
import { CdnDeliveryService } from "../../infrastructure/cdn/index.js";
import type { CdnDeliveryResult, ImageTransformOptions } from "../../infrastructure/cdn/index.js";
import type {
  CdnConfiguration,
  CdnProviderConfig,
  CdnTransformConfig,
} from "../../repositories/models/index.js";

export interface CdnConfigurationTestParams {
  readonly name: string;
  readonly provider: string;
  readonly baseUrl: string;
  readonly pathPrefix?: string;
  readonly enabled?: boolean;
  readonly isDefault?: boolean;
  readonly signingMode?: string;
  readonly secretRef?: string | null;
  readonly transformStrategy?: string;
  readonly urlTemplate?: string | null;
  readonly providerConfig?: CdnProviderConfig;
  readonly transformConfig?: CdnTransformConfig;
  readonly objectPath: string;
  readonly transform?: ImageTransformOptions | null;
}

export class CdnConfigurationTestScript extends BaseScript<
  CdnConfigurationTestParams,
  { readonly preview: CdnDeliveryResult | null; readonly userErrors: readonly UserError[] }
> {
  protected async execute(params: CdnConfigurationTestParams) {
    const { objectPath, transform, ...input } = params;
    const assetGroup = await this.repository.assetGroup.findByOwner("project", this.projectId);
    const now = new Date().toISOString();
    const configuration: CdnConfiguration = {
      id: "00000000-0000-0000-0000-000000000000",
      assetGroupId: assetGroup?.id ?? "00000000-0000-0000-0000-000000000000",
      name: input.name.trim(),
      provider: input.provider.trim(),
      baseUrl: input.baseUrl.trim().replace(/\/$/, ""),
      pathPrefix: input.pathPrefix?.trim().replace(/^\/+|\/+$/g, "") ?? "",
      enabled: input.enabled ?? true,
      isDefault: input.isDefault ?? false,
      signingMode: input.signingMode?.trim() ?? "NONE",
      secretRef: input.secretRef?.trim() || null,
      transformStrategy: input.transformStrategy?.trim() ?? "NONE",
      urlTemplate: input.urlTemplate?.trim() || null,
      providerConfig: input.providerConfig ?? {},
      transformConfig: input.transformConfig ?? {},
      createdAt: now,
      updatedAt: now,
    };
    const preview = await new CdnDeliveryService(this.repository).preview(
      configuration,
      objectPath,
      transform,
    );
    return { preview: { ...preview, configuration: null }, userErrors: preview.userErrors };
  }

  protected handleError(error: unknown): never {
    throw error;
  }
}
