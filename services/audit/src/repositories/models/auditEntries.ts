import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  varchar,
} from "drizzle-orm/pg-core";
import type { AggregateMutationAuditChange } from "@zaytra/event-contracts";
import {
  auditActionEnum,
  auditActorTypeEnum,
  auditOperationActionEnum,
  auditSchema,
} from "./schema.js";

export const auditEntries = auditSchema.table(
  "audit_entries",
  {
    eventId: text("event_id").primaryKey(),
    instanceId: text("instance_id").notNull(),
    organizationId: text("organization_id").notNull(),
    scope: text("scope_type").$type<"PROJECT" | "ORGANIZATION">().notNull(),
    projectId: text("project_id"),
    commandId: text("command_id").notNull(),
    groupId: text("group_id").notNull(),
    origin: text("origin").notNull().default("organization"),
    eventSequence: integer("event_sequence").notNull(),
    eventType: varchar("event_type", { length: 128 }).notNull(),
    subjectType: text("subject_type").notNull(),
    subjectId: text("subject_id").notNull(),
    aggregateType: varchar("aggregate_type", { length: 64 }).notNull(),
    aggregateId: text("aggregate_id").notNull(),
    action: auditActionEnum("action").notNull(),
    command: varchar("command", { length: 128 }).notNull(),
    actorType: auditActorTypeEnum("actor_type").notNull(),
    actorId: text("actor_id"),
    sourceService: varchar("source_service", { length: 64 }).notNull(),
    parentWorkflowId: text("parent_workflow_id"),
    correlationId: text("correlation_id").notNull(),
    schemaVersion: smallint("schema_version").notNull(),
    applications: jsonb("applications")
      .$type<readonly import("@zaytra/event-contracts").CommandApplicationFact[]>()
      .notNull(),
    historyAt: timestamp("history_at", { withTimezone: true, mode: "string" }).notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "string" }).notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    retentionUntil: timestamp("retention_until", { withTimezone: true, mode: "string" }),
    recordDigest: varchar("record_digest", { length: 64 }).notNull(),
  },
  (table) => [
    check("audit_entries_event_sequence_positive", sql`${table.eventSequence} > 0`),
    check("audit_entries_schema_version_positive", sql`${table.schemaVersion} > 0`),
    check(
      "audit_entries_actor_identity",
      sql`(${table.actorType} = 'USER' AND ${table.actorId} IS NOT NULL) OR ${table.actorType} <> 'USER'`,
    ),
    check(
      "audit_entries_subject_aggregate_type_match",
      sql`${table.subjectType} = ${table.aggregateType}`,
    ),
    check(
      "audit_entries_scope",
      sql`(${table.scope}='PROJECT' AND ${table.projectId} IS NOT NULL AND ${table.projectId}<>'') OR (${table.scope}='ORGANIZATION' AND ${table.projectId} IS NULL)`,
    ),
    unique("audit_entries_fact_unique").on(
      table.organizationId,
      table.sourceService,
      table.command,
      table.commandId,
      table.groupId,
    ),
    unique("audit_entries_subject_sequence_unique").on(
      table.organizationId,
      table.origin,
      table.subjectType,
      table.subjectId,
      table.eventSequence,
    ),
    unique("audit_entries_event_organization_unique").on(table.eventId, table.organizationId),
    index("audit_entries_organization_history")
      .on(table.organizationId, table.historyAt.desc(), table.eventId)
      .where(sql`${table.projectId} IS NULL`),
    index("audit_entries_trace").on(
      table.organizationId,
      table.projectId,
      table.correlationId,
      table.historyAt.desc(),
      table.eventId,
    ),
    index("audit_entries_project_timeline_idx").on(
      table.organizationId,
      table.projectId,
      table.historyAt.desc(),
      table.eventId,
    ),
    index("audit_entries_aggregate_timeline_idx").on(
      table.organizationId,
      table.aggregateType,
      table.aggregateId,
      table.historyAt.desc(),
      table.eventId,
    ),
    index("audit_entries_actor_timeline_idx").on(
      table.organizationId,
      table.actorType,
      table.actorId,
      table.historyAt.desc(),
    ),
  ],
);

export const auditOperations = auditSchema.table(
  "audit_operations",
  {
    eventId: text("event_id")
      .notNull()
      .references(() => auditEntries.eventId, { onDelete: "restrict" }),
    position: integer("position").notNull(),
    operationType: varchar("operation_type", { length: 128 }).notNull(),
    action: auditOperationActionEnum("action").notNull(),
    targetType: varchar("target_type", { length: 64 }),
    targetId: text("target_id"),
    changes: jsonb("changes")
      .$type<readonly AggregateMutationAuditChange[]>()
      .notNull()
      .default([]),
  },
  (table) => [
    primaryKey({ columns: [table.eventId, table.position] }),
    check("audit_operations_position_non_negative", sql`${table.position} >= 0`),
    check(
      "audit_operations_target_identity",
      sql`(${table.targetType} IS NULL AND ${table.targetId} IS NULL)
        OR (${table.targetType} IS NOT NULL AND ${table.targetId} IS NOT NULL)`,
    ),
  ],
);

export const auditTargets = auditSchema.table(
  "audit_targets",
  {
    eventId: text("event_id").notNull(),
    organizationId: text("organization_id").notNull(),
    targetType: varchar("target_type", { length: 64 }).notNull(),
    targetId: text("target_id").notNull(),
  },
  (table) => [
    foreignKey({
      name: "audit_targets_entry_organization_fk",
      columns: [table.eventId, table.organizationId],
      foreignColumns: [auditEntries.eventId, auditEntries.organizationId],
    }).onDelete("restrict"),
    primaryKey({ columns: [table.eventId, table.targetType, table.targetId] }),
    index("audit_targets_timeline_idx").on(
      table.organizationId,
      table.targetType,
      table.targetId,
      table.eventId,
    ),
  ],
);

export type AuditEntryRecord = typeof auditEntries.$inferSelect;
export type NewAuditEntryRecord = typeof auditEntries.$inferInsert;
export type AuditOperationRecord = typeof auditOperations.$inferSelect;
export type NewAuditOperationRecord = typeof auditOperations.$inferInsert;
export type AuditTargetRecord = typeof auditTargets.$inferSelect;
export type NewAuditTargetRecord = typeof auditTargets.$inferInsert;
