import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { historyTargets } from "../domain/HistoryTargets.js";
import { z } from "zod";
import { sql, and, eq, inArray, isNull } from "drizzle-orm";
import {
  createQuery,
  InvalidFilterError,
  createRelayQuery,
  type InferRelayInput,
  type PageInfo,
} from "@zaytra/drizzle-query";
import type { Database } from "../infrastructure/db/database.js";
import { Transactional, type TransactionManager } from "@zaytra/service-runtime";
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
  auditFilterId,
  decodeAuditActorIdentity,
  decodeAuditIdentity,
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
  sourceService?: string | null;
  eventType?: string | null;
  correlationId?: string | null;
  aggregateType?: string | null;
  actions?: readonly ("CREATE" | "UPDATE" | "DELETE")[] | null;
  commands?: readonly string[] | null;
  historyFrom?: string | null;
  historyBefore?: string | null;
  occurredFrom?: string | null;
  occurredTo?: string | null;
}

export interface AuditConnectionInput {
  first?: number | null;
  after?: string | null;
  last?: number | null;
  before?: string | null;
  where?: AuditEntryWhere | null;
  organizationId: string;
  projectId: string | null;
  includeCount?: boolean;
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
  constructor(
    db: Database,
    txManager: TransactionManager<Database>,
    private readonly instanceId: string,
  ) {
    super(db, txManager);
  }

  async recordedDigests(ids: string[], instanceId?: string) {
    if (!ids.length) {
      return new Map<string, string>();
    }
    const rows = await this.connection
      .select({ id: auditEntries.eventId, digest: auditEntries.recordDigest })
      .from(auditEntries)
      .where(and(eq(auditEntries.instanceId, this.instanceId), inArray(auditEntries.eventId, ids)));
    const known = new Map(rows.map((row) => [row.id, row.digest] as const));
    if (!instanceId) {
      return known;
    }
    const platform = await this.connection.execute<{ id: string; digest: string }>(sql`
      SELECT fact->>'eventId' AS id,digest FROM audit.platform_audit_entries
      WHERE instance_id = ${instanceId} AND fact IS NOT NULL
      AND fact->>'eventId' IN (${sql.join(
        ids.map((id) => sql`${id}`),
        sql`, `,
      )})`);
    for (const row of platform.rows) {
      known.set(row.id, row.digest);
    }
    return known;
  }

