import { and, eq } from "drizzle-orm";
import { auditEntries, auditTargets } from "./auditEntries.js";
import { auditSchema } from "./schema.js";

export const auditEntryTargetListView = auditSchema.view("audit_entry_target_list_view").as((qb) =>
  qb
    .select({
      eventId: auditEntries.eventId,
      organizationId: auditEntries.organizationId,
      projectId: auditEntries.projectId,
      aggregateType: auditEntries.aggregateType,
      aggregateId: auditEntries.aggregateId,
      actorType: auditEntries.actorType,
      actorId: auditEntries.actorId,
      action: auditEntries.action,
      command: auditEntries.command,
      sourceService: auditEntries.sourceService,
      eventType: auditEntries.eventType,
      correlationId: auditEntries.correlationId,
      historyAt: auditEntries.historyAt,
      occurredAt: auditEntries.occurredAt,
      targetType: auditTargets.targetType,
      targetId: auditTargets.targetId,
    })
    .from(auditEntries)
    .innerJoin(
      auditTargets,
      and(
        eq(auditTargets.eventId, auditEntries.eventId),
        eq(auditTargets.organizationId, auditEntries.organizationId),
      ),
    ),
);
