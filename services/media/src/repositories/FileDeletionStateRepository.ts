import { instantParam } from "@zaytra/drizzle-query";
import { retainedTrash } from "../lifecycle/retention.js";
import { eq, and, inArray, sql, isNotNull, type SQL } from "drizzle-orm";
import type { Database } from "../infrastructure/db/database";
import type { TransactionManager } from "@zaytra/service-runtime";
import {
  fileDeletionStates,
  files,
  type FileDeletionState,
  type NewFileDeletionState,
} from "./models";
import type { DeleteAttempt, DeleteReceipt, RestoreResult } from "../types/deletion.js";
// ---- Types ----

export interface FileWithDeletionState {
  file: typeof files.$inferSelect;
  deletionState: FileDeletionState;
}

// ---- Repository ----

export class FileDeletionStateRepository {
  constructor(
    _db: Database,
    private readonly txManager: TransactionManager<Database>,
  ) {}

  private get connection(): Database {
    return this.txManager.getConnection() as Database;
  }

  // ---- Read methods ----

  /**
   * Find deletion state by file ID
   */
  async findByFileId(fileId: string): Promise<FileDeletionState | null> {
    const result = await this.connection
      .select()
      .from(fileDeletionStates)
      .where(eq(fileDeletionStates.fileId, fileId))
      .limit(1);

    return result[0] ?? null;
  }

  /**
   * Find deletion states by multiple file IDs (batch load for DataLoader)
   */
  async findByFileIds(fileIds: string[]): Promise<Map<string, FileDeletionState>> {
    if (fileIds.length === 0) {
      return new Map();
    }

    const result = await this.connection
      .select()
      .from(fileDeletionStates)
      .where(inArray(fileDeletionStates.fileId, fileIds));

    const map = new Map<string, FileDeletionState>();
    for (const state of result) {
      map.set(state.fileId, state);
    }

    return map;
  }

  // ---- Write methods ----

  /**
   * Create initial deletion state for a file (ACTIVE by default)
   */
  async create(fileId: string): Promise<FileDeletionState> {
    const newState: NewFileDeletionState = {
      fileId,
      deletionState: "ACTIVE",
    };

    const result = await this.connection.insert(fileDeletionStates).values(newState).returning();

    return result[0];
  }

  /**
   * Soft delete a file if it is ACTIVE
   */
  async softDeleteIfEligible(fileId: string): Promise<string | null> {
    const result = await this.connection
      .update(fileDeletionStates)
      .set({
        deletionState: "SOFT_DELETED",
      })
      .where(
        and(eq(fileDeletionStates.fileId, fileId), eq(fileDeletionStates.deletionState, "ACTIVE")),
      )
      .returning({ fileId: fileDeletionStates.fileId });

    return result[0]?.fileId ?? null;
  }

  private fence(token: DeleteAttempt) {
    return sql`file_id=${token.fileId} AND deletion_state='DELETING' AND generation=${token.generation}
      AND deleting_started_at=${instantParam(token.startedAt)} AND attempt_id=${token.attemptId} AND workflow_id=${token.workflowId}`;
  }

  /** A takeover keeps the irreversible flag and rotates the attempt in one write.
   * For GC, recheck retention and cooldown at the original run cutoff under the file lock. */
  async claim(
    fileId: string,
    generation: string,
    workflowId: string,
    previous?: DeleteAttempt,
    gcAt?: string,
  ) {
    const cutoff = gcAt ? instantParam(gcAt) : sql`clock_timestamp()`;
    let eligible: SQL;
    if (previous) {
      eligible = sql`(${this.fence(previous)}) AND storage_pending AND deleting_started_at < ${cutoff} - interval '6 hours'`;
    } else if (gcAt) {
      eligible = sql`EXISTS (SELECT FROM media.files f WHERE f.id=d.file_id AND ${retainedTrash(gcAt)})`;
    } else {
      eligible = sql`deletion_state='SOFT_DELETED' AND deletion_error_code IS DISTINCT FROM 'FATAL'`;
    }
    const { rows } = await this.connection.execute<DeleteAttempt & Record<string, unknown>>(sql`
      UPDATE media.file_deletion_states AS d SET deletion_state='DELETING',attempt_id=gen_random_uuid(),
        workflow_id=${workflowId},deleting_started_at=clock_timestamp(),failed_at=NULL,storage_request_id=NULL,
        deletion_error_code=NULL,last_deletion_error=NULL
      WHERE file_id=${fileId} AND generation=${generation} AND ${eligible}
      RETURNING file_id AS "fileId",generation,attempt_id AS "attemptId",workflow_id AS "workflowId",
        deleting_started_at AS "startedAt"`);
    return rows[0] ?? null;
  }

