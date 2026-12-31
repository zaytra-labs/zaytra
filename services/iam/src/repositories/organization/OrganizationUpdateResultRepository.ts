import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { KernelError } from "@zaytra/service-runtime";
import { and, eq, isNull, sql } from "drizzle-orm";
import {
  organizationUpdateOutcome,
  type OrganizationUpdateOutcome,
} from "../../authorization/organizationUpdateOutcome.js";
import { BaseRepository } from "../BaseRepository.js";
import { organizationUpdateResult as results } from "../models/index.js";

export interface OrganizationUpdateKey {
  readonly organizationId: string;
  readonly actorId: string;
  readonly commandId: string;
  readonly inputHash: string;
}

export type Lookup =
  | { status: "conflict" }
  | {
      status: "pending" | "completed";
      outcome: OrganizationUpdateOutcome;
      mediaSettled?: true;
      eventAccepted?: true;
    };

function identity(key: OrganizationUpdateKey) {
  return and(
    eq(results.organizationId, key.organizationId),
    eq(results.actorId, key.actorId),
    eq(results.commandId, key.commandId),
  );
}

/** Independent of DBOS history and of the lifetime of the affected entities. */
export class OrganizationUpdateResultRepository extends BaseRepository {
  async find(key: OrganizationUpdateKey): Promise<Lookup | null> {
    const [row] = await this.connection.select().from(results).where(identity(key));
    if (!row) {
      return null;
    }
    if (row.inputHash !== key.inputHash) {
      return { status: "conflict" };
    }
    return {
      status: row.completedAt ? "completed" : "pending",
      outcome: organizationUpdateOutcome.parse(row.outcome),
      ...(row.mediaSettledAt ? { mediaSettled: true as const } : {}),
      ...(row.eventAcceptedAt ? { eventAccepted: true as const } : {}),
    };
  }

  private async readPreparation(key: OrganizationUpdateKey) {
    const [row] = (
      await this.connection.execute<{
        input_hash: string;
        file_id: string;
        attachment_id: string;
        cancelled_at: string | null;
        released_at: string | null;
      }>(sql`
     SELECT input_hash,file_id,attachment_id,cancelled_at,released_at FROM iam.organization_logo_preparation
     WHERE organization_id=${key.organizationId} AND actor_id=${key.actorId} AND command_id=${key.commandId}`)
    ).rows;
    return row;
  }

  private async preparation(key: OrganizationUpdateKey) {
    const row = await this.readPreparation(key);
    if (row && row.input_hash !== key.inputHash) {
      throw new KernelError("Preparation input changed", "IDEMPOTENCY_CONFLICT");
    }
    return row;
  }

  async hasPreparation(key: OrganizationUpdateKey) {
    return (await this.readPreparation(key))?.input_hash === key.inputHash;
  }
  async reserveLogo(
    key: OrganizationUpdateKey,
    fileId: string,
    attachmentId: string,
    operationTypes: readonly OrganizationUpdateOutcome["operations"][number]["type"][],
  ) {
    await this.lock(key);
    const previous = await this.find(key);
    if (previous) {
      return previous;
    }
    const row = await this.preparation(key);
    if (row) {
      if (row.cancelled_at || row.file_id !== fileId || row.attachment_id !== attachmentId) {
        throw new Error("IAM_PREPARATION_CONFLICT");
      }
    } else {
      // Serialize new preparations with irreversible owner closure. A late
      // attempt must not recreate an intent after compaction.
      const owner = await this.connection.execute(sql`
        SELECT FROM iam.organization WHERE id=${key.organizationId}
          AND lifecycle_state IN ('ACTIVE','PENDING_DELETION') AND deleted_at IS NULL FOR SHARE`);
      if (!owner.rows.length) {
        throw new KernelError("Organization closed", "PURGED");
      }
      await this.connection.execute(sql`INSERT INTO iam.organization_logo_preparation
       (organization_id,actor_id,command_id,input_hash,file_id,attachment_id,operation_types)
       VALUES (${key.organizationId},${key.actorId},${key.commandId},${key.inputHash},${fileId},
         ${attachmentId},${sql.param(operationTypes)}::text[])`);
    }
    return null;
  }

  /** A fresh statement after waiting for the writer resolves an ambiguous commit. */
  async resolveAttempt(key: OrganizationUpdateKey) {
    await this.lock(key);
    return this.find(key);
  }

  async hasRecoveryEvidence(key: OrganizationUpdateKey) {
    return this.txManager.run(async () => {
      const result = await this.resolveAttempt(key);
      return result ? result.status !== "conflict" : this.hasPreparation(key);
    });
  }

  /** Acquire the same transaction key as apply. A committed cancellation precludes any later write. */
  async resolveOrCancel(key: OrganizationUpdateKey) {
    await this.lock(key);
    const result = await this.find(key);
    if (result) {
      return { result };
    }
    const row = await this.preparation(key);
    if (!row) {
      return {};
    }
    if (!row.cancelled_at) {
      await this.connection.execute(sql`
      UPDATE iam.organization_logo_preparation SET cancelled_at=now() WHERE attachment_id=${row.attachment_id}`);
    }
    return {
      cancelled: true,
      release: row.released_at
        ? undefined
        : { fileId: row.file_id, attachmentId: row.attachment_id },
    };
  }

