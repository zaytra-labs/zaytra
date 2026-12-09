import { eq, and } from "drizzle-orm";
import type { Database } from "../infrastructure/db/database";
import type { TransactionManager } from "@zaytra/service-runtime";
import { assetGroups, type AssetGroup, type NewAssetGroup, type AssetOwnerType } from "./models";

// ---- Types ----

export interface CreateAssetGroupInput {
  id?: string;
  ownerType: AssetOwnerType;
  ownerId: string;
}

// ---- Repository ----

export class AssetGroupRepository {
  constructor(
    _db: Database,
    private readonly txManager: TransactionManager<Database>,
  ) {}

  private get connection(): Database {
    return this.txManager.getConnection() as Database;
  }

  // ---- Read methods ----

  /**
   * Find an asset group by ID
   */
  async findById(id: string): Promise<AssetGroup | null> {
    const result = await this.connection
      .select()
      .from(assetGroups)
      .where(eq(assetGroups.id, id))
      .limit(1);

    return result[0] ?? null;
  }

  /**
   * Find an asset group by owner (type + id)
   */
  async findByOwner(ownerType: AssetOwnerType, ownerId: string): Promise<AssetGroup | null> {
    const result = await this.connection
      .select()
      .from(assetGroups)
      .where(and(eq(assetGroups.ownerType, ownerType), eq(assetGroups.ownerId, ownerId)))
      .limit(1);

    return result[0] ?? null;
  }

  /**
   * Check if an asset group exists for owner
   */
  async existsByOwner(ownerType: AssetOwnerType, ownerId: string): Promise<boolean> {
    const result = await this.connection
      .select({ id: assetGroups.id })
      .from(assetGroups)
      .where(and(eq(assetGroups.ownerType, ownerType), eq(assetGroups.ownerId, ownerId)))
      .limit(1);

    return result.length > 0;
  }

  // ---- Write methods ----

  /**
   * Create a new asset group
   */
  /** Concurrent uploads of the first batch use a single owner group. */
  async getOrCreate(data: CreateAssetGroupInput): Promise<AssetGroup> {
    await this.connection
      .insert(assetGroups)
      .values({
        id: data.id ?? crypto.randomUUID(),
        ownerType: data.ownerType,
        ownerId: data.ownerId,
      })
      .onConflictDoNothing();
    const group = await this.findByOwner(data.ownerType, data.ownerId);
    if (!group) throw new Error("ASSET_GROUP_UNAVAILABLE");
    return group;
  }

  async create(data: CreateAssetGroupInput): Promise<AssetGroup> {
    const id = data.id ?? crypto.randomUUID();

    const newAssetGroup: NewAssetGroup = {
      id,
      ownerType: data.ownerType,
      ownerId: data.ownerId,
    };

    const result = await this.connection.insert(assetGroups).values(newAssetGroup).returning();

    return result[0];
  }

  /**
   * Delete an asset group by ID
   * Note: Files with this asset_group_id will be deleted via CASCADE
   */
  async delete(id: string): Promise<void> {
    await this.connection.delete(assetGroups).where(eq(assetGroups.id, id));
  }

  /**
   * Delete an asset group by owner (type + id)
   * Note: Files with this asset_group_id will be deleted via CASCADE
   */
  async deleteByOwner(ownerType: AssetOwnerType, ownerId: string): Promise<void> {
    await this.connection
      .delete(assetGroups)
      .where(and(eq(assetGroups.ownerType, ownerType), eq(assetGroups.ownerId, ownerId)));
  }
}
