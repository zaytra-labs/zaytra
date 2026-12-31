import { dateTimeColumn } from "@zaytra/drizzle-query";
import { sql } from "drizzle-orm";
import { index, integer, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";

export const deadLetterQueue = pgTable(
  "dead_letter_queue",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`uuidv7()`),
    eventId: text("event_id").notNull(),
    eventType: text("event_type").notNull(),
    handlerService: text("handler_service").notNull(),
    handlerAction: text("handler_action").notNull(),
    error: text("error").notNull(),
    errorCode: text("error_code"),
    attempts: integer("attempts").notNull(),
    scopeType: text("scope_type").$type<"organization" | "instance">().notNull(),
    scopeId: text("scope_id").notNull(),
    correlationId: text("correlation_id"),
    dbosWorkflowId: text("dbos_workflow_id"),
    dbosStepName: text("dbos_step_name"),
    status: text("status").notNull().default("failed"),
    failedAt: dateTimeColumn("failed_at").notNull().defaultNow(),
    expiresAt: dateTimeColumn("expires_at"),
  },
  (table) => [
    uniqueIndex("dlq_event_handler_unique").on(
      table.scopeType,
      table.scopeId,
      table.eventId,
      table.handlerService,
      table.handlerAction,
    ),
    index("idx_dlq_status").on(table.status),
    index("idx_dlq_event_type").on(table.eventType, table.status),
    index("idx_dlq_organization").on(table.scopeType, table.scopeId, table.status),
    index("idx_dlq_expires")
      .on(table.expiresAt)
      .where(sql`${table.expiresAt} IS NOT NULL`),
    index("idx_dlq_outcome_unknown")
      .on(table.failedAt)
      .where(sql`${table.errorCode} = 'EVENT_DELIVERY_OUTCOME_UNKNOWN'`),
  ],
);

export type DLQEntry = typeof deadLetterQueue.$inferSelect;
export type NewDLQEntry = typeof deadLetterQueue.$inferInsert;