  /** The first request may prove its own rejection. Re-entry after an unrecorded
   * result invalidates that permission for both requests, even on the same worker. */
  async authorizeStorage(token: DeleteAttempt) {
    const { rows } = await this.connection.execute<{
      requestId: string | null;
      remainingMs: number;
    }>(sql`
      UPDATE media.file_deletion_states
      SET storage_request_id=CASE WHEN NOT storage_pending THEN gen_random_uuid() END, storage_pending=true
      WHERE ${this.fence(token)} AND deleting_started_at + interval '6 hours' > clock_timestamp() + interval '90 seconds'
      RETURNING storage_request_id AS "requestId",
        floor(extract(epoch FROM deleting_started_at + interval '6 hours' - clock_timestamp()) * 1000)::int AS "remainingMs"`);
    return rows[0] ?? null;
  }

  async resetStale(token: DeleteAttempt, at: string) {
    const { rows } = await this.connection.execute(sql`UPDATE media.file_deletion_states SET
      deletion_state='SOFT_DELETED', deletion_error_code='RETRYABLE', last_deletion_error='stuck deleting timeout',
      failed_at=clock_timestamp(), deleting_started_at=NULL, attempt_id=NULL, workflow_id=NULL
      WHERE ${this.fence(token)} AND NOT storage_pending
        AND deleting_started_at < ${instantParam(at)} - interval '6 hours' RETURNING file_id`);
    return rows.length === 1;
  }

  /** A known negative result allows a fresh request while the file remains locked. */
  async retryRejected(token: DeleteAttempt, requestId: string) {
    const { rows } = await this.connection.execute(sql`UPDATE media.file_deletion_states
      SET storage_pending=false, storage_request_id=NULL
      WHERE ${this.fence(token)} AND storage_request_id=${requestId} RETURNING file_id`);
    return rows.length === 1;
  }

  async failClaim(
    token: DeleteAttempt,
    message: string,
    code: "RETRYABLE" | "FATAL" = "FATAL",
    requestId?: string,
  ) {
    const safe = requestId ? sql`storage_request_id=${requestId}` : sql`NOT storage_pending`;
    const { rows } = await this.connection.execute(sql`UPDATE media.file_deletion_states
      SET deletion_state='SOFT_DELETED', storage_pending=false, storage_request_id=NULL,
        deletion_error_code=${code}, last_deletion_error=${message}, failed_at=clock_timestamp(),
        deleting_started_at=NULL,attempt_id=NULL,workflow_id=NULL
      WHERE ${this.fence(token)} AND ${safe} RETURNING file_id`);
    return rows.length === 1;
  }

  async receipt(fileId: string, generation: string, organizationId: string) {
    const { rows } = await this.connection.execute<DeleteReceipt & Record<string, unknown>>(sql`
      SELECT file_id AS "fileId",generation,organization_id AS "organizationId",owner_type AS "ownerType",
      owner_id AS "ownerId", application_sequence::text AS "applicationSequence",
      created_at AS "appliedAt",
      accepted_at IS NOT NULL AS accepted FROM media.deletion_receipt
      WHERE file_id=${fileId} AND generation=${generation} AND organization_id=${organizationId}`);
    return rows[0] ?? null;
  }

