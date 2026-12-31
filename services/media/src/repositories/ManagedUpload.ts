import { fromEpochMilliseconds, instantParam } from "@zaytra/drizzle-query";
import {
  reserveBytes,
  tooLarge,
  uploadPolicy,
  fileCeiling,
  lockUploadPolicy,
} from "./StorageCapacity.js";
import { sql } from "drizzle-orm";
import { createHash, randomUUID } from "node:crypto";
import type { Repository } from "./Repository.js";
import type { Database } from "../infrastructure/db/database.js";
import type { CreateAssetGroupInput } from "./AssetGroupRepository.js";
import type { CreateFileInput } from "./FileRepository.js";
import type { FileLinkKey } from "./FileBackRefRepository.js";
import type { S3Client } from "../infrastructure/S3Client.js";
import { getBucketName, buildPublicUrl } from "../infrastructure/s3/index.js";

type Description = Omit<CreateFileInput, "provider" | "url" | "contentHash" | "sizeBytes"> & {
  ext: string;
  mimeType: string;
  originalName: string;
};
export interface Stored {
  attemptId: string;
  objectKey: string;
  etag?: string;
  contentHash: string;
  sizeBytes: number;
}
export interface StreamReservation {
  readonly max: number;
  readonly attemptId?: string;
  accept(size: number, declared?: boolean): Promise<void>;
}
export interface GeneratedCommand {
  key: string;
  fingerprint: string;
  link: Omit<FileLinkKey, "fileId">;
}
export class UploadConflict extends Error {}
export class ManagedUpload {
  constructor(
    private readonly repo: Repository,
    private readonly storage: S3Client,
  ) {}
  private get db() {
    return this.repo.txManager.getConnection() as Database;
  }

  private async existing(groupId: string, command: GeneratedCommand) {
    const row = (
      await this.db.execute<{ fingerprint: string; file_id: string }>(sql`SELECT fingerprint,file_id
      FROM media.generated_upload WHERE asset_group_id=${groupId} AND command_key=${command.key}`)
    ).rows[0];
    if (!row) {
      return null;
    }
    if (row.fingerprint !== command.fingerprint) {
      throw new UploadConflict("Generated command conflict");
    }
    await this.repo.file.lockById(row.file_id);
    const file = await this.repo.file.findAnyById(row.file_id);
    if (file && file.assetGroupId !== groupId) {
      throw new UploadConflict("Generated result unavailable");
    }
    const expired = !!file?.expiresAt && file.expiresAt <= fromEpochMilliseconds(Date.now());
    if (
      !file ||
      file.deletedAt ||
      expired ||
      !(await this.repo.s3Object.findByFileId(file.id)) ||
      (await this.repo.fileDeletionState.findByFileId(file.id))?.deletionState !== "ACTIVE"
    ) {
      // The earlier result can no longer be read, so the same command registers a new file.
      // An expired file loses the link of this command and becomes collectable.
      if (file && expired) {
        const { service, entityType, entityId, role } = command.link;
        await this.db.execute(sql`DELETE FROM media.file_back_refs WHERE file_id=${file.id}
          AND service=${service} AND entity_type=${entityType} AND entity_id=${entityId} AND role=${role}`);
      }
      await this.db.execute(sql`DELETE FROM media.generated_upload
        WHERE asset_group_id=${groupId} AND command_key=${command.key}`);
      return null;
    }
    if (
      !file.evidence &&
      !(await this.repo.fileBackRef.hasLink({ fileId: file.id, ...command.link }))
    ) {
      throw new UploadConflict("Generated result unavailable");
    }
    return file;
  }

  async upload(
    owner: CreateAssetGroupInput,
    content: Buffer,
    description: Description,
    command?: GeneratedCommand,
    stream?: StreamReservation,
  ) {
    if (command) {
      const existing = await this.repo.txManager.run(async () => {
        const group = await this.repo.assetGroup.getOrCreate(owner);
        return this.existing(group.id, command);
      });
      if (existing) {
        return existing;
      }
    }
    const stored = await this.store(owner, content, description, undefined, stream);
    try {
      const result = await this.repo.txManager.run(() =>
        this.register(owner, stored, description, command),
      );
      return result.file;
    } catch (error) {
      // A lost commit response must never delete an object already owned by a File.
      await this.abandon(stored.attemptId).catch(() => undefined);
      throw error;
    }
  }

