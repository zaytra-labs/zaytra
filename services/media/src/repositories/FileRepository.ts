import { fromEpochMilliseconds } from "@zaytra/drizzle-query/time";
import { instantParam } from "@zaytra/drizzle-query";
import { eq, and, or, isNull, inArray, sql } from "drizzle-orm";
import { GraphQLError } from "graphql";
import {
  createQuery,
  field,
  createRelayQuery,
  type PageInfo,
  type InferRelayInput,
} from "@zaytra/drizzle-query";
import type { Database } from "../infrastructure/db/database";
import type { TransactionManager } from "@zaytra/service-runtime";
import { files, assetGroups, type File, type NewFile } from "./models";
import { z } from "zod";
import { encodeGlobalIdByType, parseGlobalId, GlobalIdEntity } from "@zaytra/graphql-global-id";

import { fileUsageFilter } from "./models/fileUsageFilter";
export const fileUsageFilterQuery = createQuery(fileUsageFilter);

const MAX_PAGE_SIZE = 100;

// ---- Relay Query Builder ----

function decodeFileFilterId(value: unknown): string {
  try {
    const { typeName, id } = parseGlobalId(String(value));
    if (typeName === GlobalIdEntity.File) {
      return z.uuid().parse(id);
    }
  } catch {
    // All invalid file keys have the same public error.
  }
  throw new GraphQLError("Invalid File ID", { extensions: { code: "BAD_USER_INPUT" } });
}

export const fileRelayQuery = createRelayQuery(
  createQuery(files)
    .mapWhereField("id", decodeFileFilterId)
    .extend({ usage: field(files.id).leftJoin(fileUsageFilterQuery, fileUsageFilter.fileId) })
    .include(["id"])
    .maxLimit(MAX_PAGE_SIZE)
    .defaultLimit(20),
  {
    name: "file",
    tieBreaker: "id",
    seekTransforms: {
      id: {
        encode: (uuid) => encodeGlobalIdByType(uuid as string, GlobalIdEntity.File),
        decode: decodeFileFilterId,
      },
    },
  },
);

export type AssetOwnerType = "organization" | "project" | "user_profile";

type FileRelayInputBase = InferRelayInput<typeof fileRelayQuery>;

export type FileRelayInput = FileRelayInputBase & {
  /** Owner type - defaults to "project" */
  ownerType?: AssetOwnerType;
  /** Owner ID */
  ownerId: string;
  organizationId?: string;
  /** File lifecycle scope used by Admin library/trash views. */
  state?: FileStateScope;
};

export type FileStateScope = "ACTIVE" | "DELETED" | "ALL";

export interface FileAccessScope {
  projectId: string;
  organizationId?: string | null;
  userId?: string | null;
  projectOnly?: boolean;
}

export interface FileConnectionResult {
  edges: Array<{ cursor: string; nodeId: string }>;
  pageInfo: PageInfo;
  totalCount: number;
}

// ---- Types ----

export type FileProvider = "S3" | "YOUTUBE" | "VIMEO" | "URL" | "LOCAL";
export type MediaType = "IMAGE" | "VIDEO" | "EXTERNAL_VIDEO" | "MODEL_3D" | "GENERIC_FILE";
export type MediaProcessingStatus = "PENDING" | "PROCESSING" | "READY" | "FAILED";

function inferMediaType(data: {
  provider: FileProvider;
  mimeType?: string | null;
  ext?: string | null;
}): MediaType {
  if (data.provider === "YOUTUBE" || data.provider === "VIMEO") {
    return "EXTERNAL_VIDEO";
  }

  const mimeType = data.mimeType?.toLowerCase() ?? "";
  if (mimeType.startsWith("image/")) {
    return "IMAGE";
  }
  if (mimeType.startsWith("video/")) {
    return "VIDEO";
  }
  if (mimeType.startsWith("model/")) {
    return "MODEL_3D";
  }

  const ext = data.ext?.toLowerCase() ?? "";
  if (["glb", "gltf", "usdz", "obj", "fbx"].includes(ext)) {
    return "MODEL_3D";
  }

  return "GENERIC_FILE";
}

