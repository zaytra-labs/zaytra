import { and, eq, inArray } from "drizzle-orm";
import { Transactional } from "@zaytra/service-runtime";
import {
  auditComments,
  type AuditCommentRecord,
  type NewAuditCommentRecord,
} from "./models/index.js";
import { BaseRepository } from "./BaseRepository.js";

export interface CreateAuditCommentInput {
  organizationId: string;
  projectId: string;
  entityType: string;
  entityId: string;
  authorUserId: string;
  message: string;
  clientMutationId: string;
}

export class AuditCommentIdempotencyConflictError extends Error {
  constructor() {
    super("The idempotency key was already used for a different audit comment");
    this.name = "AuditCommentIdempotencyConflictError";
  }
}

export class AuditCommentRepository extends BaseRepository {
  @Transactional()
  async create(input: CreateAuditCommentInput): Promise<AuditCommentRecord> {
    const values: NewAuditCommentRecord = input;
    const [created] = await this.connection
      .insert(auditComments)
      .values(values)
      .onConflictDoNothing({
        target: [
          auditComments.organizationId,
          auditComments.projectId,
          auditComments.clientMutationId,
        ],
      })
      .returning();
    if (created) {
      return created;
    }

    const existing = await this.findReplay(input);
    if (!existing) {
      throw new AuditCommentIdempotencyConflictError();
    }
    return existing;
  }

  async findReplay(input: CreateAuditCommentInput): Promise<AuditCommentRecord | null> {
    const [existing] = await this.connection
      .select()
      .from(auditComments)
      .where(
        and(
          eq(auditComments.organizationId, input.organizationId),
          eq(auditComments.projectId, input.projectId),
          eq(auditComments.clientMutationId, input.clientMutationId),
        ),
      )
      .limit(1);
    if (!existing) {
      return null;
    }
    if (!isSameComment(existing, input)) {
      throw new AuditCommentIdempotencyConflictError();
    }
    return existing;
  }

  async findById(
    id: string,
    organizationId: string,
    projectId: string,
  ): Promise<AuditCommentRecord | null> {
    const [comment] = await this.connection
      .select()
      .from(auditComments)
      .where(
        and(
          eq(auditComments.id, id),
          eq(auditComments.organizationId, organizationId),
          eq(auditComments.projectId, projectId),
        ),
      )
      .limit(1);
    return comment ?? null;
  }

  async findByIds(
    ids: readonly string[],
    organizationId: string,
    projectId: string,
  ): Promise<AuditCommentRecord[]> {
    if (ids.length === 0) {
      return [];
    }
    return this.connection
      .select()
      .from(auditComments)
      .where(
        and(
          inArray(auditComments.id, [...ids]),
          eq(auditComments.organizationId, organizationId),
          eq(auditComments.projectId, projectId),
        ),
      );
  }
}

function isSameComment(existing: AuditCommentRecord, input: CreateAuditCommentInput): boolean {
  return (
    existing.entityType === input.entityType &&
    existing.entityId === input.entityId &&
    existing.authorUserId === input.authorUserId &&
    existing.message === input.message
  );
}
