import { readAuditApplications } from "../../domain/AuditEvent.js";
import type { ServiceContext } from "../../context/types.js";
import {
  encodeAuditActorId,
  encodeAuditEntryId,
  encodeAuditIdentity,
} from "../../repositories/global-id-where-mappers.js";
import type { AuditEntryRecord, AuditOperationRecord } from "../../repositories/models/index.js";

export async function mapAuditEntry(
  entry: AuditEntryRecord,
  context: ServiceContext,
  operations?: readonly AuditOperationRecord[],
) {
  const entryOperations =
    operations ?? (await context.kernel.repository.entries.findOperations(entry.eventId));
  return {
    id: encodeAuditEntryId(entry.eventId),
    eventId: entry.eventId,
    sequence: entry.eventSequence,
    eventType: entry.eventType,
    occurredAt: entry.occurredAt,
    applications: readAuditApplications(entry.payload).map((application) => ({
      ...application,
      subject: {
        type: application.subject.type,
        id: encodeAuditIdentity(application.subject.type, application.subject.id),
      },
    })),
    recordedAt: entry.recordedAt,
    action: entry.action,
    command: entry.command,
    payload: entry.payload,
    aggregate: {
      type: entry.aggregateType,
      id: encodeAuditIdentity(entry.aggregateType, entry.aggregateId),
    },
    actor: {
      type: entry.actorType,
      id: entry.actorId ? encodeAuditActorId(entry.actorType, entry.actorId) : null,
      user:
        entry.actorType === "USER" && entry.actorId
          ? {
              __typename: "User" as const,
              id: encodeAuditActorId(entry.actorType, entry.actorId),
            }
          : null,
    },
    operations: entryOperations.map((operation) => ({
      position: operation.position,
      type: operation.operationType,
      action: operation.action,
      target:
        operation.targetType && operation.targetId
          ? {
              type: operation.targetType,
              id: encodeAuditIdentity(operation.targetType, operation.targetId),
            }
          : null,
      changes: operation.changes,
    })),
    source: {
      service: entry.sourceService,
      workflowId: entry.parentWorkflowId,
      correlationId: entry.correlationId,
    },
  };
}
