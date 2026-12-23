import { sql } from "drizzle-orm";
import type { Repository } from "../repositories/Repository.js";
import type { S3Client } from "../infrastructure/S3Client.js";
import type { Database } from "../infrastructure/db/database.js";
import { moveToTrash } from "./FileLifecycle.js";

/** A platform profile has no organization. Only IAM closure, expiry or retained trash
 * can authorize disposal. A pending claim is irreversible and retries the same key. */
export class ProfileCollection {
  constructor(
    private readonly repo: Repository,
    private readonly storage: S3Client,
  ) {}
  private get db() {
    return this.repo.txManager.getConnection() as Database;
  }

  private eligible(at: string) {
    return sql`g.owner_type='user_profile' AND g.organization_id IS NULL AND f.provider='S3'
      AND (g.closing OR f.deleted_at < ${at}::timestamptz - interval '30 days'
        OR f.expires_at <= ${at}::timestamptz OR d.workflow_id='media-profile:'||g.id::text)
      AND d.deletion_error_code IS DISTINCT FROM 'FATAL'`;
  }

  async batch(at: string, groupId?: string) {
    return (
      await this.db.execute<{ id: string }>(sql`SELECT f.id FROM media.files f
      JOIN media.asset_groups g ON g.id=f.asset_group_id JOIN media.file_deletion_states d ON d.file_id=f.id
      WHERE ${this.eligible(at)} AND (${groupId ?? null}::uuid IS NULL OR g.id=${groupId ?? null})
      AND NOT EXISTS (SELECT FROM media.file_back_refs r WHERE r.file_id=f.id)
      ORDER BY f.id LIMIT 100`)
    ).rows;
  }

  async remove(id: string, at: string) {
    const target = await this.repo.txManager.run(async () => {
      await this.repo.file.lockById(id);
      const {
        rows: [row],
      } = await this.db.execute<{
        group_id: string;
        generation: string;
        deletion_state: string;
        bucket: string;
        key: string;
      }>(sql`
        SELECT g.id AS group_id,d.generation,d.deletion_state,b.bucket_name AS bucket,o.object_key AS key
        FROM media.files f JOIN media.asset_groups g ON g.id=f.asset_group_id
        JOIN media.file_deletion_states d ON d.file_id=f.id
        JOIN media.s3_objects o ON o.file_id=f.id AND o.asset_group_id=g.id
        JOIN media.buckets b ON b.id=o.bucket_id
        WHERE f.id=${id} AND ${this.eligible(at)}`);
      if (!row || (await this.repo.fileBackRef.activeUsage(id)).length) {
        return null;
      }
      const workflowId = "media-profile:" + row.group_id;
      if (row.deletion_state !== "DELETING") {
        if (!(await moveToTrash(this.repo, id, true)).ok) {
          return null;
        }
        const token = await this.repo.fileDeletionState.claim(id, row.generation, workflowId);
        if (!token || !(await this.repo.fileDeletionState.authorizeStorage(token))) {
          throw new Error("MEDIA_PROFILE_CLAIM_LOST");
        }
      }
      const claim = await this.db.execute<{
        attempt_id: string;
        started_at: string;
      }>(sql`SELECT attempt_id,deleting_started_at::text AS started_at FROM media.file_deletion_states
        WHERE file_id=${id} AND generation=${row.generation} AND workflow_id=${workflowId} AND storage_pending AND deletion_state='DELETING'`);
      const current = claim.rows[0];
      if (!current) {
        return null;
      }
      return {
        object: { bucket: row.bucket, key: row.key },
        token: {
          fileId: id,
          generation: row.generation,
          workflowId,
          attemptId: current.attempt_id,
          startedAt: current.started_at,
        },
        groupId: row.group_id,
      };
    });
    if (!target) {
      return false;
    }
    await this.storage.deleteObject(target.object);
    return this.repo.txManager.run(async () => {
      await this.repo.file.lockById(id);
      if ((await this.repo.fileBackRef.activeUsage(id)).length) {
        throw new Error("MEDIA_PROFILE_IN_USE");
      }
      return this.repo.fileDeletionState.finalizeProfile(target.token, target.groupId);
    });
  }
}
