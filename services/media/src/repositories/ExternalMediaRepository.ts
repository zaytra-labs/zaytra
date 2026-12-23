import { eq, and, asc, inArray, isNull } from "drizzle-orm";
import type { Database } from "../infrastructure/db/database";
import type { TransactionManager } from "@zaytra/service-runtime";
import { externalMedia, files, type ExternalMedia, type NewExternalMedia } from "./models";

// ---- Types ----

export interface CreateExternalMediaInput {
  fileId: string;
  externalId: string;
  providerMeta?: Record<string, unknown> | null;
}

export interface UpdateExternalMediaInput {
  externalId?: string;
  providerMeta?: Record<string, unknown> | null;
}

// ---- Repository ----

export class ExternalMediaRepository {
  constructor(
    _db: Database,
    private readonly txManager: TransactionManager<Database>,
  ) {}
  private get connection(): Database {
    return this.txManager.getConnection() as Database;
  }

  /**
   * Find external media data by file ID
   */
  async findByFileId(fileId: string): Promise<ExternalMedia | null> {
    const result = await this.connection
      .select()
      .from(externalMedia)
      .where(eq(externalMedia.fileId, fileId))
      .limit(1);

    return result[0] ?? null;
  }

  /**
   * Find external media by multiple file IDs (batch load for DataLoader)
   */
  async findByFileIds(fileIds: string[]): Promise<Map<string, ExternalMedia>> {
    if (fileIds.length === 0) {
      return new Map();
    }

    const result = await this.connection
      .select()
      .from(externalMedia)
      .where(inArray(externalMedia.fileId, fileIds));

    const map = new Map<string, ExternalMedia>();
    for (const obj of result) {
      map.set(obj.fileId, obj);
    }

    return map;
  }

  /**
   * Create a new external media record
   */
  async create(assetGroupId: string, data: CreateExternalMediaInput): Promise<ExternalMedia> {
    const newExternalMedia: NewExternalMedia = {
      fileId: data.fileId,
      assetGroupId,
      externalId: data.externalId,
      providerMeta: data.providerMeta ?? null,
    };

    const result = await this.connection.insert(externalMedia).values(newExternalMedia).returning();

    return result[0];
  }

  /**
   * Update an existing external media record
   */
  async update(fileId: string, data: UpdateExternalMediaInput): Promise<ExternalMedia | null> {
    const updateData: Partial<NewExternalMedia> = {};

    if (data.externalId !== undefined) {
      updateData.externalId = data.externalId;
    }
    if (data.providerMeta !== undefined) {
      updateData.providerMeta = data.providerMeta;
    }

    if (Object.keys(updateData).length === 0) {
      return this.findByFileId(fileId);
    }

    const result = await this.connection
      .update(externalMedia)
      .set(updateData)
      .where(eq(externalMedia.fileId, fileId))
      .returning();

    return result[0] ?? null;
  }

  /**
   * Delete an external media record
   */
  async delete(fileId: string): Promise<void> {
    await this.connection.delete(externalMedia).where(eq(externalMedia.fileId, fileId));
  }

  /** The active file of a provider with this external ID in the asset group. */
  async findActive(
    assetGroupId: string,
    provider: string,
    externalId: string,
  ): Promise<ExternalMedia | null> {
    const result = await this.connection
      .select({ media: externalMedia })
      .from(externalMedia)
      .innerJoin(files, eq(files.id, externalMedia.fileId))
      .where(
        and(
          eq(externalMedia.assetGroupId, assetGroupId),
          eq(externalMedia.externalId, externalId),
          eq(files.provider, provider),
          isNull(files.deletedAt),
        ),
      )
      .orderBy(asc(files.createdAt), asc(files.id))
      .limit(1);

    return result[0]?.media ?? null;
  }

  /**
   * Check if an external media record exists
   */
  async exists(fileId: string): Promise<boolean> {
    const result = await this.connection
      .select({ fileId: externalMedia.fileId })
      .from(externalMedia)
      .where(eq(externalMedia.fileId, fileId))
      .limit(1);

    return result.length > 0;
  }
}
