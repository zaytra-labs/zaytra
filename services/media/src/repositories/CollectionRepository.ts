import { moveToTrash } from "../lifecycle/FileLifecycle.js";
import { sql } from "drizzle-orm";
import type { Repository } from "./Repository.js";
import type { Database } from "../infrastructure/db/database.js";
import type { RemovalTarget } from "../lifecycle/requestRemoval.js";
import type { AssetGroup } from "./models/index.js";

export type Phase = "stale" | "pending" | "expired" | "trash";
export class CollectionRepository {
  constructor(private readonly repo: Repository) {}
  private get db() {
    return this.repo.txManager.getConnection() as Database;
  }
  private expires(at: string) {
    return sql`((f.access='PRIVATE' AND (f.expires_at<=${at}::timestamptz OR
      (f.evidence AND f.created_at<${at}::timestamptz-interval '24 hours'))) OR
      (f.origin='DERIVED' AND f.auto_collect))`;
  }
  async batch(phase: Phase, at: string, after: string | null, groupId?: string, stamp?: string) {
    const cursor = sql`(${after}::uuid IS NULL OR file_id>${after})`;
    if (phase === "pending") {
      return (
        await this.db.execute<
          RemovalTarget & Record<string, unknown>
        >(sql`SELECT file_id AS "fileId",generation,
      organization_id AS "organizationId" FROM media.deletion_receipt WHERE accepted_at IS NULL AND created_at<=${at}::timestamptz AND ${cursor}
      AND (${groupId ?? null}::uuid IS NULL OR asset_group_id=${groupId ?? null}) ORDER BY file_id LIMIT 100`)
      ).rows;
    }
    const predicate = {
      stale: sql`d.deletion_state='DELETING' AND d.deleting_started_at<${at}::timestamptz-interval '6 hours'`,
      expired: sql`d.deletion_state='ACTIVE' AND ${this.expires(at)}
          AND NOT EXISTS (SELECT FROM media.file_back_refs r WHERE r.file_id=f.id)
          AND NOT EXISTS (SELECT FROM media.logo_attachment a WHERE a.file_id=f.id AND released_by IS NULL)
          AND NOT EXISTS (SELECT FROM media.files p WHERE p.preview_file_id=f.id AND p.deleted_at IS NULL)
          AND NOT EXISTS (SELECT FROM media.media_sources s JOIN media.files p ON p.id=s.media_file_id
            WHERE s.source_file_id=f.id AND p.deleted_at IS NULL)`,
      trash: sql`d.deletion_state='SOFT_DELETED' AND (f.deleted_at<${at}::timestamptz-interval '30 days' OR ${this.expires(at)})
        AND (d.deletion_error_code IS NULL OR (d.deletion_error_code='RETRYABLE' AND d.failed_at<${at}::timestamptz-interval '6 hours'))`,
    }[phase];
    const order = {
      stale: sql`d.deleting_started_at`,
      trash: sql`f.deleted_at`,
      expired: sql`f.created_at`,
    }[phase];
    const seek = stamp
      ? sql`(${order},d.file_id)>(${stamp}::timestamptz,${after}::uuid)`
      : sql`TRUE`;
    return (
      await this.db.execute<
        RemovalTarget & Record<string, unknown>
      >(sql`SELECT ${order}::text AS stamp,d.storage_pending AS "storagePending", d.file_id AS "fileId",d.generation,
      CASE WHEN g.owner_type='project' THEN g.owner_id END AS "projectId",
      g.organization_id AS "organizationId",CASE WHEN d.deletion_state='DELETING' THEN json_build_object(
        'fileId',d.file_id,'generation',d.generation,'attemptId',d.attempt_id,'startedAt',d.deleting_started_at::text,'workflowId',d.workflow_id)
        END AS previous FROM media.file_deletion_states d JOIN media.files f ON f.id=d.file_id
      JOIN media.asset_groups g ON g.id=f.asset_group_id WHERE g.organization_id IS NOT NULL AND ${seek} AND ${predicate}
      ORDER BY ${order},d.file_id LIMIT 100`)
    ).rows;
  }

  async deferUnresolved(targets: RemovalTarget[]) {
    const ids = sql.join(
      targets.map(({ fileId, generation }) => sql`(${fileId}::uuid,${generation}::uuid)`),
      sql`,`,
    );
    await this.db.execute(sql`UPDATE media.file_deletion_states
      SET deletion_error_code='RETRYABLE',last_deletion_error='Cannot resolve the file organization',failed_at=now()
      WHERE (file_id,generation) IN (${ids}) AND deletion_state='SOFT_DELETED'
      AND deletion_error_code IS DISTINCT FROM 'FATAL'`);
  }

