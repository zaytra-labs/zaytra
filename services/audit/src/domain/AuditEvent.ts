import { instantSchema } from "@zaytra/drizzle-query/validation";
import { z } from "zod";
import { assertAuditContract, type DomainEvent } from "@zaytra/event-contracts";
import {
  AUDIT_FACT,
  aggregateMutationAuditSchema,
  projectAuditFact,
} from "@zaytra/event-contracts/platform";
import { AuditEventRejectedError } from "./AuditEventRejectedError.js";

export { auditRecordDigest } from "@zaytra/event-contracts/platform";

const incomingEventSchema = z
  .object({
    eventId: z.string().min(1),
    eventType: z.literal(AUDIT_FACT),
    emitKey: z.string().min(1),
    eventSequence: z.number().int().positive(),
    timestamp: instantSchema,
    source: z.string().min(1).max(64),
    payload: z
      .object({
        eventType: z.string().min(1).max(128),
        commandId: z.string().min(1),
        groupId: z.string().min(1),
        audit: aggregateMutationAuditSchema,
      })
      .strict(),
    parentWorkflowId: z.string().min(1).optional(),
    context: z
      .object({
        organizationId: z.string().trim().min(1).optional(),
        instanceId: z.string().trim().min(1).optional(),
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
export function parseAuditEvent(event: DomainEvent) {
  const parsed = incomingEventSchema.parse(event);
  const audit = parsed.payload.audit;
  const meta = audit.platform;
  if (
    !!parsed.context.instanceId === !!parsed.context.organizationId ||
    !!meta !== !!parsed.context.instanceId ||
    (meta &&
      (meta.source === "SYSTEM" ? parsed.actor?.type === "user" : parsed.actor?.type !== "user"))
  ) {
    throw new AuditEventRejectedError("Invalid instance or actor");
  }
  const org = parsed.context.organizationId ?? meta?.organizationId;
  const project = audit.projectId ?? meta?.projectId ?? null;
  try {
    assertAuditContract(parsed.payload.eventType, audit, parsed.source);
  } catch {
    throw new AuditEventRejectedError("Invalid producer or scope");
  }
  if (
    (audit.applications?.length ?? 0) > 1 ||
    (audit.applications?.[0]?.groupId ?? "aggregate") !== parsed.payload.groupId
  ) {
    throw new AuditEventRejectedError("Invalid application group");
  }
  if (
    (audit.aggregate.type === "Organization" && audit.aggregate.id !== org) ||
    (audit.aggregate.type === "Project" && audit.aggregate.id !== project)
  ) {
    throw new AuditEventRejectedError("Aggregate outside scope");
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

  return projectAuditFact(parsed);
}
