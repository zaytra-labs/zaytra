import { BaseScript, ZodSchema } from "../../kernel/BaseScript.js";
import {
  assetGroupCreateSchema,
  type AssetGroupCreateParams,
  type AssetGroupCreateResult,
} from "./dto/AssetGroupCreateDto.js";

export class AssetGroupCreateScript extends BaseScript<
  AssetGroupCreateParams,
  AssetGroupCreateResult
> {
  @ZodSchema(assetGroupCreateSchema)
  protected async execute(params: AssetGroupCreateParams): Promise<AssetGroupCreateResult> {
    this.logger.info({ params }, "AssetGroupCreateScript: starting");

    const assetGroup = await this.repository.assetGroup.getOrCreate({
      organizationId: params.ownerType === "project" ? this.context.project.organizationId : null,
      ownerType: params.ownerType,
      ownerId: params.ownerId,
    });

    this.logger.info(
      { assetGroupId: assetGroup.id },
      "AssetGroupCreateScript: completed successfully",
    );

    return {
      assetGroup: {
        id: assetGroup.id,
        ownerType: assetGroup.ownerType,
        ownerId: assetGroup.ownerId,
      },
      userErrors: [],
    };
  }

  protected handleError(error: unknown): never {
    // An infrastructure failure is not proof that the write was not applied.
    // Propagate it so the owning workflow compensates an ambiguous side effect.
    throw error;
  }
}