  async markReleased(key: OrganizationUpdateKey, attachmentId: string) {
    await this.lock(key);
    const row = await this.preparation(key);
    if (!row) {
      // The owner-wide Media acknowledgement supersedes a concurrent release.
      const terminal = await this.find(key);
      if (
        terminal?.status === "completed" &&
        terminal.outcome.kind === "rejected" &&
        terminal.outcome.operations.every((op) => op.errors[0]?.code === "PURGED")
      ) {
        return;
      }
    }
    if (!row?.cancelled_at || row.attachment_id !== attachmentId) {
      throw new Error("Unconfirmed cancellation");
    }
    await this.connection.execute(sql`UPDATE iam.organization_logo_preparation SET released_at=now()
      WHERE attachment_id=${attachmentId} AND released_at IS NULL`);
  }

  /** The caller owns the IAM transaction and the write checkpoint. No external effects here. */
  async apply(
    key: OrganizationUpdateKey,
    write: () => Promise<Extract<OrganizationUpdateOutcome, { kind: "committed" }>>,
  ): Promise<Lookup> {
    if (!this.txManager.isInTransaction()) {
      throw new Error("IAM transaction required");
    }
    await this.lock(key);
    const previous = await this.find(key);
    if (previous) {
      return previous;
    }
    const intent = await this.preparation(key);
    if (intent?.cancelled_at) {
      throw new Error("IAM_LOGO_PREPARATION_CANCELLED");
    }
    return this.insert(key, await write());
  }

  /** Only record a confirmed business rejection, after the write transaction rolled back. */
  async reject(
    key: OrganizationUpdateKey,
    outcome: Extract<OrganizationUpdateOutcome, { kind: "rejected" }>,
  ): Promise<Lookup> {
    if (this.txManager.isInTransaction()) {
      throw new Error("Rejection requires a separate transaction");
    }
    return this.txManager.run(() => this.rejectInTransaction(key, outcome));
  }

  async rejectInTransaction(
    key: OrganizationUpdateKey,
    outcome: Extract<OrganizationUpdateOutcome, { kind: "rejected" }>,
  ): Promise<Lookup> {
    await this.lock(key);
    const previous = await this.find(key);
    if (previous) {
      return previous;
    }
    const intent = await this.preparation(key);
    if (intent?.cancelled_at) {
      throw new Error("IAM_LOGO_PREPARATION_CANCELLED");
    }
    if (intent) {
      return this.insert(key, {
        ...outcome,
        media: {
          kind: "releasePrepared",
          fileId: intent.file_id,
          attachmentId: intent.attachment_id,
          effectId: key.commandId + ":release",
        },
      });
    }
    return this.insert(key, outcome);
  }

  async acknowledge(key: OrganizationUpdateKey, effect: "event" | "media", id: string) {
    await this.lock(key);
    const row = await this.find(key);
    if (!row || row.status === "conflict") {
      throw new Error("Missing matching IAM command");
    }
    const eventId = row.outcome.kind === "committed" ? row.outcome.eventId : undefined;
    const expected = effect === "media" ? row.outcome.media?.effectId : eventId;
    if (!expected || expected !== id) {
      throw new Error("Unexpected IAM effect");
    }
    const media = effect === "media";
    await this.connection
      .update(results)
      .set(
        media
          ? { mediaSettledAt: fromEpochMilliseconds(Date.now()) }
          : { eventAcceptedAt: fromEpochMilliseconds(Date.now()) },
      )
      .where(
        and(
          identity(key),
          eq(results.inputHash, key.inputHash),
          isNull(media ? results.mediaSettledAt : results.eventAcceptedAt),
        ),
      );
  }

  async complete(key: OrganizationUpdateKey): Promise<Lookup | null> {
    return this.txManager.run(async () => {
      await this.lock(key);
      const row = await this.find(key);
      if (!row || row.status !== "pending") {
        return row;
      }
      await this.connection
        .update(results)
        .set({ completedAt: fromEpochMilliseconds(Date.now()) })
        .where(
          and(
            identity(key),
            eq(results.inputHash, key.inputHash),
            isNull(results.completedAt),
            sql`(NOT (${results.outcome} ? 'media') OR ${results.mediaSettledAt} IS NOT NULL)`,
            sql`(NOT (${results.outcome} ? 'eventId') OR ${results.eventAcceptedAt} IS NOT NULL)`,
          ),
        );
      return this.find(key);
    });
  }

  private async lock(key: OrganizationUpdateKey) {
    this.requireTransaction();
    const identityKey = JSON.stringify([
      "iam.organizationUpdate",
      key.organizationId,
      key.actorId,
      key.commandId,
    ]);
    await this.connection.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${identityKey}, 0))`,
    );
    await this.connection
      .select({ id: results.commandId })
      .from(results)
      .where(identity(key))
      .for("update");
  }

  private async insert(
    key: OrganizationUpdateKey,
    value: OrganizationUpdateOutcome,
  ): Promise<Lookup> {
    const { organizationId, actorId, commandId, inputHash } = key;
    const outcome = organizationUpdateOutcome.parse(value);
    const [inserted] = await this.connection
      .insert(results)
      .values({ organizationId, actorId, commandId, inputHash, outcome })
      .returning({ commandId: results.commandId });
    if (!inserted) {
      throw new Error("Organization update result was not saved");
    }
    return { status: "pending", outcome };
  }
}
