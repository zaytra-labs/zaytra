import { instant } from "@zaytra/drizzle-query";
import { createHash } from "node:crypto";
import { scopeContext, canonicalJson, type DomainEvent } from "@zaytra/event-contracts";
import type { DomainEventRecord } from "../repositories/models/domainEvents.js";
import { computePayloadHash } from "../utils/hash.js";

/** Immutable identity and routing metadata; never includes the event payload. */
export interface EventReference {
  readonly eventId: string;
  readonly eventType: string;
  readonly source: string;
  readonly context: {
    readonly instanceId?: string;
    readonly organizationId?: string;
    readonly correlationId: string;
  };
  readonly subject: { readonly type: string; readonly id: string };
  readonly payloadHash: string;
  readonly redelivery?: number;
  readonly snapshotHash: string;
  /** UTF-8 size of the canonical event snapshot; bounds the request size of a batch delivery. */
  readonly snapshotBytes: number;
}

export type SelectedEventReference = EventReference;

export function toDomainEvent(record: DomainEventRecord): DomainEvent {
  return {
    eventId: record.eventId,
    eventType: record.eventType,
    eventSequence: record.eventSequence,
    timestamp: instant(record.timestamp),
    source: record.source,
    payload: record.payload,
    emitKey: record.emitKey,
    parentWorkflowId: record.parentWorkflowId ?? undefined,
    context: {
      ...scopeContext(record),
      userId: record.userId ?? undefined,
      correlationId: record.correlationId,
      causationId: record.causationId ?? undefined,
      causation: record.causation ?? undefined,
    },
    subject: { type: record.subjectType, id: record.subjectId },
    actor: {
      type: record.actorType as "user" | "service" | "system",
      id: record.actorId ?? undefined,
    },
  };
}

export function eventSnapshotHash(event: DomainEvent): string {
  return createHash("sha256").update(canonicalJson(event)).digest("hex");
}

export function toEventReference(record: DomainEventRecord): SelectedEventReference {
  const event = toDomainEvent(record);
  return {
    eventId: record.eventId,
    eventType: record.eventType,
    source: record.source,
    context: { ...scopeContext(record), correlationId: record.correlationId },
    subject: { type: record.subjectType, id: record.subjectId },
    payloadHash: record.payloadHash,
    ...(record.redelivery ? { redelivery: record.redelivery } : {}),
    snapshotHash: eventSnapshotHash(event),
    snapshotBytes: Buffer.byteLength(canonicalJson(event)),
  };
}

/** Reorders a scoped bulk read and validates every snapshot before any handler runs. */
export function resolveEventSnapshots(
  refs: readonly EventReference[],
  records: readonly DomainEventRecord[],
): DomainEvent[] {
  const byId = new Map(records.map((record) => [record.eventId, record]));
  return refs.map((ref) => {
    const record = byId.get(ref.eventId);
    if (!record) {
      throw new Error(`Event snapshot is missing: ${ref.eventId}`);
    }
    const event = toDomainEvent(record);
    if (
      event.context.instanceId !== ref.context.instanceId ||
      event.context.organizationId !== ref.context.organizationId ||
      event.context.correlationId !== ref.context.correlationId ||
      event.source !== ref.source ||
      event.eventType !== ref.eventType ||
      event.subject.type !== ref.subject.type ||
      event.subject.id !== ref.subject.id ||
      record.payloadHash !== ref.payloadHash ||
      computePayloadHash(event.payload) !== ref.payloadHash ||
      eventSnapshotHash(event) !== ref.snapshotHash
    ) {
      throw new Error(`Event snapshot integrity check failed: ${ref.eventId}`);
    }
    return event;
  });
}
