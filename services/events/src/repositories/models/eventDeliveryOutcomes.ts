import { check, index, integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export interface EventDeliveryOutcomeError {
  readonly message: string;
  readonly code?: string;
  readonly retryable: boolean;
}

/**
 * Outcome of one `events.deliver` workflow, written by its last step and consumed by
 * `events.settlePage` in the transaction that records the page outcome.
 */
export const eventDeliveryOutcomes = pgTable(
  "event_delivery_outcomes",
  {
    workflowId: text("workflow_id").primaryKey(),
    organizationId: text("organization_id").notNull(),
    succeededEventIds: text("succeeded_event_ids").array().notNull(),
    failedEventIds: text("failed_event_ids").array().notNull(),
    attempts: integer("attempts").notNull(),
    error: jsonb("error").$type<EventDeliveryOutcomeError>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("event_delivery_outcomes_attempts_chk", sql`${table.attempts} > 0`),
    index("idx_event_delivery_outcomes_created").on(table.createdAt),
  ],
);

export type EventDeliveryOutcomeRecord = typeof eventDeliveryOutcomes.$inferSelect;
