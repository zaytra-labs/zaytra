import { alias } from "drizzle-orm/pg-core";
import { and, asc, eq, isNull, inArray, or } from "drizzle-orm";
import type { Database } from "../infrastructure/db/database.js";
import type { TransactionManager } from "@zaytra/service-runtime";
import { mediaSources, files, type MediaSource, type NewMediaSource } from "./models/index.js";

export interface MediaSourceInput {
  mediaFileId: string;
  sourceFileId: string;
  kind: string;
  format: string;
  sortOrder?: number;
}

export class MediaSourceRepository {
  constructor(
    _db: Database,
    private readonly txManager: TransactionManager<Database>,
  ) {}

  private get connection(): Database {
    return this.txManager.getConnection() as Database;
  }

  async find(mediaFileId: string, sourceFileId: string): Promise<MediaSource | null> {
    const rows = await this.connection
      .select()
      .from(mediaSources)
      .where(
        and(eq(mediaSources.mediaFileId, mediaFileId), eq(mediaSources.sourceFileId, sourceFileId)),
      )
      .limit(1);
    return rows[0] ?? null;
  }

  async findBySlot(
    mediaFileId: string,
    kind: string,
    sortOrder: number,
  ): Promise<MediaSource | null> {
    const rows = await this.connection
      .select()
      .from(mediaSources)
      .where(
        and(
          eq(mediaSources.mediaFileId, mediaFileId),
          eq(mediaSources.kind, kind),
          eq(mediaSources.sortOrder, sortOrder),
        ),
      )
      .limit(1);
    return rows[0] ?? null;
  }

  /**
   * Sources of the files, in the order of the Admin API. A source outside the asset group of its
   * parent has no `preparedFile`: the relation is corrupted, and the reader must report it. A
   * source in the trash or a private one is left out.
   */
  async getByMediaFileIds(ids: readonly string[]) {
    const parent = alias(files, "parent");
    const rows = await this.connection
      .select({ source: mediaSources, file: files })
      .from(mediaSources)
      .innerJoin(parent, eq(parent.id, mediaSources.mediaFileId))
      .leftJoin(
        files,
        and(eq(files.id, mediaSources.sourceFileId), eq(files.assetGroupId, parent.assetGroupId)),
      )
      .where(
        and(
          inArray(mediaSources.mediaFileId, [...ids]),
          or(isNull(files.id), and(eq(files.access, "PUBLIC"), isNull(files.deletedAt))),
        ),
      )
      .orderBy(asc(mediaSources.kind), asc(mediaSources.sortOrder), asc(mediaSources.sourceFileId));
    return rows.map(({ source, file }) => ({ ...source, preparedFile: file }));
  }

  async getReferencingMediaFileIds(sourceFileId: string): Promise<string[]> {
    const rows = await this.connection
      .select({ mediaFileId: mediaSources.mediaFileId })
      .from(mediaSources)
      .where(eq(mediaSources.sourceFileId, sourceFileId));
    return rows.map((row) => row.mediaFileId);
  }

  async create(input: MediaSourceInput): Promise<MediaSource> {
    const rows = await this.connection
      .insert(mediaSources)
      .values({ ...input, sortOrder: input.sortOrder ?? 0 })
      .returning();
    return rows[0];
  }

  async update(
    mediaFileId: string,
    sourceFileId: string,
    input: Partial<Pick<NewMediaSource, "kind" | "format" | "sortOrder">>,
  ): Promise<MediaSource | null> {
    const rows = await this.connection
      .update(mediaSources)
      .set(input)
      .where(
        and(eq(mediaSources.mediaFileId, mediaFileId), eq(mediaSources.sourceFileId, sourceFileId)),
      )
      .returning();
    return rows[0] ?? null;
  }

  async delete(mediaFileId: string, sourceFileId: string): Promise<boolean> {
    const rows = await this.connection
      .delete(mediaSources)
      .where(
        and(eq(mediaSources.mediaFileId, mediaFileId), eq(mediaSources.sourceFileId, sourceFileId)),
      )
      .returning({ sourceFileId: mediaSources.sourceFileId });
    return rows.length > 0;
  }
}
