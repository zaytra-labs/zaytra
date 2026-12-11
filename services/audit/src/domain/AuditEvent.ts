import { createHash } from "node:crypto";
import { z } from "zod";
import type { AggregateMutationAudit, DomainEvent } from "@zaytra/event-contracts";
import { aggregateMutationAuditSchema } from "@zaytra/event-contracts/platform";
import { AuditEventRejectedError } from "./AuditEventRejectedError.js";

/**
 * Applications of a stored entry. The envelope was validated when the event was accepted; it is not
 * validated again, so an entry stays readable after its identity types are no longer registered.
 */
export function readAuditApplications(payload: Readonly<Record<string, unknown>>) {
  return (payload.audit as AggregateMutationAudit).applications ?? [];
}

const incomingEventSchema = z
  .object({
    eventId: z.string().min(1),
    eventType: z.string().min(1).max(128),
    emitKey: z.string().min(1),
    eventSequence: z.number().int().positive(),
    timestamp: z.string().datetime({ offset: true }),
    source: z.string().min(1).max(64),
    payload: z
      .object({
        projectId: z.string().min(1),
        audit: aggregateMutationAuditSchema,
      })
      .passthrough(),
    parentWorkflowId: z.string().min(1).optional(),
    context: z
      .object({
        organizationId: z.string().min(1),
        correlationId: z.string().min(1),
      })
      .passthrough(),
    subject: z.object({ type: z.string().min(1), id: z.string().min(1) }).strict(),
    actor: z
      .object({ type: z.enum(["user", "service", "system"]), id: z.string().min(1).optional() })
      .strict()
      .optional(),
  })
  .strict();

export type AuditEntryInput = ReturnType<typeof parseAuditEvent>;

/** Validated, privacy-safe aggregate mutation event used by the append-only projection. */
export function parseAuditEvent(event: DomainEvent<string, Record<string, unknown>>) {
  const parsed = incomingEventSchema.parse(event);
  const audit = parsed.payload.audit;
  if (parsed.payload.projectId !== audit.projectId) {
    throw new AuditEventRejectedError("Audit project ID must match the event payload project ID");
  }
  if (parsed.subject.id !== audit.aggregate.id) {
    throw new AuditEventRejectedError("Audit aggregate ID must match the event subject ID");
  }
  if (parsed.subject.type !== audit.aggregate.type) {
    throw new AuditEventRejectedError("Audit aggregate type must match the event subject type");
  }
  if (parsed.actor?.type === "user" && !parsed.actor.id) {
    throw new AuditEventRejectedError("User audit actor must have an ID");
  }

  const operations = [...audit.operations].sort((left, right) => left.position - right.position);
  return {
    eventId: parsed.eventId,
    organizationId: parsed.context.organizationId,
    projectId: audit.projectId,
    eventSequence: parsed.eventSequence,
    eventType: parsed.eventType,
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
    occurredAt: parsed.timestamp,
    payload: parsed.payload,
    operations,
  };
}

export function auditRecordDigest(input: AuditEntryInput): string {
  return createHash("sha256").update(stableJson(input)).digest("hex");
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
    .join(",")}}`;
}
