import { instant } from "@zaytra/drizzle-query/time";
import { createHash } from "node:crypto";
import { canonicalJson } from "./idempotency.js";
import type { AUDIT_FACT, AuditFactPayload } from "./platform.js";
import type { DomainEvent } from "./types.js";

/** Only validated, single-group deliveries reach this shared semantic projection.
 * Events computes its receipt before dispatch. Audit independently computes the
 * same digest on ingestion, without depending on the producer's receipt. */
export function projectAuditFact(
  parsed: DomainEvent<typeof AUDIT_FACT, AuditFactPayload> & { eventSequence: number },
) {
  const audit = parsed.payload.audit;
  const meta = audit.platform;
  const org = parsed.context.organizationId ?? meta?.organizationId;
  const project = audit.projectId ?? meta?.projectId ?? null;
  const operations = [...audit.operations].sort((left, right) => left.position - right.position);
  return {
    eventId: parsed.eventId,
    organizationId: org ?? "",
    projectId: project,
    ...(meta ? { platform: meta, instanceId: parsed.context.instanceId } : {}),
    eventSequence: parsed.eventSequence,
    scope: audit.scope,
    commandId: parsed.payload.commandId,
    groupId: parsed.payload.groupId,
    eventType: parsed.payload.eventType,
    subjectType: parsed.subject.type,
    subjectId: parsed.subject.id,
    aggregateType: audit.aggregate.type,
    aggregateId: audit.aggregate.id,
    action: audit.action,
    command: audit.command,
    actorType: (parsed.actor?.type ?? "system").toUpperCase() as "USER" | "SERVICE" | "SYSTEM",
    actorId: parsed.actor?.id ?? null,
    sourceService: parsed.source,
    parentWorkflowId: parsed.parentWorkflowId ?? null,
    correlationId: parsed.context.correlationId,
    schemaVersion: audit.schemaVersion,
    occurredAt: instant(parsed.timestamp),
    applications: audit.applications ?? [],
    operations,
  };
}

export function auditRecordDigest(input: ReturnType<typeof projectAuditFact>): string {
  const {
    eventId: _eventId,
    eventSequence: _sequence,
    occurredAt: _occurredAt,
    parentWorkflowId: _parentWorkflowId,
    correlationId: _correlationId,
    ...fact
  } = input;
  return createHash("sha256").update(canonicalJson(fact)).digest("hex");
}
