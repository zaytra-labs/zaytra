import { instantParam } from "@zaytra/drizzle-query";
import { storageAttempt } from "./storageAttempt.js";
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
      AND (g.closing OR f.deleted_at < ${instantParam(at)} - interval '30 days'
        OR f.expires_at <= ${instantParam(at)} OR d.workflow_id='media-profile:'||g.id::text)
      AND d.deletion_error_code IS DISTINCT FROM 'FATAL'
      AND (d.failed_at IS NULL OR d.failed_at < ${instantParam(at)} - interval '6 hours')`;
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
    const started = performance.now();
    const target = await this.repo.txManager.run(async () => {
      await this.repo.file.lockById(id);
      const {
        rows: [row],
      } = await this.db.execute<{
        group_id: string;
        generation: string;
        deletion_state: string;
        workflow_id: string | null;
        started_at: string | null;
        attempt_id: string | null;
        storage_pending: boolean;
        bucket: string;
        key: string;
      }>(sql`
        SELECT g.id AS group_id,d.generation,d.deletion_state,d.workflow_id,d.attempt_id,d.storage_pending,
          d.deleting_started_at AS started_at,b.bucket_name AS bucket,o.object_key AS key
        FROM media.files f JOIN media.asset_groups g ON g.id=f.asset_group_id
        JOIN media.file_deletion_states d ON d.file_id=f.id
        JOIN media.s3_objects o ON o.file_id=f.id AND o.asset_group_id=g.id
        JOIN media.buckets b ON b.id=o.bucket_id AND b.deleted_at IS NULL
        WHERE f.id=${id} AND ${this.eligible(at)}`);
      if (!row || (await this.repo.fileBackRef.activeUsage(id)).length) {
        return null;
      }
      const workflowId = "media-profile:" + row.group_id;
      const states = this.repo.fileDeletionState;
      if (row.deletion_state !== "DELETING") {
        if (!(await moveToTrash(this.repo, id, true)).ok) {
          return null;
        }
      } else if (
        row.workflow_id !== workflowId ||
        !row.storage_pending ||
        !row.started_at ||
        !row.attempt_id
      ) {
        return null;
      }
      let token =
        row.deletion_state === "DELETING"
          ? {
              fileId: id,
              generation: row.generation,
              workflowId,
              attemptId: row.attempt_id!,
              startedAt: row.started_at!,
            }
          : await states.claim(id, row.generation, workflowId);
      if (!token) {
        throw new Error("MEDIA_PROFILE_CLAIM_LOST");
      }
      let authorization = await states.authorizeStorage(token);
      if (!authorization && row.storage_pending) {
        // Profile disposal has a permanent group owner and no DBOS execution.
        // Transfer only a fully expired attempt, without reopening the file.
        token = await states.claim(id, row.generation, workflowId, token);
        if (!token) {
          return null;
        }
        authorization = await states.authorizeStorage(token);
      }
      if (!authorization) {
        throw new Error("MEDIA_PROFILE_CLAIM_LOST");
      }
      return {
        object: { bucket: row.bucket, key: row.key },
        token,
        authorization,
        groupId: row.group_id,
      };
    });
    if (!target) {
      return false;
    }
    const outcome = await storageAttempt(
      this.storage,
      target.object,
      target.authorization,
      started,
    );
    if (outcome.kind === "lost") {
      return false;
    }
    if (outcome.kind === "rejected") {
      if (outcome.requestId) {
        await this.repo.fileDeletionState.failClaim(
          target.token,
          "Storage rejected object deletion",
          outcome.code,
          outcome.requestId,
        );
      }
      throw new Error("MEDIA_STORAGE_DELETE_REJECTED");
    }
    return this.repo.txManager.run(async () => {
      await this.repo.file.lockById(id);
      if ((await this.repo.fileBackRef.activeUsage(id)).length) {
        throw new Error("MEDIA_PROFILE_IN_USE");
      }
      return this.repo.fileDeletionState.finalizeProfile(target.token, target.groupId);
    });
  }
}