export interface CreateFileInput {
  id?: string;
  provider: FileProvider;
  url: string | null;
  origin?: File["origin"];
  access?: File["access"];
  privateOwner?: string | null;
  expiresAt?: string | null;
  evidence?: boolean;
  autoCollect?: boolean;
  mimeType?: string | null;
  ext?: string | null;
  sizeBytes?: number;
  originalName?: string | null;
  width?: number | null;
  height?: number | null;
  durationMs?: number | null;
  altText?: string | null;
  mediaType?: MediaType;
  previewFileId?: string | null;
  thumbhash?: string | null;
  processingStatus?: MediaProcessingStatus;
  processingError?: string | null;
  processedAt?: string | null;
  sourceUrl?: string | null;
  contentHash?: string | null;
  idempotencyKey?: string | null;
  isProcessed?: boolean;
  meta?: Record<string, unknown> | null;
}

export interface UpdateFileInput {
  altText?: string | null;
  originalName?: string | null;
  meta?: Record<string, unknown> | null;
  isProcessed?: boolean;
  mediaType?: MediaType;
  previewFileId?: string | null;
  thumbhash?: string | null;
  processingStatus?: MediaProcessingStatus;
  processingError?: string | null;
  processedAt?: string | null;
}

// ---- Repository ----

export class FileRepository {
  constructor(
    _db: Database,
    private readonly txManager: TransactionManager<Database>,
  ) {}

  private get connection(): Database {
    return this.txManager.getConnection() as Database;
  }

  // ---- Read methods ----

  async lockById(fileId: string): Promise<void> {
    await this.connection
      .select({ id: files.id })
      .from(files)
      .where(eq(files.id, fileId))
      .for("update")
      .limit(1);
  }
  async findLibraryFile(
    fileId: string,
    projectId: string,
    organizationId: string,
    includeDeleted = false,
  ) {
    return this.findAccessibleById(
      fileId,
      { projectId, organizationId, projectOnly: true },
      includeDeleted,
    );
  }

  /** Restoring a parent reactivates all its edges. Serialize this with attachment
   * edits and refuse to point at a target that has moved to trash. */
  async lockRestoreGraph(projectId: string, id: string) {
    await this.lockGraph(projectId, []);
    if (!(await this.findByOwner(id, "project", projectId, true))) {
      return false;
    }
    const rows = (
      await this.connection.execute<{
        id: string;
      }>(sql`SELECT preview_file_id AS id FROM media.files
      WHERE id=${id} AND preview_file_id IS NOT NULL UNION SELECT source_file_id FROM media.media_sources WHERE media_file_id=${id}`)
    ).rows;
    await this.lockGraph(projectId, [id, ...rows.map((row) => row.id)]);
    for (const child of rows) {
      if (!(await this.findById(child.id))) {
        return false;
      }
    }
    return true;
  }

