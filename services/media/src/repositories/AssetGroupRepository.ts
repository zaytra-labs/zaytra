import { eq, and, sql } from "drizzle-orm";
import type { Database } from "../infrastructure/db/database";
import type { TransactionManager } from "@zaytra/service-runtime";
import { assetGroups, type AssetGroup, type NewAssetGroup, type AssetOwnerType } from "./models";

// ---- Types ----

export interface CreateAssetGroupInput {
  id?: string;
  ownerType: AssetOwnerType;
  ownerId: string;
  organizationId?: string | null;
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

  private async provisionState(ownerType: AssetOwnerType, ownerId: string) {
    if (!this.txManager.isInTransaction()) {
      throw new Error("Missing Media transaction");
    }
    const key = JSON.stringify([ownerType, ownerId]);
    await this.connection.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${key},0))`);
    return (
      await this.connection.execute<{
        provision_id: string | null;
        group_id: string | null;
        closed: boolean;
      }>(sql`
      SELECT provision_id,group_id,closed FROM media.asset_group_provision WHERE owner_type=${ownerType} AND owner_id=${ownerId} FOR UPDATE`)
    ).rows[0];
  }

  async provision(
    ownerType: AssetOwnerType,
    ownerId: string,
    provisionId: string,
    organizationId?: string,
  ) {
    const state = await this.provisionState(ownerType, ownerId);
    const group = await this.findByOwner(ownerType, ownerId);
    if (state?.closed) {
      throw new Error("MEDIA_PROVISION_CONFLICT");
    }
    this.assertOwner({ ownerType, ownerId, organizationId });
    if (state) {
      if (
        (organizationId && group?.organizationId !== organizationId) ||
        state.provision_id !== provisionId ||
        state.group_id !== group?.id
      ) {
        throw new Error("MEDIA_PROVISION_CONFLICT");
      }
      return group;
    }
    if (group) {
      throw new Error("MEDIA_OWNER_ALREADY_EXISTS");
    }
    const created = await this.insert({ ownerType, ownerId, organizationId });
    await this.connection
      .execute(sql`INSERT INTO media.asset_group_provision(owner_type,owner_id,provision_id,group_id,closed)
      VALUES (${ownerType},${ownerId},${provisionId},${created.id},false)`);
    return created;
  }

  async closeProvision(ownerType: AssetOwnerType, ownerId: string, provisionId?: string) {
    const state = await this.provisionState(ownerType, ownerId);
    const group = await this.findByOwner(ownerType, ownerId);
    if (provisionId && group && (!state || state.group_id !== group.id)) {
      return null;
    }
    if (provisionId && state && state.provision_id !== provisionId) {
      if (state.closed) {
        return null;
      }
      throw new Error("MEDIA_PROVISION_CONFLICT");
    }
    await this.connection
      .execute(sql`INSERT INTO media.asset_group_provision(owner_type,owner_id,provision_id,closed)
      VALUES (${ownerType},${ownerId},${provisionId ?? null},true)
      ON CONFLICT(owner_type,owner_id) DO UPDATE SET closed=true`);
    // Compensation has no authority over a different group or a pre-existing owner.
    if (!group || (provisionId && state?.group_id !== group.id)) {
      return null;
    }
    await this.connection
      .update(assetGroups)
      .set({ closing: true })
      .where(eq(assetGroups.id, group.id));
    if (ownerType === "user_profile") {
      await this.connection.execute(sql`DELETE FROM media.file_back_refs r USING media.files f
        WHERE f.asset_group_id=${group.id} AND r.file_id=f.id AND r.service='iam'
          AND r.entity_type='user' AND r.entity_id=${ownerId} AND r.role='avatar'`);
    }
    return group.id;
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

  /** Lazy uploads and explicit provisioning share the owner lock with closure.
   * Reuse the caller's transaction or open one for a standalone script. */
  private async forOpenOwner(data: CreateAssetGroupInput, reuse: boolean): Promise<AssetGroup> {
    return this.txManager.run(async () => {
      const state = await this.provisionState(data.ownerType, data.ownerId);
      if (state?.closed) {
        throw new Error("MEDIA_OWNER_CLOSED");
      }
      this.assertOwner(data);
      if (reuse || state) {
        const group = await this.findByOwner(data.ownerType, data.ownerId);
        if (state && state.group_id !== group?.id) {
          throw new Error("MEDIA_PROVISION_CONFLICT");
        }
        if (group?.closing) {
          throw new Error("MEDIA_OWNER_CLOSED");
        }
        if (group && data.organizationId && group.organizationId !== data.organizationId) {
          throw new Error("MEDIA_OWNER_MISMATCH");
        }
        if (group && reuse) {
          return group;
        }
        if (group) {
          throw new Error("MEDIA_OWNER_ALREADY_EXISTS");
        }
      }
      return this.insert(data);
    });
  }

  getOrCreate(data: CreateAssetGroupInput): Promise<AssetGroup> {
    return this.forOpenOwner(data, true);
  }

  create(data: CreateAssetGroupInput): Promise<AssetGroup> {
    return this.forOpenOwner(data, false);
  }

  private assertOwner(data: CreateAssetGroupInput) {
    if (
      (data.ownerType === "project" && !data.organizationId) ||
      (data.ownerType === "organization" &&
        data.organizationId != null &&
        data.organizationId !== data.ownerId) ||
      (data.ownerType === "user_profile" && data.organizationId != null)
    ) {
      throw new Error("MEDIA_OWNER_MISMATCH");
    }
  }

  private async insert(data: CreateAssetGroupInput): Promise<AssetGroup> {
    if (
      data.ownerType === "project" &&
      (!data.organizationId || data.organizationId === data.ownerId)
    ) {
      throw new Error("MEDIA_OWNER_MISMATCH");
    }
    const id = data.id ?? crypto.randomUUID();

    const newAssetGroup: NewAssetGroup = {
      id,
      ownerType: data.ownerType,
      ownerId: data.ownerId,
      organizationId:
        data.ownerType === "organization" ? data.ownerId : (data.organizationId ?? null),
    };

    const result = await this.connection.insert(assetGroups).values(newAssetGroup).returning();

    return result[0];
  }

  async finishClosure(id: string): Promise<boolean> {
    const rows = await this.connection
      .execute(sql`DELETE FROM media.asset_groups g WHERE id=${id} AND closing
      AND NOT EXISTS (SELECT FROM media.url_upload_job j WHERE g.owner_type='project'
        AND j.project_id=CASE WHEN g.owner_type='project' THEN g.owner_id::uuid END AND j.organization_id=g.organization_id)
      AND NOT EXISTS (SELECT FROM media.files WHERE asset_group_id=g.id)
      AND NOT EXISTS (SELECT FROM media.upload_attempt WHERE asset_group_id=g.id)
      AND NOT EXISTS (SELECT FROM media.deletion_receipt WHERE asset_group_id=g.id AND accepted_at IS NULL)
      RETURNING id`);
    return rows.rows.length === 1;
  }
}
