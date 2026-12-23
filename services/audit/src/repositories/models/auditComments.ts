import { sql } from "drizzle-orm";
import { check, index, text, timestamp, unique, uuid, varchar } from "drizzle-orm/pg-core";
import { auditSchema } from "./schema.js";

export const auditComments = auditSchema.table(
  "audit_comments",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`uuidv7()`),
    organizationId: text("organization_id").notNull(),
    projectId: text("project_id").notNull(),
    entityType: varchar("entity_type", { length: 64 }).notNull(),
    entityId: text("entity_id").notNull(),
    authorUserId: text("author_user_id").notNull(),
    message: text("message").notNull(),
    clientMutationId: text("client_mutation_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("audit_comments_message_length", sql`length(btrim(${table.message})) BETWEEN 1 AND 5000`),
    unique("audit_comments_mutation_unique").on(
      table.organizationId,
      table.projectId,
      table.clientMutationId,
    ),
    index("audit_comments_entity_timeline_idx").on(
      table.organizationId,
      table.projectId,
      table.entityType,
      table.entityId,
      table.createdAt.desc(),
      table.id,
    ),
  ],
);

export type AuditCommentRecord = typeof auditComments.$inferSelect;
export type NewAuditCommentRecord = typeof auditComments.$inferInsert;
