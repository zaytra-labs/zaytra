import { alias } from "drizzle-orm/pg-core";
import type { Media } from "@zaytra/broker-contracts";
import { and, asc, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Database } from "../infrastructure/db/database";
import type { TransactionManager } from "@zaytra/service-runtime";
import { assetGroups, fileBackRefs, files, type FileBackRef } from "./models";

export interface FileBackRefEntityRef {
  service: string;
  entityType: string;
  entityId: string;
}

export interface FileBackRefKey extends FileBackRefEntityRef {
  attachmentId?: string;
  fileId: string;
  role: string;
}

export interface FileLinkKey extends FileBackRefKey {
  ownerType: "organization" | "project" | "user_profile";
  ownerId: string;
}

export interface FileBackRefItem {
  fileId: string;
  role: string;
}

export interface FileUsageCount {
  entityType: string;
  count: number;
}

export interface LinkResult {
  inserted: boolean;
  code: "LINKED" | "FILE_NOT_FOUND" | "FILE_INACTIVE" | "OWNER_MISMATCH";
}

export interface LinkManyResult {
  linkedCount: number;
}

export class FileBackRefRepository {
  constructor(
    _db: Database,
    private readonly txManager: TransactionManager<Database>,
  ) {}
  // Serializes owner closure with new preparations, including files with no previous use.
  private async lockOwner(id: string) {
    await this.connection.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended('media.logo:' || ${id}::text,0))`,
    );
  }

  /** The caller holds the target file lock through its state transition. */
  async activeUsage(fileId: string) {
    const { rows } = await this.connection.execute<{ kind: string; count: number }>(sql`
      SELECT kind,count(*)::int AS count FROM (
        SELECT DISTINCT entity_type AS kind, service || ':' || entity_id AS ref FROM media.file_back_refs WHERE file_id=${fileId}
        UNION ALL SELECT 'preview',id::text FROM media.files WHERE preview_file_id=${fileId} AND deleted_at IS NULL
        UNION ALL SELECT 'source',s.media_file_id::text FROM media.media_sources s JOIN media.files f ON f.id=s.media_file_id
          WHERE s.source_file_id=${fileId} AND f.deleted_at IS NULL
        UNION ALL SELECT DISTINCT 'logo',a.organization_id::text FROM media.logo_attachment a WHERE a.file_id=${fileId} AND released_by IS NULL
          AND NOT EXISTS (SELECT FROM media.file_back_refs WHERE file_id=a.file_id AND role='logo')
      ) refs GROUP BY kind ORDER BY kind`);
    return rows;
  }

  async hasActiveLogo(fileId: string) {
    const refs = await this.connection.execute(
      sql`SELECT 1 FROM media.logo_attachment WHERE file_id=${fileId} AND released_by IS NULL LIMIT 1`,
    );
    return !!refs.rows.length;
  }

  async closeLogoOwner(id: string) {
    await this.lockOwner(id);
    await this.connection.execute(
      sql`INSERT INTO media.closed_logo_owner(organization_id) VALUES (${id}) ON CONFLICT DO NOTHING`,
    );
    await this.connection
      .execute(sql`UPDATE media.logo_attachment SET released_by='closed:'||attachment_id
      WHERE organization_id=${id} AND released_by IS NULL`);
    await this.connection
      .execute(sql`DELETE FROM media.file_back_refs WHERE service='iam' AND entity_type='organization'
      AND entity_id=${id} AND role='logo'`);
  }

  async logoAttachment(input: Media.LogoAttachmentParams): Promise<Media.LogoAttachmentResult> {
    const { organizationId: id, fileId, attachmentId, operation } = input;
    const db = this.connection;
    const ref = { service: "iam", entityType: "organization", entityId: id, fileId, role: "logo" };
    await this.lockOwner(id);
    await db.select({ id: files.id }).from(files).where(eq(files.id, fileId)).for("update");
    const [existing] = (
      await db.execute<{
        file_id: string;
        organization_id: string;
        released_by: string | null;
      }>(sql`
      SELECT * FROM media.logo_attachment WHERE attachment_id=${attachmentId} FOR UPDATE`)
    ).rows;
    if (existing) {
      if (existing.file_id !== fileId || existing.organization_id !== id) {
        throw new Error("IDEMPOTENCY_CONFLICT");
      }
      if (existing.released_by) {
        if (
          input.operation === "release" &&
          !existing.released_by.startsWith("closed:") &&
          existing.released_by !== input.effectId
        ) {
          throw new Error("IDEMPOTENCY_CONFLICT");
        }
        return { code: "RELEASED", attachmentId };
      }
      if (input.operation !== "release") {
        return { code: "LINKED", attachmentId };
      }
      if (!input.effectId) {
        throw new Error("Missing release identity");
      }
      await db.execute(
        sql`UPDATE media.logo_attachment SET released_by=${input.effectId} WHERE attachment_id=${attachmentId}`,
      );
      const remaining = await db.execute(
        sql`SELECT 1 FROM media.logo_attachment WHERE organization_id=${id} AND file_id=${fileId} AND released_by IS NULL LIMIT 1`,
      );
      if (!remaining.rows.length) {
        await this.deleteReference(ref);
      }
      return { code: "RELEASED", attachmentId };
    }
    // A cancellation can arrive before an in-flight prepare. Fence exactly that identity.
    if (input.operation === "release" && input.fenceIfAbsent) {
      await db.execute(sql`INSERT INTO media.logo_attachment(organization_id,file_id,attachment_id,released_by)
        VALUES (${id},${fileId},${attachmentId},${input.effectId})`);
      return { code: "RELEASED", attachmentId };
    }
    if (operation !== "prepare") {
      throw new Error("Unknown logo attachment");
    }
    const closed = await db.execute(
      sql`SELECT 1 FROM media.closed_logo_owner WHERE organization_id=${id}`,
    );
    if (closed.rows.length) {
      return { code: "FILE_INACTIVE", attachmentId };
    }
    const link = await this.insertReference({ ...ref, ownerType: "organization", ownerId: id });
    if (link.code === "LINKED") {
      if (!link.inserted) {
        const owners = await db.execute(
          sql`SELECT 1 FROM media.logo_attachment WHERE organization_id=${id} AND file_id=${fileId} AND released_by IS NULL LIMIT 1`,
        );
        if (!owners.rows.length) {
          throw new Error("Unmanaged organization logo");
        }
      }
      await db.execute(
        sql`INSERT INTO media.logo_attachment(organization_id,file_id,attachment_id) VALUES (${id},${fileId},${attachmentId})`,
      );
    }
    return { code: link.code, attachmentId };
  }

  private get connection(): Database {
    return this.txManager.getConnection() as Database;
  }

  /**
   * Link a file to an entity only when it is active and belongs to that entity's
   * media owner.
   */
  async link(params: FileLinkKey): Promise<LinkResult> {
    guardLogo(params, [params]);
    return this.txManager.run(() => this.insertReference(params));
  }

  async linkPrivate(params: FileLinkKey) {
    return this.insertReference(params, true);
  }

  private async insertReference(params: FileLinkKey, privateLink = false): Promise<LinkResult> {
    const { fileId, service, entityType, entityId, ownerType, ownerId, role } = params;

    const target = alias(files, "target");
    const [file] = await this.connection
      .select({
        id: target.id,
        deletedAt: target.deletedAt,
        ownerType: assetGroups.ownerType,
        ownerId: assetGroups.ownerId,
      })
      .from(target)
      .innerJoin(assetGroups, eq(target.assetGroupId, assetGroups.id))
      .where(
        and(
          eq(target.id, fileId),
          eq(assetGroups.closing, false),
          eq(target.access, privateLink ? "PRIVATE" : "PUBLIC"),
        ),
      )
      .for("update", { of: target })
      .limit(1);

    if (!file) {
      return { inserted: false, code: "FILE_NOT_FOUND" };
    }
    if (file.deletedAt !== null) {
      return { inserted: false, code: "FILE_INACTIVE" };
    }

    if (file.ownerType !== ownerType || file.ownerId !== ownerId) {
      return { inserted: false, code: "OWNER_MISMATCH" };
    }

    const result = await this.connection
      .insert(fileBackRefs)
      .values({
        fileId,
        service,
        entityType,
        entityId,
        role,
        attachmentId: params.attachmentId ?? "",
      })
      .onConflictDoNothing()
      .returning({ fileId: fileBackRefs.fileId });

    return { inserted: result.length > 0, code: "LINKED" };
  }

  /**
   * Link multiple files to an entity. Missing, inactive, and foreign-owner files
   * are excluded by the same invariant as the single-file path.
   */
  async linkMany(params: {
    items: FileBackRefItem[];
    service: string;
    entityType: string;
    entityId: string;
    ownerType: "organization" | "project" | "user_profile";
    ownerId: string;
  }): Promise<LinkManyResult> {
    return this.txManager.run(() => this.insertMany(params));
  }

  private async insertMany(
    params: Parameters<FileBackRefRepository["linkMany"]>[0],
  ): Promise<LinkManyResult> {
    const { items, service, entityType, entityId, ownerType, ownerId } = params;

    guardLogo(params, items);
    if (items.length === 0) {
      return { linkedCount: 0 };
    }

    // Deduplicate by fileId+role
    const uniqueItems = Array.from(
      new Map(items.map((item) => [`${item.fileId}:${item.role}`, item])).values(),
    );

    const fileIds = uniqueItems.map((item) => item.fileId);
    const target = alias(files, "target");
    const activeFiles = await this.connection
      .select({
        id: target.id,
        ownerType: assetGroups.ownerType,
        ownerId: assetGroups.ownerId,
      })
      .from(target)
      .innerJoin(assetGroups, eq(target.assetGroupId, assetGroups.id))
      .where(
        and(
          inArray(target.id, fileIds),
          isNull(target.deletedAt),
          eq(target.access, "PUBLIC"),
          eq(assetGroups.closing, false),
        ),
      )
      .orderBy(target.id)
      .for("update", { of: target });

    const activeIds = new Set(
      activeFiles
        .filter((file) => file.ownerType === ownerType && file.ownerId === ownerId)
        .map((file) => file.id),
    );
    const activeItems = uniqueItems.filter((item) => activeIds.has(item.fileId));

    if (activeItems.length === 0) {
      return { linkedCount: 0 };
    }

    // Insert all active items
    const values = activeItems.map((item) => ({
      fileId: item.fileId,
      service,
      entityType,
      entityId,
      role: item.role,
    }));

    const result = await this.connection
      .insert(fileBackRefs)
      .values(values)
      .onConflictDoNothing()
      .returning({ fileId: fileBackRefs.fileId });

    return { linkedCount: result.length };
  }

  /**
   * Unlink a file from an entity.
   */
  async unlink(params: FileBackRefKey): Promise<void> {
    guardLogo(params, [params]);
    await this.deleteReference(params);
  }
  private async deleteReference(params: FileBackRefKey) {
    const { fileId, service, entityType, entityId, role } = params;

    await this.connection
      .delete(fileBackRefs)
      .where(
        and(
          eq(fileBackRefs.fileId, fileId),
          eq(fileBackRefs.service, service),
          eq(fileBackRefs.entityType, entityType),
          eq(fileBackRefs.entityId, entityId),
          eq(fileBackRefs.role, role),
          eq(fileBackRefs.attachmentId, params.attachmentId ?? ""),
        ),
      );
  }

  /**
   * Unlink all files from an entity.
   */
  async unlinkAllByEntity(params: FileBackRefEntityRef): Promise<number> {
    const { service, entityType, entityId } = params;

    const result = await this.connection
      .delete(fileBackRefs)
      .where(
        and(
          eq(fileBackRefs.service, service),
          eq(fileBackRefs.entityType, entityType),
          eq(fileBackRefs.entityId, entityId),
          service === "iam" && entityType === "organization"
            ? sql`${fileBackRefs.role} <> 'logo'`
            : undefined,
        ),
      )
      .returning({ fileId: fileBackRefs.fileId });

    return result.length;
  }

  /**
   * Unlink multiple specific file+role combinations from an entity.
   */
  async unlinkMany(params: {
    items: FileBackRefItem[];
    service: string;
    entityType: string;
    entityId: string;
  }): Promise<number> {
    const { items, service, entityType, entityId } = params;

    guardLogo(params, items);
    if (items.length === 0) {
      return 0;
    }

    // Deduplicate by fileId+role
    const uniqueItems = Array.from(
      new Map(items.map((item) => [`${item.fileId}:${item.role}`, item])).values(),
    );

    // Delete each item individually and count successes
    let deletedCount = 0;
    for (const item of uniqueItems) {
      const result = await this.connection
        .delete(fileBackRefs)
        .where(
          and(
            eq(fileBackRefs.fileId, item.fileId),
            eq(fileBackRefs.service, service),
            eq(fileBackRefs.entityType, entityType),
            eq(fileBackRefs.entityId, entityId),
            eq(fileBackRefs.role, item.role),
            eq(fileBackRefs.attachmentId, ""),
          ),
        )
        .returning({ fileId: fileBackRefs.fileId });

      deletedCount += result.length;
    }

    return deletedCount;
  }

  /**
   * Count back references for a single file.
   */
  async countByFileId(fileId: string): Promise<number> {
    const result = await this.connection
      .select({ count: count() })
      .from(fileBackRefs)
      .where(eq(fileBackRefs.fileId, fileId));

    return result[0]?.count ?? 0;
  }

  /**
   * Count back references for multiple files.
   */
  async countByFileIds(fileIds: string[]): Promise<Map<string, number>> {
    if (fileIds.length === 0) {
      return new Map();
    }

    const result = await this.connection
      .select({
        fileId: fileBackRefs.fileId,
        count: count(),
      })
      .from(fileBackRefs)
      .where(inArray(fileBackRefs.fileId, fileIds))
      .groupBy(fileBackRefs.fileId);

    const map = new Map<string, number>();
    for (const row of result) {
      map.set(row.fileId, row.count);
    }

    return map;
  }

  /**
   * Find back references for a file.
   */
  async findByFileId(fileId: string, limit = 100): Promise<FileBackRef[]> {
    return this.connection
      .select()
      .from(fileBackRefs)
      .where(eq(fileBackRefs.fileId, fileId))
      .orderBy(desc(fileBackRefs.createdAt), asc(fileBackRefs.entityId))
      .limit(limit);
  }
  async hasLink(key: FileBackRefKey): Promise<boolean> {
    const rows = await this.connection
      .select({ fileId: fileBackRefs.fileId })
      .from(fileBackRefs)
      .where(
        and(
          eq(fileBackRefs.fileId, key.fileId),
          eq(fileBackRefs.service, key.service),
          eq(fileBackRefs.entityType, key.entityType),
          eq(fileBackRefs.entityId, key.entityId),
          eq(fileBackRefs.role, key.role),
          key.attachmentId === undefined
            ? undefined
            : eq(fileBackRefs.attachmentId, key.attachmentId),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }
  /**
   * Get usage counts by entity type for a single file.
   */
  async getUsageByFileId(fileId: string): Promise<FileUsageCount[]> {
    const result = await this.connection
      .select({
        entityType: fileBackRefs.entityType,
        count: sql<number>`count(distinct ${fileBackRefs.entityId})::int`,
      })
      .from(fileBackRefs)
      .where(eq(fileBackRefs.fileId, fileId))
      .groupBy(fileBackRefs.entityType);

    return result.map((row) => ({
      entityType: row.entityType,
      count: row.count ?? 0,
    }));
  }

  /**
   * Get usage counts by entity type for multiple files.
   */
  async getUsageByFileIds(fileIds: string[]): Promise<Map<string, FileUsageCount[]>> {
    if (fileIds.length === 0) {
      return new Map();
    }

    const result = await this.connection
      .select({
        fileId: fileBackRefs.fileId,
        entityType: fileBackRefs.entityType,
        count: sql<number>`count(distinct ${fileBackRefs.entityId})::int`,
      })
      .from(fileBackRefs)
      .where(inArray(fileBackRefs.fileId, fileIds))
      .groupBy(fileBackRefs.fileId, fileBackRefs.entityType);

    const map = new Map<string, FileUsageCount[]>();
    for (const row of result) {
      const existing = map.get(row.fileId) ?? [];
      existing.push({ entityType: row.entityType, count: row.count ?? 0 });
      map.set(row.fileId, existing);
    }

    return map;
  }
}

function guardLogo(ref: FileBackRefEntityRef, items: readonly FileBackRefItem[]) {
  if (
    ref.service === "iam" &&
    ref.entityType === "organization" &&
    items.some((item) => item.role === "logo")
  ) {
    throw new Error("Organization logos require a managed attachment");
  }
}
