import { and, eq, inArray } from "drizzle-orm";
import {
  createQuery,
  createRelayQuery,
  type InferRelayInput,
  type PageInfo,
} from "@zaytra/drizzle-query";
import { Transactional } from "@zaytra/service-runtime";
import {
  AuditEventRejectedError,
  auditRecordDigest,
  type AuditEntryInput,
} from "../domain/index.js";
import {
  auditEntryTargetListView,
  auditEntries,
  auditOperations,
  auditTargets,
  type AuditEntryRecord,
  type AuditOperationRecord,
} from "./models/index.js";
import {
  decodeAuditActorIdentity,
  decodeAuditIdentity,
  type AuditIdentity,
} from "./global-id-where-mappers.js";
import { BaseRepository } from "./BaseRepository.js";

export const auditEntryRelayQuery = createRelayQuery(
  createQuery(auditEntries).include(["eventId"]).maxLimit(100).defaultLimit(50),
  { name: "auditEntry", tieBreaker: "eventId" },
);

export type AuditEntryRelayInput = InferRelayInput<typeof auditEntryRelayQuery>;

const auditTargetRelayQuery = createRelayQuery(
  createQuery(auditEntryTargetListView).include(["eventId"]).maxLimit(100).defaultLimit(50),
  { name: "auditEntry", tieBreaker: "eventId" },
);

export interface AuditEntryWhere {
  aggregateId?: string | null;
  targetId?: string | null;
  actorId?: string | null;
  actions?: readonly ("CREATE" | "UPDATE" | "DELETE")[] | null;
  commands?: readonly string[] | null;
  occurredFrom?: string | null;
  occurredTo?: string | null;
}

export interface AuditConnectionInput {
  first?: number | null;
  after?: string | null;
  last?: number | null;
  before?: string | null;
  where?: AuditEntryWhere | null;
  targetId?: string | null;
  organizationId: string;
  projectId: string;
}

export interface AuditConnectionResult {
  edges: Array<{ cursor: string; nodeId: string }>;
  pageInfo: PageInfo;
  totalCount: number;
}

/**
 * Persistence boundary for the immutable audit projection.
 * Query and ingestion methods are intentionally added with the business implementation.
 */
export class AuditEntryRepository extends BaseRepository {
  @Transactional()
  async append(input: AuditEntryInput): Promise<{ recordedAt: string }> {
    const inserted = await this.connection
      .insert(auditEntries)
      .values({
        eventId: input.eventId,
        organizationId: input.organizationId,
        projectId: input.projectId,
        eventSequence: input.eventSequence,
        eventType: input.eventType,
        subjectType: input.subjectType,
        subjectId: input.subjectId,
        aggregateType: input.aggregateType,
        aggregateId: input.aggregateId,
        action: input.action,
        command: input.command,
        actorType: input.actorType,
        actorId: input.actorId,
        sourceService: input.sourceService,
        parentWorkflowId: input.parentWorkflowId,
        correlationId: input.correlationId,
        schemaVersion: input.schemaVersion,
        payload: input.payload,
        occurredAt: input.occurredAt,
        recordDigest: auditRecordDigest(input),
      })
      .onConflictDoNothing({ target: auditEntries.eventId })
      .returning({ eventId: auditEntries.eventId, recordedAt: auditEntries.recordedAt });
    if (inserted.length === 0) {
      const [existing] = await this.connection
        .select({ digest: auditEntries.recordDigest, recordedAt: auditEntries.recordedAt })
        .from(auditEntries)
        .where(eq(auditEntries.eventId, input.eventId))
        .limit(1);
      if (!existing || existing.digest !== auditRecordDigest(input)) {
        throw new AuditEventRejectedError(
          "Audit event ID conflicts with a different immutable record",
        );
      }
      return { recordedAt: existing.recordedAt };
    }

    // An envelope may carry no operations; an empty insert is an error in Drizzle.
    if (input.operations.length > 0) {
      await this.connection.insert(auditOperations).values(
        input.operations.map((operation) => ({
          eventId: input.eventId,
          position: operation.position,
          operationType: operation.type,
          action: operation.action,
          targetType: operation.target?.type ?? null,
          targetId: operation.target?.id ?? null,
          changes: operation.changes,
        })),
      );
    }

    const targets = new Map<string, { targetType: string; targetId: string }>();
    targets.set(auditIdentityKey(input.aggregateType, input.aggregateId), {
      targetType: input.aggregateType,
      targetId: input.aggregateId,
    });
    for (const operation of input.operations) {
      if (!operation.target) {
        continue;
      }
      const key = auditIdentityKey(operation.target.type, operation.target.id);
      if (!targets.has(key)) {
        targets.set(key, {
          targetType: operation.target.type,
          targetId: operation.target.id,
        });
      }
    }
    await this.connection.insert(auditTargets).values(
      [...targets.values()].map((target) => ({
        eventId: input.eventId,
        organizationId: input.organizationId,
        ...target,
      })),
    );
    return { recordedAt: inserted[0]!.recordedAt };
  }