  async prepare(target: RemovalTarget, at: string, closing?: AssetGroup) {
    const { fileId, generation, organizationId } = target;
    await this.repo.file.lockById(fileId);
    const file = await this.repo.file.findAnyById(fileId);
    if (!file || (closing && file.assetGroupId !== closing.id)) {
      return false;
    }
    const state = await this.repo.fileDeletionState.findByFileId(fileId);
    if (!state || generation !== state.generation || state.deletionState === "DELETING") {
      return false;
    }
    if (
      closing &&
      state.deletionErrorCode === "RETRYABLE" &&
      state.failedAt &&
      new Date(state.failedAt).getTime() > Date.now() - 6 * 3600_000
    ) {
      return false;
    }
    if (!closing) {
      if (state.deletionState !== "ACTIVE") {
        return false;
      }
      const eligible = await this.db
        .execute(sql`SELECT FROM media.files f JOIN media.asset_groups g ON g.id=f.asset_group_id
        WHERE f.id=${fileId} AND g.organization_id=${organizationId} AND ${this.expires(at)}`);
      if (!eligible.rows.length) {
        return false;
      }
    }
    return (await moveToTrash(this.repo, fileId, true)).ok;
  }

  /** The closing owner's files are going away: every reference to them is released here. Other
   * services clean up their side on `fileHardDeleted`. A logo is released only by IAM. */
  async closureBatch(group: AssetGroup) {
    if (!group.closing) {
      throw new Error("MEDIA_OWNER_OPEN");
    }
    if (group.ownerType === "project") {
      const jobs = await this.db
        .execute(sql`SELECT 1 FROM media.url_upload_job WHERE project_id=${group.ownerId}
        AND organization_id=${group.organizationId} AND (status<>'COMPLETED' OR NOT admitted) LIMIT 1`);
      if (jobs.rows.length) {
        return null;
      }
      await this.db.execute(
        sql`DELETE FROM media.url_upload_job WHERE project_id=${group.ownerId} AND organization_id=${group.organizationId}`,
      );
    }
    if (
      (
        await this.db.execute(
          sql`SELECT FROM media.upload_attempt WHERE asset_group_id=${group.id} LIMIT 1`,
        )
      ).rows.length
    ) {
      return null;
    }
    await this.repo.file.lockGraph(group.ownerId, []);
    const rows = (
      await this.db.execute<
        RemovalTarget & Record<string, unknown>
      >(sql`SELECT f.id AS "fileId",d.generation,
      ${group.organizationId}::uuid AS "organizationId" FROM media.files f JOIN media.file_deletion_states d ON d.file_id=f.id
      WHERE f.asset_group_id=${group.id} ORDER BY f.id LIMIT 100 FOR UPDATE OF f`)
    ).rows;
    if (!rows.length) {
      if (
        (
          await this.db.execute(
            sql`SELECT FROM media.files WHERE asset_group_id=${group.id} LIMIT 1`,
          )
        ).rows.length
      ) {
        throw new Error("MEDIA_MISSING_LIFECYCLE");
      }
      return [];
    }
    if (!group.organizationId) {
      throw new Error("MEDIA_UNVERIFIED_OWNER");
    }
    const ids = sql.join(
      rows.map((row) => sql`${row.fileId}::uuid`),
      sql`,`,
    );
    await this.db.execute(
      sql`UPDATE media.files SET preview_file_id=NULL WHERE asset_group_id=${group.id} AND preview_file_id IN (${ids})`,
    );
    await this.db
      .execute(sql`DELETE FROM media.media_sources s USING media.files f WHERE f.id=s.media_file_id AND f.asset_group_id=${group.id}
      AND s.source_file_id IN (${ids})`);
    await this.db.execute(
      sql`DELETE FROM media.file_back_refs r WHERE r.file_id IN (${ids}) AND r.role<>'logo'`,
    );
    const ready: RemovalTarget[] = [];
    for (const row of rows) {
      if (await this.prepare(row, "", group)) {
        ready.push(row);
      }
    }
    if (!ready.length) {
      const states = await this.repo.fileDeletionState.findByFileIds(rows.map((row) => row.fileId));
      // Keep the durable parent alive while another claim, retry delay or operator repair is pending.
      if (
        [...states.values()].some(
          (state) => state.deletionState === "DELETING" || state.deletionErrorCode,
        )
      ) {
        return null;
      }
      throw new Error("MEDIA_CLOSURE_BLOCKED_BY_REFERENCE");
    }
    return ready;
  }
}