  /** Caller holds the file lock. The receipt and physical row removal commit together. */
  async finalize(token: DeleteAttempt, organizationId: string) {
    if (!this.txManager.isInTransaction()) {
      throw new Error("Missing deletion transaction");
    }
    const lock = await this.connection.execute(
      sql`SELECT file_id FROM media.file_deletion_states WHERE ${this.fence(token)} FOR UPDATE`,
    );
    if (!lock.rows.length) {
      return null;
    }
    await this.connection.execute(sql`DELETE FROM media.media_sources s USING media.files parent
      WHERE s.source_file_id=${token.fileId} AND s.media_file_id=parent.id AND parent.deleted_at IS NOT NULL`);
    const removed = await this.connection.execute(sql`
      WITH removed AS (DELETE FROM media.files f USING media.asset_groups g
        WHERE f.id=${token.fileId} AND f.deleted_at IS NOT NULL AND g.id=f.asset_group_id AND g.organization_id=${organizationId}
        AND EXISTS(SELECT FROM media.file_deletion_states WHERE ${this.fence(token)} AND (f.provider<>'S3' OR storage_pending))
        RETURNING f.id,g.id AS group_id,g.organization_id,g.owner_type,g.owner_id)
      INSERT INTO media.deletion_receipt(file_id,generation,asset_group_id,organization_id,owner_type,owner_id,workflow_id,application_sequence)
      SELECT id,${token.generation},group_id,organization_id,owner_type,owner_id,${token.workflowId},
        CASE WHEN owner_type='project' THEN nextval('media.audit_application_order') END
      FROM removed RETURNING file_id`);
    if (!removed.rows.length) {
      throw new Error("MEDIA_DELETE_AUTHORITY_LOST");
    }
    return this.receipt(token.fileId, token.generation, organizationId);
  }

  async finalizeProfile(token: DeleteAttempt, groupId: string) {
    if (!this.txManager.isInTransaction()) {
      throw new Error("Missing deletion transaction");
    }
    const result = await this.connection.execute(sql`
      WITH removed AS (DELETE FROM media.files f USING media.asset_groups g
        WHERE f.id=${token.fileId} AND f.deleted_at IS NOT NULL AND g.id=f.asset_group_id AND g.id=${groupId}
        AND g.owner_type='user_profile' AND g.organization_id IS NULL
        AND EXISTS(SELECT FROM media.file_deletion_states WHERE ${this.fence(token)} AND storage_pending)
        RETURNING f.id,g.id AS group_id)
      INSERT INTO media.profile_deletion_receipt(file_id,generation,asset_group_id)
      SELECT id,${token.generation},group_id FROM removed RETURNING file_id`);
    return !!result.rows.length;
  }

  async acknowledge(receipt: DeleteReceipt) {
    const { rows } = await this.connection
      .execute(sql`UPDATE media.deletion_receipt SET accepted_at=coalesce(accepted_at,now())
      WHERE file_id=${receipt.fileId} AND generation=${receipt.generation} AND organization_id=${receipt.organizationId} RETURNING file_id`);
    if (!rows.length) {
      throw new Error("MEDIA_DELETE_RECEIPT_MISSING");
    }
  }

  /**
   * Clear error attributes on SOFT_DELETED files
   */
  async clearError(fileId: string): Promise<boolean> {
    const result = await this.connection
      .update(fileDeletionStates)
      .set({
        deletionErrorCode: null,
        lastDeletionError: null,
        failedAt: null,
      })
      .where(
        and(
          eq(fileDeletionStates.fileId, fileId),
          eq(fileDeletionStates.deletionState, "SOFT_DELETED"),
          isNotNull(fileDeletionStates.deletionErrorCode),
        ),
      )
      .returning({ fileId: fileDeletionStates.fileId });

    return result.length > 0;
  }

  /**
   * Restore a soft-deleted file to ACTIVE state
   */
  async restore(fileId: string): Promise<RestoreResult> {
    // A GC claimant can acquire the row while a restore is waiting. Recheck under the row lock.
    const [restored] = await this.connection
      .update(fileDeletionStates)
      .set({
        deletionState: "ACTIVE",
        generation: sql`gen_random_uuid()`,
        deletionErrorCode: null,
        lastDeletionError: null,
        failedAt: null,
        deletingStartedAt: null,
      })
      .where(
        and(
          eq(fileDeletionStates.fileId, fileId),
          eq(fileDeletionStates.deletionState, "SOFT_DELETED"),
        ),
      )
      .returning({ fileId: fileDeletionStates.fileId });
    if (restored) {
      return { success: true };
    }
    const current = await this.findByFileId(fileId);
    return {
      success: false,
      error: current?.deletionState === "DELETING" ? "FILE_BEING_DELETED" : "INVALID_STATE",
    };
  }

  /**
   * Check if deletion state exists
   */
  async exists(fileId: string): Promise<boolean> {
    const result = await this.connection
      .select({ fileId: fileDeletionStates.fileId })
      .from(fileDeletionStates)
      .where(eq(fileDeletionStates.fileId, fileId))
      .limit(1);

    return result.length > 0;
  }
}
