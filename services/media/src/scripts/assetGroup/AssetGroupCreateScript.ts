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

    // Check if asset group already exists for this owner
    const existing = await this.repository.assetGroup.findByOwner(params.ownerType, params.ownerId);

    if (existing) {
      this.logger.info(
        { assetGroupId: existing.id },
        "AssetGroupCreateScript: asset group already exists, returning existing",
      );
      return {
        assetGroup: {
          id: existing.id,
          ownerType: existing.ownerType,
          ownerId: existing.ownerId,
        },
        userErrors: [],
      };
    }

    // Create new asset group
    const assetGroup = await this.repository.assetGroup.create({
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