  async bound(owner: CreateAssetGroupInput, operationCap: number) {
    return this.repo.txManager.run(
      async () => (await uploadPolicy(this.db, owner, operationCap)).max,
    );
  }

  /** No transaction spans a read from the network. The first chunk claims an address. */
  async withStream<T>(
    owner: CreateAssetGroupInput,
    operationCap: number,
    read: (stream: StreamReservation) => Promise<T>,
    workflowId?: string,
  ): Promise<T> {
    const max = await this.bound(owner, operationCap);
    let reserved = 0;
    let attemptId: string | undefined;
    const stream: StreamReservation = {
      max,
      get attemptId() {
        return attemptId;
      },
      accept: async (size, declared) => {
        if (!Number.isSafeInteger(size) || size < 0 || size > max) {
          tooLarge();
        }
        if (size <= reserved || owner.ownerType === "user_profile") {
          return;
        }
        const next = await this.repo.txManager.run(async () => {
          const policy = await uploadPolicy(this.db, owner, operationCap);
          const group = await this.repo.assetGroup.getOrCreate(owner);
          const bucket = await this.repo.bucket.getDefault(getBucketName());
          let previous = await this.attempt(group.id, bucket.id, workflowId, attemptId);
          if (!previous && attemptId) {
            throw Error("MEDIA_RESERVATION_LOST");
          }
          // A recovered PUT owns its exact size until registration or confirmed deletion.
          // Reuse it for identical content, but never extend its charge for a different object.
          if (previous?.content_hash) {
            if (size > policy.max) {
              tooLarge();
            }
            if (size <= previous.reserved) {
              return { id: previous.id, bytes: previous.reserved };
            }
            await this.abandon(previous.id);
            previous = undefined;
          }
          const bytes = await reserveBytes(
            this.db,
            policy,
            size,
            previous?.reserved ?? 0,
            !declared,
          );
          const id = previous?.id ?? randomUUID();
          if (previous) {
            await this.db.execute(sql`update media.upload_attempt set reserved_bytes=${bytes},
              expires_at=now()+interval '1 hour' where id=${id}`);
          } else {
            await this.db.execute(sql`insert into media.upload_attempt
              (id,asset_group_id,bucket_id,object_key,workflow_id,reserved_bytes,expires_at)
              values(${id},${group.id},${bucket.id},${"stream/" + id},${workflowId ?? null},
                ${bytes},now()+interval '1 hour')`);
          }
          return { id, bytes };
        });
        attemptId = next.id;
        reserved = next.bytes;
      },
    };
    try {
      return await read(stream);
    } finally {
      // Only a stream which never entered PUT can be unconditionally released.
      if (attemptId) {
        // A failed cleanup stays visible to GC. Preserve a committed result on a connection loss.
        await this.db
          .execute(
            sql`delete from media.upload_attempt
          where id=${attemptId} and content_hash is null`,
          )
          .catch(() => undefined);
      }
    }
  }

  private async attempt(group: string, bucket: string, workflowId?: string, attemptId?: string) {
    if (!workflowId && !attemptId) {
      return undefined;
    }
    const [row] = (
      await this.db.execute<{
        id: string;
        object_key: string;
        content_hash: string | null;
        reserved: number;
      }>(sql`select id,object_key,content_hash,reserved_bytes::float8 reserved from media.upload_attempt
      where asset_group_id=${group} and bucket_id=${bucket} and not abandoned
        and ${attemptId ? sql`id=${attemptId}` : sql`workflow_id=${workflowId}`}
      for update`)
    ).rows;
    return row;
  }