  /** Serialize changes to edges, then lock endpoints in a consistent order. */
  async lockGraph(projectId: string, ids: readonly string[]) {
    await this.connection.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${"media.graph:" + projectId},0))`,
    );
    if (!ids.length) {
      return;
    }
    await this.connection
      .select({ id: files.id })
      .from(files)
      .where(inArray(files.id, [...ids]))
      .orderBy(files.id)
      .for("update");
  }

  async createsCycle(from: string, to: string, group: string) {
    const result = await this.connection.execute(sql`
      WITH RECURSIVE edges(src,dst) AS (
        SELECT id,preview_file_id FROM media.files WHERE asset_group_id=${group} AND preview_file_id IS NOT NULL
        UNION ALL SELECT s.media_file_id,s.source_file_id FROM media.media_sources s
          JOIN media.files f ON f.id=s.media_file_id WHERE f.asset_group_id=${group}
      ), reachable(id) AS (
        SELECT ${to}::uuid UNION SELECT dst FROM edges JOIN reachable ON src=id
      ) SELECT 1 FROM reachable WHERE id=${from} LIMIT 1`);
    return result.rows.length > 0;
  }

  /**
   * Find a file by ID (only ACTIVE files via deletedAt IS NULL)
   */
  async findById(fileId: string): Promise<File | null> {
    const result = await this.connection
      .select()
      .from(files)
      .where(and(eq(files.id, fileId), isNull(files.deletedAt)))
      .limit(1);

    return result[0] ?? null;
  }

  /**
   * Find multiple files by IDs (batch load, only ACTIVE via deletedAt IS NULL)
   */
  async findByIds(ids: string[]): Promise<File[]> {
    if (ids.length === 0) {
      return [];
    }

    return this.connection
      .select()
      .from(files)
      .where(and(inArray(files.id, ids), isNull(files.deletedAt)));
  }

  /**
   * Load a file owned by one exact asset-group owner. Admin mutations use this
   * method before changing a file so a global File ID cannot cross tenants.
   */
  async findByOwner(
    fileId: string,
    ownerType: AssetOwnerType,
    ownerId: string,
    includeDeleted = false,
  ): Promise<File | null> {
    const predicates = [
      eq(files.id, fileId),
      eq(assetGroups.ownerType, ownerType),
      eq(assetGroups.ownerId, ownerId),
      eq(assetGroups.closing, false),
    ];
    if (!includeDeleted) {
      predicates.push(isNull(files.deletedAt));
    }

    const result = await this.connection
      .select({ file: files })
      .from(files)
      .innerJoin(assetGroups, eq(files.assetGroupId, assetGroups.id))
      .where(and(...predicates))
      .limit(1);

    return result[0]?.file ?? null;
  }

  /**
   * Read scope for federated/admin file references. Project media, the current
   * organization media, and the authenticated user's profile media are visible.
   */
  async findAccessibleById(
    fileId: string,
    scope: FileAccessScope,
    includeDeleted = false,
  ): Promise<File | null> {
    const ownership = or(
      and(
        eq(assetGroups.ownerType, "project"),
        eq(assetGroups.ownerId, scope.projectId),
        scope.organizationId ? eq(assetGroups.organizationId, scope.organizationId) : sql`false`,
      ),
      !scope.projectOnly && scope.organizationId
        ? and(
            eq(assetGroups.ownerType, "organization"),
            eq(assetGroups.ownerId, scope.organizationId),
          )
        : undefined,
      scope.userId
        ? and(eq(assetGroups.ownerType, "user_profile"), eq(assetGroups.ownerId, scope.userId))
        : undefined,
    );

    const result = await this.connection
      .select({ file: files })
      .from(files)
      .innerJoin(assetGroups, eq(files.assetGroupId, assetGroups.id))
      .where(
        and(
          eq(files.id, fileId),
          ownership,
          eq(assetGroups.closing, false),
          eq(files.access, "PUBLIC"),
          sql`${files.origin}<>'DERIVED'`,
          includeDeleted ? undefined : isNull(files.deletedAt),
        ),
      )
      .limit(1);

    return result[0]?.file ?? null;
  }

  async findAccessibleByIds(
    ids: readonly string[],
    scope: FileAccessScope,
    includeDeleted = false,
  ): Promise<File[]> {
    if (ids.length === 0) {
      return [];
    }

    const ownership = or(
      and(
        eq(assetGroups.ownerType, "project"),
        eq(assetGroups.ownerId, scope.projectId),
        scope.organizationId ? eq(assetGroups.organizationId, scope.organizationId) : sql`false`,
      ),
      !scope.projectOnly && scope.organizationId
        ? and(
            eq(assetGroups.ownerType, "organization"),
            eq(assetGroups.ownerId, scope.organizationId),
          )
        : undefined,
      scope.userId
        ? and(eq(assetGroups.ownerType, "user_profile"), eq(assetGroups.ownerId, scope.userId))
        : undefined,
    );

    const result = await this.connection
      .select({ file: files })
      .from(files)
      .innerJoin(assetGroups, eq(files.assetGroupId, assetGroups.id))
      .where(
        and(
          inArray(files.id, [...ids]),
          ownership,
          eq(assetGroups.closing, false),
          eq(files.access, "PUBLIC"),
          sql`${files.origin}<>'DERIVED'`,
          includeDeleted ? undefined : isNull(files.deletedAt),
        ),
      );

    return result.map((row) => row.file);
  }

  async findByContentHash(assetGroupId: string, contentHash: string): Promise<File | null> {
    const [file] = await this.connection
      .select()
      .from(files)
      .where(
        and(
          eq(files.assetGroupId, assetGroupId),
          eq(files.contentHash, contentHash),
          isNull(files.deletedAt),
        ),
      )
      .limit(1);
    return file ?? null;
  }

  async lockContentIdentity(assetGroupId: string, contentHash: string): Promise<void> {
    await this.connection.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${assetGroupId}:${contentHash}`}, 0))`,
    );
  }

  // ---- Write methods ----

  /**
   * Create a new file or return existing one if idempotency key matches
   */
  async create(assetGroupId: string, data: CreateFileInput): Promise<File> {
    // Callers hold the identity and owner locks before registration.
    // Check for existing file by idempotency key
    if (data.idempotencyKey) {
      const existing = await this.findByIdempotencyKey(assetGroupId, data.idempotencyKey);
      if (existing) {
        return existing;
      }
    }

    // Check for existing file by source URL
    if (data.sourceUrl) {
      const existing = await this.findBySourceUrl(assetGroupId, data.sourceUrl);
      if (existing) {
        return existing;
      }
    }

    const id = data.id ?? crypto.randomUUID();
    const processingStatus = data.processingStatus ?? (data.isProcessed ? "READY" : "PENDING");

    const newFile: NewFile = {
      id,
      assetGroupId,
      provider: data.provider,
      url: data.url,
      origin: data.origin ?? (data.provider === "S3" ? "UPLOAD" : "EXTERNAL"),
      access: data.access ?? "PUBLIC",
      privateOwner: data.privateOwner,
      expiresAt: data.expiresAt,
      evidence: data.evidence,
      autoCollect: data.autoCollect,
      mimeType: data.mimeType ?? null,
      ext: data.ext ?? null,
      sizeBytes: data.sizeBytes ?? 0,
      originalName: data.originalName ?? null,
      width: data.width ?? null,
      height: data.height ?? null,
      durationMs: data.durationMs ?? null,
      altText: data.altText ?? null,
      mediaType: data.mediaType ?? inferMediaType(data),
      previewFileId: data.previewFileId ?? null,
      thumbhash: data.thumbhash ?? null,
      processingStatus,
      processingError: data.processingError ?? null,
      processedAt:
        data.processedAt ??
        (processingStatus === "READY" ? fromEpochMilliseconds(Date.now()) : null),
      sourceUrl: data.sourceUrl ?? null,
      contentHash: data.contentHash ?? null,
      idempotencyKey: data.idempotencyKey ?? null,

      meta: data.meta ?? null,
    };

    const result = await this.connection.insert(files).values(newFile).returning();

    return result[0];
  }

  /**
   * Update an existing file (only ACTIVE via deletedAt IS NULL)
   */
  async update(fileId: string, data: UpdateFileInput): Promise<File | null> {
    const updateData: Partial<NewFile> = {
      updatedAt: fromEpochMilliseconds(Date.now()),
    };

    if (data.altText !== undefined) {
      updateData.altText = data.altText;
    }
    if (data.originalName !== undefined) {
      updateData.originalName = data.originalName;
    }
    if (data.meta !== undefined) {
      updateData.meta = data.meta;
    }
    if (data.isProcessed !== undefined) {
      updateData.processingStatus = data.isProcessed ? "READY" : "PENDING";
      updateData.processingError = null;
      updateData.processedAt = data.isProcessed ? fromEpochMilliseconds(Date.now()) : null;
    }
    if (data.mediaType !== undefined) {
      updateData.mediaType = data.mediaType;
    }
    if (data.previewFileId !== undefined) {
      updateData.previewFileId = data.previewFileId;
    }
    if (data.thumbhash !== undefined) {
      updateData.thumbhash = data.thumbhash;
    }
    if (data.processingStatus !== undefined) {
      updateData.processingStatus = data.processingStatus;

      if (data.processedAt === undefined) {
        updateData.processedAt =
          data.processingStatus === "READY" ? fromEpochMilliseconds(Date.now()) : null;
      }
    }
    if (data.processingError !== undefined) {
      updateData.processingError = data.processingError;
    }
    if (data.processedAt !== undefined) {
      updateData.processedAt = data.processedAt;
    }

    const result = await this.connection
      .update(files)
      .set(updateData)
      .where(and(eq(files.id, fileId), isNull(files.deletedAt)))
      .returning();

    return result[0] ?? null;
  }

  /**
   * Soft delete a file (set deletedAt timestamp)
   * Note: State change to SOFT_DELETED is handled by FileDeletionStateRepository
   */
  async softDelete(fileId: string, deletedAt?: string): Promise<void> {
    await this.connection
      .update(files)
      .set({
        deletedAt: sql`COALESCE(${files.deletedAt}, ${deletedAt === undefined ? sql`clock_timestamp()` : instantParam(deletedAt)})`,
      })
      .where(and(eq(files.id, fileId), isNull(files.deletedAt)));
  }

  /**
   * Restore a soft-deleted file (clear deletedAt)
   * Note: State change to ACTIVE is handled by FileDeletionStateRepository
   */
  async restore(fileId: string): Promise<void> {
    await this.connection.update(files).set({ deletedAt: null }).where(eq(files.id, fileId));
  }

  // ---- Utility methods ----

  /**
   * Find a file by idempotency key within an asset group (ACTIVE only)
   */
  async findByIdempotencyKey(
    assetGroupId: string,
    key: string,
    includeDeleted = false,
  ): Promise<File | null> {
    const result = await this.connection
      .select()
      .from(files)
      .where(
        and(
          eq(files.assetGroupId, assetGroupId),
          eq(files.idempotencyKey, key),
          includeDeleted ? undefined : isNull(files.deletedAt),
        ),
      )
      .limit(1);

    return result[0] ?? null;
  }

  /**
   * Check if an ACTIVE file exists
   */
  async exists(fileId: string): Promise<boolean> {
    const result = await this.connection
      .select({ id: files.id })
      .from(files)
      .where(and(eq(files.id, fileId), isNull(files.deletedAt)))
      .limit(1);

    return result.length > 0;
  }

  /**
   * Find a file by source URL within an asset group (for deduplication, ACTIVE only)
   */
  async findBySourceUrl(assetGroupId: string, sourceUrl: string): Promise<File | null> {
    if (!sourceUrl) {
      return null;
    }

    const result = await this.connection
      .select()
      .from(files)
      .where(
        and(
          eq(files.assetGroupId, assetGroupId),
          eq(files.sourceUrl, sourceUrl),
          isNull(files.deletedAt),
        ),
      )
      .limit(1);

    return result[0] ?? null;
  }

  /**
   * Find a file by ID in any state (including deleted)
   */
  async findAnyById(fileId: string): Promise<File | null> {
    const result = await this.connection.select().from(files).where(eq(files.id, fileId)).limit(1);

    return result[0] ?? null;
  }

  // ---- Connection methods ----

  /**
   * Get files with Relay-style cursor pagination
   */
  async getConnection(args: FileRelayInput): Promise<FileConnectionResult> {
    const {
      where,
      orderBy,
      ownerType = "project",
      ownerId,
      organizationId,
      state = "ACTIVE",
      ...paginationArgs
    } = args;

    if (ownerType === "project" && !organizationId) {
      throw new Error("MEDIA_OWNER_MISMATCH");
    }
    const requestedLimit = paginationArgs.first ?? paginationArgs.last;
    if (requestedLimit !== undefined && requestedLimit !== null && requestedLimit > MAX_PAGE_SIZE) {
      throw new GraphQLError(
        `Requested page size ${requestedLimit} exceeds the maximum allowed size of ${MAX_PAGE_SIZE}`,
        { extensions: { code: "PAGE_SIZE_TOO_LARGE" } },
      );
    }

    // Resolve ownership in SQL. The same predicates constrain the page and count,
    // including the empty library of a project with no asset group yet.
    const groups = createQuery(assetGroups).subquery({
      select: "id",
      where: {
        ownerType: { _eq: ownerType },
        ownerId: { _eq: ownerId },
        ...(organizationId ? { organizationId: { _eq: organizationId } } : {}),
        closing: { _eq: false },
      },
    });
    let stateWhere: FileRelayInput["where"];
    if (state == null || state === "ACTIVE") {
      stateWhere = { deletedAt: { _is: null } };
    } else if (state === "DELETED") {
      stateWhere = { deletedAt: { _isNot: null } };
    }

    const queryScope: FileRelayInput["where"] = {
      ...stateWhere,
      assetGroupId: { _in: groups },
      access: { _eq: "PUBLIC" },
      origin: { _in: ["UPLOAD", "IMPORT", "EXTERNAL", "GENERATED"] },
    };

    const executeInput: FileRelayInputBase = {
      ...paginationArgs,
      select: ["id"],
      where,
      scope: queryScope,
      orderBy: orderBy?.length
        ? orderBy
        : ([
            { field: "createdAt", direction: "desc" },
            { field: "id", direction: "desc" },
          ] as FileRelayInput["orderBy"]),
    };

    // Reject malformed arguments before starting the count query.
    fileRelayQuery.getSql(executeInput);
    // Execute paginated query and count with the same filters in parallel
    const [result, totalCount] = await Promise.all([
      fileRelayQuery.execute(this.connection, executeInput),
      fileRelayQuery.count(this.connection, { where, scope: queryScope }),
    ]);

    return {
      edges: result.edges.map((edge) => ({
        cursor: edge.cursor,
        nodeId: edge.node.id,
      })),
      pageInfo: result.pageInfo,
      totalCount,
    };
  }
}