  async findByEventId(
    eventId: string,
    organizationId: string,
    projectId: string,
  ): Promise<AuditEntryRecord | null> {
    const [entry] = await this.connection
      .select()
      .from(auditEntries)
      .where(
        and(
          eq(auditEntries.eventId, eventId),
          eq(auditEntries.organizationId, organizationId),
          eq(auditEntries.projectId, projectId),
        ),
      )
      .limit(1);
    return entry ?? null;
  }

  async findOperations(eventId: string) {
    return this.connection
      .select()
      .from(auditOperations)
      .where(eq(auditOperations.eventId, eventId))
      .orderBy(auditOperations.position);
  }

  async findOperationsByEventIds(eventIds: readonly string[]) {
    if (eventIds.length === 0) {
      return new Map<string, AuditOperationRecord[]>();
    }
    const operations = await this.connection
      .select()
      .from(auditOperations)
      .where(inArray(auditOperations.eventId, [...eventIds]))
      .orderBy(auditOperations.eventId, auditOperations.position);
    const grouped = new Map<string, AuditOperationRecord[]>();
    for (const operation of operations) {
      const group = grouped.get(operation.eventId);
      if (group) {
        group.push(operation);
      } else {
        grouped.set(operation.eventId, [operation]);
      }
    }
    return grouped;
  }

  async findByEventIds(eventIds: readonly string[], organizationId: string, projectId: string) {
    if (eventIds.length === 0) {
      return [];
    }
    return this.connection
      .select()
      .from(auditEntries)
      .where(
        and(
          inArray(auditEntries.eventId, [...eventIds]),
          eq(auditEntries.organizationId, organizationId),
          eq(auditEntries.projectId, projectId),
        ),
      );
  }

  async getConnection(input: AuditConnectionInput): Promise<AuditConnectionResult> {
    const targetGlobalId = input.targetId ?? input.where?.targetId;
    const target = targetGlobalId != null ? decodeAuditIdentity(targetGlobalId) : null;
    const where = this.connectionWhere(input);
    const scope = {
      organizationId: { _eq: input.organizationId },
      projectId: { _eq: input.projectId },
      ...(target ? { targetType: { _eq: target.type }, targetId: { _eq: target.id } } : {}),
    };
    const relayInput = {
      first: input.first ?? (input.last == null ? 50 : undefined),
      after: input.after ?? undefined,
      last: input.last ?? undefined,
      before: input.before ?? undefined,
      where,
      scope,
      orderBy: [{ field: "occurredAt" as const, direction: "desc" as const }],
      filters: {
        organizationId: input.organizationId,
        projectId: input.projectId,
        where: input.where ?? null,
        targetId: targetGlobalId ?? null,
      },
    };
    const relayQuery = target ? auditTargetRelayQuery : auditEntryRelayQuery;
    const [result, totalCount] = await Promise.all([
      relayQuery.execute(this.connection, relayInput),
      relayQuery.count(this.connection, { where, scope }),
    ]);

    return {
      edges: result.edges.map((edge) => ({ cursor: edge.cursor, nodeId: edge.node.eventId })),
      totalCount,
      pageInfo: result.pageInfo,
    };
  }

  private connectionWhere(input: AuditConnectionInput) {
    const where = input.where;
    const aggregate = where?.aggregateId != null ? decodeAuditIdentity(where.aggregateId) : null;
    const actor = where?.actorId != null ? decodeAuditActorIdentity(where.actorId) : null;
    return {
      ...(aggregate
        ? {
            aggregateType: { _eq: aggregate.type },
            aggregateId: { _eq: aggregate.id },
          }
        : {}),
      ...(actor ? { actorType: { _eq: actor.type }, actorId: { _eq: actor.id } } : {}),
      ...(where?.actions?.length ? { action: { _in: [...where.actions] } } : {}),
      ...(where?.commands?.length ? { command: { _in: [...where.commands] } } : {}),
      ...(where?.occurredFrom || where?.occurredTo
        ? {
            occurredAt: {
              ...(where.occurredFrom ? { _gte: normalizeDate(where.occurredFrom) } : {}),
              ...(where.occurredTo ? { _lte: normalizeDate(where.occurredTo) } : {}),
            },
          }
        : {}),
    };
  }
}

function normalizeDate(value: string): string {
  if (Number.isNaN(Date.parse(value))) {
    throw new Error("Invalid audit timestamp filter");
  }
  return value;
}

function auditIdentityKey(type: string, id: string): string {
  return JSON.stringify([type, id]);
}