  @Transactional()
  async append(input: AuditEntryInput): Promise<{ recordedAt: string }> {
    // A linked summary outlives platform retention. Its private receipt must still
    // identify the original fact, even though its visible fields are redacted.
    if (!this.instanceId || (input.instanceId && input.instanceId !== this.instanceId)) {
      throw new AuditEventRejectedError("Unbound audit instance");
    }
    const digest = auditRecordDigest(input);
    const origin = input.scope === "INSTANCE" ? "instance" : "organization";
    if (input.scope === "INSTANCE") {
      const meta = input.platform;
      if (!input.instanceId || !meta) {
        throw new AuditEventRejectedError("Missing platform context");
      }
      const actionId = "fact:" + JSON.stringify([input.command, input.commandId, input.groupId]);
      if (meta.tenantVisible) {
        const [summary] = await this.connection
          .select({ digest: auditEntries.recordDigest, recordedAt: auditEntries.recordedAt })
          .from(auditEntries)
          .where(eq(auditEntries.eventId, input.eventId));
        if (summary) {
          if (summary.digest !== digest) {
            throw new AuditEventRejectedError("Conflicting platform fact");
          }
          return { recordedAt: summary.recordedAt };
        }
      }
      const inserted = await this.connection.execute<{ recorded_at: string }>(sql`
        INSERT INTO audit.platform_audit_entries
        (instance_id,caller,action_id,digest,actor_id,mode,source,role_snapshot,action,target,reason,result,organization_id,project_id,fact,applied_at)
        VALUES (${input.instanceId},${input.sourceService},${actionId},${digest},${input.actorId ?? input.sourceService},
        ${meta.source},${meta.source},${JSON.stringify({ role: meta.role, roleEpoch: meta.roleEpoch })}::jsonb,
        ${input.command},${input.aggregateId},'Applied mutation','ALLOWED',${meta.organizationId ?? null},
        ${input.projectId},${JSON.stringify(input)}::jsonb,${input.applications[0]?.appliedAt ?? input.occurredAt}::timestamptz)
        ON CONFLICT DO NOTHING RETURNING recorded_at::text`);
      if (!inserted.rows.length) {
        const prior = await this.connection.execute<{
          recorded_at: string;
        }>(sql`SELECT recorded_at::text
          FROM audit.platform_audit_entries WHERE instance_id=${input.instanceId} AND caller=${input.sourceService}
          AND action_id=${actionId} AND digest=${digest} FOR SHARE`);
        if (!prior.rows.length) {
          throw new AuditEventRejectedError("Conflicting platform fact");
        }
        return { recordedAt: prior.rows[0]!.recorded_at };
      }
      if (!meta.tenantVisible) {
        return { recordedAt: inserted.rows[0]!.recorded_at };
      }
      // Build a fresh summary. No actor, provenance chain, operation parameters or internal IDs.
      const type = input.projectId ? GlobalIdEntity.Project : GlobalIdEntity.Organization;
      const id = input.projectId ?? input.organizationId;
      input = {
        ...input,
        scope: input.projectId ? "PROJECT" : "ORGANIZATION",
        aggregateType: type,
        aggregateId: id,
        subjectType: type,
        subjectId: id,
        actorType: "SYSTEM",
        actorId: null,
        platform: undefined,
        instanceId: undefined,
        commandId: "platform:" + input.eventId,
        groupId: "summary",
        correlationId: input.eventId,
        occurredAt: input.applications[0]!.appliedAt,
        parentWorkflowId: null,
        operations: [],
        applications: [],
      };
    }
    const inserted = await this.connection
      .insert(auditEntries)
      .values({
        instanceId: this.instanceId,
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
        origin,
        scope: input.projectId ? "PROJECT" : "ORGANIZATION",
        applications: input.applications,
        commandId: input.commandId,
        groupId: input.groupId,
        historyAt: input.applications[0]?.appliedAt ?? input.occurredAt,
        occurredAt: input.occurredAt,
        recordDigest: digest,
      })
      .onConflictDoNothing()
      .returning({ eventId: auditEntries.eventId, recordedAt: auditEntries.recordedAt });
    if (inserted.length === 0) {
      const [existing] = await this.connection
        .select({
          digest: auditEntries.recordDigest,
          recordedAt: auditEntries.recordedAt,
          eventId: auditEntries.eventId,
        })
        .from(auditEntries)
        .where(
          and(
            eq(auditEntries.organizationId, input.organizationId),
            eq(auditEntries.sourceService, input.sourceService),
            eq(auditEntries.command, input.command),
            eq(auditEntries.commandId, input.commandId),
            eq(auditEntries.groupId, input.groupId),
          ),
        )
        .limit(1);
      if (!existing || existing.digest !== digest) {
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

    const targets = historyTargets(input);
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
    projectId: string | null,
  ): Promise<AuditEntryRecord | null> {
    const [entry] = await this.connection
      .select()
      .from(auditEntries)
      .where(
        and(
          eq(auditEntries.eventId, eventId),
          eq(auditEntries.organizationId, organizationId),
          projectId === null
            ? isNull(auditEntries.projectId)
            : eq(auditEntries.projectId, projectId),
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

  async findByEventIds(
    eventIds: readonly string[],
    organizationId: string,
    projectId: string | null,
  ) {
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
          projectId === null
            ? isNull(auditEntries.projectId)
            : eq(auditEntries.projectId, projectId),
        ),
      );
  }

  async getConnection(input: AuditConnectionInput): Promise<AuditConnectionResult> {
    const targetGlobalId = input.where?.targetId;
    const target =
      targetGlobalId != null
        ? auditFilterId("targetId", targetGlobalId, decodeAuditIdentity)
        : null;
    const where = this.connectionWhere(input);
    const scope = {
      organizationId: { _eq: input.organizationId },
      projectId: input.projectId === null ? { _is: null } : { _eq: input.projectId },
      ...(target ? { targetType: { _eq: target.type }, targetId: { _eq: target.id } } : {}),
    };
    const relayInput = {
      first: input.first ?? undefined,
      after: input.after ?? undefined,
      last: input.last ?? undefined,
      before: input.before ?? undefined,
      where,
      scope,
      orderBy: [{ field: "historyAt" as const, direction: "desc" as const }],
      select: ["eventId" as const],
    };
    // Source and normalized predicates are part of the cursor. Including the raw
    // input again would make duplicates, offsets and empty filters change its scope.
    const relayQuery = target ? auditTargetRelayQuery : auditEntryRelayQuery;
    relayQuery.getSql(relayInput);
    return this.readPage(async () => {
      const result = await relayQuery.execute(this.connection, relayInput);
      const totalCount =
        input.includeCount === false
          ? 0
          : await relayQuery.count(this.connection, { where, scope });
      return {
        edges: result.edges.map((edge) => ({ cursor: edge.cursor, nodeId: edge.node.eventId })),
        totalCount,
        pageInfo: result.pageInfo,
      };
    });
  }

  private connectionWhere(input: AuditConnectionInput) {
    const where = input.where;
    const aggregate =
      where?.aggregateId != null
        ? auditFilterId("aggregateId", where.aggregateId, decodeAuditIdentity)
        : null;
    const actor =
      where?.actorId != null
        ? auditFilterId("actorId", where.actorId, decodeAuditActorIdentity)
        : null;
    if (aggregate && where?.aggregateType && aggregate.type !== where.aggregateType) {
      throw new InvalidFilterError("aggregateType", "Incompatible aggregate type");
    }
    const historyFrom = normalizeDate("historyFrom", where?.historyFrom);
    const historyBefore = normalizeDate("historyBefore", where?.historyBefore);
    if (historyFrom && historyBefore && historyFrom >= historyBefore) {
      throw new InvalidFilterError("historyFrom", "The lower bound must precede historyBefore");
    }
    const from = normalizeDate("occurredFrom", where?.occurredFrom);
    const to = normalizeDate("occurredTo", where?.occurredTo);
    if (from && to && from > to) {
      throw new InvalidFilterError("occurredFrom", "The lower bound must not exceed occurredTo");
    }
    return {
      ...(aggregate
        ? {
            aggregateType: { _eq: aggregate.type },
            aggregateId: { _eq: aggregate.id },
          }
        : {}),
      ...(where?.aggregateType ? { aggregateType: { _eq: where.aggregateType } } : {}),
      ...(where?.sourceService ? { sourceService: { _eq: where.sourceService } } : {}),
      ...(where?.eventType ? { eventType: { _eq: where.eventType } } : {}),
      ...(where?.correlationId ? { correlationId: { _eq: where.correlationId } } : {}),
      ...(actor ? { actorType: { _eq: actor.type }, actorId: { _eq: actor.id } } : {}),
      ...(where?.actions?.length ? { action: { _in: [...new Set(where.actions)].sort() } } : {}),
      ...(where?.commands?.length ? { command: { _in: [...new Set(where.commands)].sort() } } : {}),
      ...(historyFrom || historyBefore
        ? {
            historyAt: {
              ...(historyFrom ? { _gte: historyFrom } : {}),
              ...(historyBefore ? { _lt: historyBefore } : {}),
            },
          }
        : {}),
      ...(from || to
        ? {
            occurredAt: {
              ...(from ? { _gte: from } : {}),
              ...(to ? { _lte: to } : {}),
            },
          }
        : {}),
    };
  }
}

const timestamp = z.iso.datetime({ offset: true });
function normalizeDate(field: string, value?: string | null) {
  if (value == null) {
    return undefined;
  }
  if (!timestamp.safeParse(value).success || !Number.isFinite(Date.parse(value))) {
    throw new InvalidFilterError(field, "Expected a date and time with a UTC offset");
  }
  // Normalize offsets without dropping sub-millisecond digits stored by PostgreSQL.
  const fraction = value.match(/\.(\d+)/)?.[1] ?? "";
  return (
    new Date(value).toISOString().slice(0, 19) + "." + fraction.padEnd(6, "0").slice(0, 6) + "Z"
  );
}
