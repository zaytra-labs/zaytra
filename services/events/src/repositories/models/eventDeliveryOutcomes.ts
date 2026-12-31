import { dateTimeColumn } from "@zaytra/drizzle-query";
import { primaryKey, check, index, integer, jsonb, pgTable, text } from "drizzle-orm/pg-core";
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
    workflowId: text("workflow_id").notNull(),
    scopeType: text("scope_type").$type<"organization" | "instance">().notNull(),
    scopeId: text("scope_id").notNull(),
    succeededEventIds: text("succeeded_event_ids").array().notNull(),
    failedEventIds: text("failed_event_ids").array().notNull(),
    attempts: integer("attempts").notNull(),
    failures:
      jsonb("failures").$type<
        readonly (import("@zaytra/event-contracts").EventFailure & { attempts: number })[]
      >(),
    error: jsonb("error").$type<EventDeliveryOutcomeError>(),
    createdAt: dateTimeColumn("created_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.scopeType, table.scopeId, table.workflowId] }),
    check("event_delivery_outcomes_attempts_chk", sql`${table.attempts} > 0`),
    index("idx_event_delivery_outcomes_created").on(
      table.createdAt,
      table.scopeType,
      table.scopeId,
    ),
  ],
);

export type EventDeliveryOutcomeRecord = typeof eventDeliveryOutcomes.$inferSelect;
