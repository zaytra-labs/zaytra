import { jsonb, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { OrganizationUpdateOutcome } from "../../authorization/organizationUpdateOutcome.js";
import { iamSchema } from "./schema.js";

export const organizationUpdateResult = iamSchema.table(
  "organization_update_result",
  {
    organizationId: uuid("organization_id").notNull(),
    actorId: text("actor_id").notNull(),
    commandId: text("command_id").notNull(),
    inputHash: text("input_hash").notNull(),
    outcome: jsonb("outcome").$type<OrganizationUpdateOutcome>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    mediaSettledAt: timestamp("media_settled_at", { withTimezone: true }),
    eventAcceptedAt: timestamp("event_accepted_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [
    primaryKey({
      name: "organization_update_result_pkey",
      columns: [table.organizationId, table.actorId, table.commandId],
    }),
  ],
);
