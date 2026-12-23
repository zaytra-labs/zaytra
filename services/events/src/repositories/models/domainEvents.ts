import {
  bigint,
  check,
  index,
  integer,
  jsonb,
  pgSequence,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { EventCausationMetadata } from "@zaytra/event-contracts";

/** Commit-order position assigned under the subject lock; pages are selected in this order. */
export const DOMAIN_EVENTS_DISPATCH_POSITION_SEQ = "domain_events_dispatch_position_seq";
export const domainEventsDispatchPosition = pgSequence(DOMAIN_EVENTS_DISPATCH_POSITION_SEQ);

/** pending → claimed → dispatching → dispatched | failed. */
export type DomainEventStatus = "pending" | "claimed" | "dispatching" | "dispatched" | "failed";

export const domainEvents = pgTable(
  "domain_events",
  {
    eventId: text("event_id").primaryKey(),
    eventType: text("event_type").notNull(),
    eventSequence: integer("event_sequence").notNull(),
    source: text("source").notNull(),
    timestamp: timestamp("timestamp", { withTimezone: true }).notNull(),
    scopeType: text("scope_type").$type<"organization" | "instance">().notNull(),
    scopeId: text("scope_id").notNull(),
    userId: text("user_id"),
    correlationId: text("correlation_id").notNull(),
    causationId: text("causation_id"),
    causation: jsonb("causation").$type<EventCausationMetadata>(),
    emitKey: text("emit_key").notNull(),
    parentWorkflowId: text("parent_workflow_id"),
    payload: jsonb("payload").notNull(),
    payloadHash: text("payload_hash").notNull(),
    status: text("status").$type<DomainEventStatus>().notNull().default("pending"),
    redelivery: integer("redelivery").notNull().default(0),
    dispatchPosition: bigint("dispatch_position", { mode: "number" }).notNull(),
    /** Owning `events.dispatchPage` workflow from `claimed` until the settled status. */
    lockedBy: text("locked_by"),
    dispatchStartedAt: timestamp("dispatch_started_at", { withTimezone: true }),
    dispatchCompletedAt: timestamp("dispatch_completed_at", { withTimezone: true }),
    subjectType: text("subject_type").notNull(),
    subjectId: text("subject_id").notNull(),
    actorType: text("actor_type").notNull().default("service"),
    actorId: text("actor_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "domain_events_status_chk",
      sql`${table.status} IN ('pending', 'claimed', 'dispatching', 'dispatched', 'failed')`,
    ),
    index("idx_events_type").on(table.eventType),
    index("idx_events_correlation").on(table.correlationId),
    index("idx_events_status").on(table.status),
    index("idx_events_parent_workflow").on(table.parentWorkflowId, table.eventType),
    index("idx_events_organization_timestamp").on(table.scopeType, table.scopeId, table.timestamp),
    index("idx_events_subject_timeline").on(
      table.scopeType,
      table.scopeId,
      table.subjectType,
      table.subjectId,
      table.eventSequence,
      table.timestamp,
    ),
    index("idx_events_type_timestamp").on(
      table.scopeType,
      table.scopeId,
      table.eventType,
      table.timestamp,
    ),
    index("idx_domain_events_pending").on(table.status, table.createdAt),
    index("domain_events_unconfirmed_audit_idx")
      .on(table.scopeType, table.scopeId, table.timestamp)
      .where(sql`${table.eventType} = 'auditFactRecorded' AND ${table.status} <> 'dispatched'`),
    index("idx_domain_events_dispatch_pending")
      .on(table.scopeType, table.scopeId, table.dispatchPosition)
      .where(sql`${table.status} = 'pending'`),
    index("idx_domain_events_dispatch_window")
      .on(table.scopeType, table.scopeId, table.status, table.lockedBy)
      .where(sql`${table.status} IN ('claimed', 'dispatching')`),
    uniqueIndex("domain_events_subject_sequence_unique").on(
      table.scopeType,
      table.scopeId,
      table.subjectType,
      table.subjectId,
      table.eventSequence,
    ),
  ],
);

type StoredEvent = typeof domainEvents.$inferSelect;
export type DomainEventRecord = Omit<StoredEvent, "redelivery"> & { redelivery?: number };
export type NewDomainEventRecord = typeof domainEvents.$inferInsert;
