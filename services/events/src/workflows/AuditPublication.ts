import {
  eventScope,
  scopeContext,
  assertAuditContract,
  auditContract,
  makeEventId,
  type AggregateMutationAudit,
  type DomainEvent,
} from "@zaytra/event-contracts";
import {
  AUDIT_FACT,
  aggregateMutationAuditSchema,
  platformEventOwner,
  type AuditFactPayload,
} from "@zaytra/event-contracts/platform";

/** An integration event and its private delivery obligations are accepted in one transaction. */
export function auditPublications(
  event: DomainEvent,
  input?: AggregateMutationAudit,
  commandId?: string,
): DomainEvent<typeof AUDIT_FACT, AuditFactPayload>[] {
  if (event.eventType === AUDIT_FACT) {
    throw new Error("Reserved Events route");
  }
  const owner = platformEventOwner(event.eventType);
  if (owner && owner.service !== event.source) {
    throw new Error("Unexpected event source");
  }
  if (!input && !auditContract(event.eventType)) {
    return [];
  }
  if (!input || !commandId?.trim()) {
    throw new Error("Missing required audit fact");
  }
  const audit = aggregateMutationAuditSchema.parse(input);
  assertAuditContract(event.eventType, audit, event.source);
  if (!event.payload || typeof event.payload !== "object" || Array.isArray(event.payload)) {
    throw new Error("Invalid audit event payload");
  }
  const payload = event.payload as { projectId?: string; organizationId?: string };
  if (
    (audit.scope === "INSTANCE") !== (eventScope(event.context).scopeType === "instance") ||
    (audit.scope === "ORGANIZATION" &&
      audit.aggregate.type === "Organization" &&
      audit.aggregate.id !== event.context.organizationId) ||
    (audit.aggregate.type === "Project" &&
      audit.aggregate.id !== (audit.projectId ?? audit.platform?.projectId)) ||
    (audit.scope === "INSTANCE" &&
      ((audit.aggregate.type === "Organization" &&
        audit.aggregate.id !== audit.platform?.organizationId) ||
        (payload.projectId != null && payload.projectId !== audit.platform?.projectId) ||
        (audit.platform?.source === "SYSTEM"
          ? event.actor?.type === "user"
          : event.actor?.type !== "user"))) ||
    event.subject.id !== audit.aggregate.id ||
    event.subject.type !== audit.aggregate.type ||
    (payload.organizationId !== undefined &&
      payload.organizationId !==
        (event.context.organizationId ?? audit.platform?.organizationId)) ||
    (audit.scope === "PROJECT" && payload.projectId !== audit.projectId) ||
    (audit.scope === "ORGANIZATION" && payload.projectId != null) ||
    (event.actor?.type === "user" && !event.actor.id)
  ) {
    throw new Error("Audit identity mismatch");
  }

  const groups = audit.applications?.length ? audit.applications : [undefined];
  return groups.map((application) => {
    const groupId = application?.groupId ?? "aggregate";
    const fact = application
      ? {
          ...audit,
          applications: [application],
          operations: audit.operations.filter((op) => application.positions.includes(op.position)),
        }
      : audit;
    const emitKey = JSON.stringify([event.source, commandId, audit.command, groupId]);
    return {
      ...event,
      eventId: makeEventId({
        ...scopeContext(eventScope(event.context)),
        emitIdentity: "audit:v1:" + emitKey,
      }),
      eventType: AUDIT_FACT,
      emitKey,
      context: {
        ...scopeContext(eventScope(event.context)),
        correlationId: event.context.correlationId,
      },
      payload: { eventType: event.eventType, commandId, groupId, audit: fact },
    };
  });
}
