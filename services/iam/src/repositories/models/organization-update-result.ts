import { dateTimeColumn } from "@zaytra/drizzle-query";
import { jsonb, primaryKey, text, uuid } from "drizzle-orm/pg-core";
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
    createdAt: dateTimeColumn("created_at").notNull().defaultNow(),
    mediaSettledAt: dateTimeColumn("media_settled_at"),
    eventAcceptedAt: dateTimeColumn("event_accepted_at"),
    completedAt: dateTimeColumn("completed_at"),
  },
  (table) => [
    primaryKey({
      name: "organization_update_result_pkey",
      columns: [table.organizationId, table.actorId, table.commandId],
    }),
  ],
);
