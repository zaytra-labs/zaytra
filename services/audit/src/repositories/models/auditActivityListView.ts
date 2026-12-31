import { dateTimeColumn } from "@zaytra/drizzle-query";
import { sql } from "drizzle-orm";
import { text, varchar } from "drizzle-orm/pg-core";
import { auditSchema } from "./schema.js";

export const auditActivityListView = auditSchema.view("audit_activity_list_view", {
  activityId: text("activity_id").notNull(),
  itemType: varchar("item_type", { length: 16 }).$type<"ENTRY" | "COMMENT">().notNull(),
  referenceId: text("reference_id").notNull(),
  organizationId: text("organization_id").notNull(),
  projectId: text("project_id").notNull(),
  entityType: varchar("entity_type", { length: 64 }).notNull(),
  entityId: text("entity_id").notNull(),
  occurredAt: dateTimeColumn("occurred_at").notNull(),
}).as(sql`
    SELECT
      'ENTRY:' || entry.event_id AS activity_id,
      'ENTRY'::varchar(16) AS item_type,
      entry.event_id AS reference_id,
      entry.organization_id,
      entry.project_id,
      entry.target_type AS entity_type,
      entry.target_id AS entity_id,
      entry.history_at AS occurred_at
    FROM audit.audit_entry_target_list_view entry WHERE entry.project_id IS NOT NULL
    UNION ALL
    SELECT
      'COMMENT:' || comment.id::text AS activity_id,
      'COMMENT'::varchar(16) AS item_type,
      comment.id::text AS reference_id,
      comment.organization_id,
      comment.project_id,
      comment.entity_type,
      comment.entity_id,
      comment.created_at AS occurred_at
    FROM audit.audit_comments comment
  `);

export type AuditActivityListRecord = typeof auditActivityListView.$inferSelect;