  async store(
    owner: CreateAssetGroupInput,
    content: Buffer,
    description: Description,
    workflowId?: string,
    stream?: StreamReservation,
  ): Promise<Stored> {
    if (this.repo.txManager.isInTransaction()) {
      throw Error("Cannot store bytes inside a transaction");
    }
    const contentHash = createHash("sha256").update(content).digest("hex");
    const privateFile = description.access === "PRIVATE";
    const bucketName = getBucketName() + (privateFile ? "-private" : "");
    const reservation = await this.repo.txManager.run(async () => {
      const policy = await uploadPolicy(this.db, owner, stream?.max ?? fileCeiling());
      const group = await this.repo.assetGroup.getOrCreate(owner);
      const bucket = await this.repo.bucket.getDefault(bucketName);
      let previous = await this.attempt(group.id, bucket.id, workflowId, stream?.attemptId);
      if (stream?.attemptId && !previous) {
        throw Error("MEDIA_RESERVATION_LOST");
      }
      if (previous?.content_hash && previous.content_hash !== contentHash) {
        // A remote source changed during recovery. Its first address remains charged until GC.
        await this.abandon(previous.id);
        previous = undefined;
      }
      const bytes = await reserveBytes(this.db, policy, content.length, previous?.reserved);
      const attemptId = previous?.id ?? randomUUID();
      const objectKey = previous?.content_hash
        ? previous.object_key
        : `${owner.ownerId}/${privateFile ? "generated" : "uploads"}/${attemptId}.${description.ext}`;
      if (previous) {
        await this.db.execute(sql`update media.upload_attempt set content_hash=${contentHash},
          object_key=${objectKey},size_bytes=${content.length},reserved_bytes=${bytes},
          expires_at=now()+interval '1 hour' where id=${attemptId}`);
      } else {
        await this.db.execute(sql`insert into media.upload_attempt
          (id,asset_group_id,bucket_id,object_key,content_hash,workflow_id,expires_at,reserved_bytes,size_bytes)
          values(${attemptId},${group.id},${bucket.id},${objectKey},${contentHash},${workflowId ?? null},
            now()+interval '1 hour',${bytes},${content.length})`);
      }
      return { attemptId, objectKey };
    });
    let uploaded: { etag: string };
    try {
      uploaded = await this.storage.putObject(bucketName, reservation.objectKey, content, {
        "Content-Type": description.mimeType,
        "x-amz-meta-content-hash": contentHash,
        "x-amz-meta-original-name": encodeURIComponent(description.originalName),
        ...(privateFile
          ? {
              "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(description.originalName)}`,
            }
          : {}),
      });
    } catch (error) {
      // The outcome of the write is unknown. Reconciliation removes the reserved key, and a
      // closing owner does not wait for the reservation to expire.
      await this.abandon(reservation.attemptId).catch(() => undefined);
      throw error;
    }
    return { ...reservation, etag: uploaded.etag, contentHash, sizeBytes: content.length };
  }

