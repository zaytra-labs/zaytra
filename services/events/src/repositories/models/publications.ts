import { sql } from "drizzle-orm";
import { check, integer, jsonb, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";

export const eventSubjectCounters = pgTable(
  "event_subject_counters",
  {
    scopeType: text("scope_type").$type<"organization" | "instance">().notNull(),
    scopeId: text("scope_id").notNull(),
    subjectType: text("subject_type").notNull(),
    subjectId: text("subject_id").notNull(),
    lastNumber: integer("last_number").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.scopeType, t.scopeId, t.subjectType, t.subjectId] }),
    check("event_subject_counters_last_number_check", sql`${t.lastNumber}>0`),
  ],
);

export const eventPublications = pgTable(
  "event_publications",
  {
    eventId: text("event_id").primaryKey(),
    publicationKey: text("publication_key").unique(),
    fingerprint: text("fingerprint").notNull(),
    auditReceipt: jsonb("audit_receipt").$type<{
      instanceId: string;
      source: string;
      occurredAt: string;
      digest: string;
    }>(),
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull(),
    eventSequence: integer("event_sequence").notNull(),
  },
  (t) => [check("event_publications_event_sequence_check", sql`${t.eventSequence}>0`)],
);

export const auditRedeliveries = pgTable(
  "audit_redeliveries",
  {
    scopeType: text("scope_type").$type<"organization" | "instance">().notNull(),
    scopeId: text("scope_id").notNull(),
    eventId: text("event_id").notNull(),
    generation: integer("generation").notNull(),
    reason: text("reason").notNull(),
    requestedBy: text("requested_by")
      .notNull()
      .default(sql`current_user`),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.scopeType, t.scopeId, t.eventId, t.generation] }),
    check("audit_redeliveries_reason_check", sql`length(btrim(${t.reason}))>0`),
  ],
);