  /** Called from the URL transaction step or a synchronous upload's short commit. */
  async register(
    owner: CreateAssetGroupInput,
    stored: Stored,
    description: Description,
    command?: GeneratedCommand,
  ) {
    if (!this.repo.txManager.isInTransaction()) {
      throw new Error("Missing upload transaction");
    }
    // Lock before the asset group, in the same order as reservation. A completed
    // registration remains replayable even when its policy has since changed.
    const evaluate = await lockUploadPolicy(this.db, owner);
    const group = await this.repo.assetGroup.getOrCreate(owner);
    const row = (
      await this.db.execute<{ bucket_id: string }>(sql`SELECT bucket_id FROM media.upload_attempt
      WHERE id=${stored.attemptId} AND asset_group_id=${group.id} AND object_key=${stored.objectKey}
      AND content_hash=${stored.contentHash} AND size_bytes=${stored.sizeBytes} AND NOT abandoned FOR UPDATE`)
    ).rows[0];
    if (!row) {
      // The first registration may have committed while its response was lost.
      const [registered] = (
        await this.db.execute<{ file_id: string }>(sql`
        select o.file_id from media.s3_objects o join media.files f on f.id=o.file_id
        where o.upload_attempt_id=${stored.attemptId} and o.asset_group_id=${group.id}
          and o.object_key=${stored.objectKey} and f.content_hash=${stored.contentHash}
          and f.size_bytes=${stored.sizeBytes} and f.deleted_at is null for share of f`)
      ).rows;
      if (registered) {
        const file = await this.repo.file.findAnyById(registered.file_id);
        if (file) {
          return { file, reused: true };
        }
      }
      throw new Error("MEDIA_RESERVATION_LOST");
    }
    const source = description.sourceUrl;
    if (source) {
      await this.repo.file.lockContentIdentity(group.id, source);
    }
    let existing;
    if (command) {
      existing = await this.existing(group.id, command);
    } else if (source) {
      existing = await this.repo.file.findBySourceUrl(group.id, source);
    }
    if (existing) {
      await this.abandon(stored.attemptId);
      return { file: existing, reused: true };
    }
    const current = evaluate(fileCeiling());
    if (stored.sizeBytes > current.max) {
      tooLarge();
    }
    const file = await this.repo.file.create(group.id, {
      ...description,
      provider: "S3",
      isProcessed: true,
      url: description.access === "PRIVATE" ? null : buildPublicUrl(stored.objectKey),
      sizeBytes: stored.sizeBytes,
      contentHash: stored.contentHash,
    });
    await this.repo.s3Object.create(group.id, {
      fileId: file.id,
      uploadAttemptId: stored.attemptId,
      bucketId: row.bucket_id,
      objectKey: stored.objectKey,
      etag: stored.etag,
      storageClass: "STANDARD",
    });
    await this.repo.fileDeletionState.create(file.id);
    if (command) {
      // Evidence is staged for claimPrivateEvidence by the exact installation.
      if (!file.evidence) {
        const result = await this.repo.fileBackRef.linkPrivate({
          ...command.link,
          fileId: file.id,
        });
        if (result.code !== "LINKED") {
          throw new Error("Generated file attachment failed");
        }
      }
      await this.db
        .execute(sql`INSERT INTO media.generated_upload(asset_group_id,command_key,fingerprint,file_id,service,entity_type,entity_id,role)
        VALUES(${group.id},${command.key},${command.fingerprint},${file.id},${command.link.service},${command.link.entityType},${command.link.entityId},${command.link.role})`);
    }
    await this.db.execute(sql`DELETE FROM media.upload_attempt WHERE id=${stored.attemptId}`);
    return { file, reused: false };
  }

  async abandonWorkflow(workflowId: string) {
    await this.db.execute(sql`UPDATE media.upload_attempt SET abandoned=true
      WHERE workflow_id=${workflowId} AND NOT abandoned`);
  }

  async abandon(id: string) {
    await this.db.execute(sql`UPDATE media.upload_attempt SET abandoned=true WHERE id=${id}`);
  }

  async expired(after: string | null, at: string, groupId?: string) {
    return (
      await this.db.execute<{
        id: string;
        workflow_id: string | null;
        abandoned: boolean;
        project_id: string | null;
        organization_id: string | null;
      }>(sql`SELECT a.id,a.workflow_id,a.abandoned,g.organization_id,
        case when g.owner_type='project' then g.owner_id end project_id
        FROM media.upload_attempt a join media.asset_groups g on g.id=a.asset_group_id
      WHERE (abandoned OR expires_at<${instantParam(at)}) AND (${after}::uuid IS NULL OR a.id>${after})
      AND (${groupId ?? null}::uuid IS NULL OR asset_group_id=${groupId ?? null}) ORDER BY a.id LIMIT 100`)
    ).rows;
  }

  async compensate(id: string) {
    const { rows } = await this.db.execute<{
      bucket: string;
      key: string;
      written: boolean;
    }>(sql`UPDATE media.upload_attempt a SET abandoned=true FROM media.buckets b
      WHERE a.id=${id} AND a.bucket_id=b.id AND (a.abandoned OR a.expires_at<now())
      AND NOT EXISTS(SELECT FROM media.s3_objects o WHERE o.bucket_id=a.bucket_id AND o.object_key=a.object_key)
      RETURNING b.bucket_name AS bucket,a.object_key AS key,a.content_hash is not null as written`);
    if (!rows[0]) {
      return;
    }
    if (rows[0].written) {
      await this.storage.deleteObject({ bucket: rows[0].bucket, key: rows[0].key });
    }
    await this.db.execute(sql`DELETE FROM media.upload_attempt WHERE id=${id} AND abandoned`);
  }
}
