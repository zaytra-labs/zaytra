import {
  text,
  boolean,
  check,
  uuid,
  varchar,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { iamSchema } from "./schema.js";
import { organization } from "./authorization.js";

export const projectStatus = iamSchema.enum("project_status", ["active", "inactive"]);

export const project = iamSchema.table(
  "project",
  {
    id: uuid("id").primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organization.id),
    name: varchar("name", { length: 63 }).notNull(),
    displayName: varchar("display_name", { length: 255 }).notNull(),
    status: projectStatus("status").notNull().default("active"),
    // Relay seeks on the exact PostgreSQL timestamp, including sub-millisecond digits.
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    lifecycleState: text("lifecycle_state").notNull().default("ACTIVE"),
    suspended: boolean("suspended")
      .notNull()
      .generatedAlwaysAs(
        sql`holds @> '{"OPERATOR":{"active":true}}' OR holds @> '{"BILLING":{"active":true}}'`,
      ),
    provisioning: boolean("provisioning").notNull().default(false),
  },
  (t) => [
    check(
      "project_name_format_check",
      sql`length(${t.name}) >= 3 AND ${t.name} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`,
    ),
    check("project_display_name_not_blank_check", sql`btrim(${t.displayName}) <> ''`),
    uniqueIndex("project_name_key")
      .on(t.name)
      .where(sql`${t.deletedAt} IS NULL`),
    index("project_org_page")
      .on(t.organizationId, t.createdAt, t.id)
      .where(sql`${t.deletedAt} IS NULL`),
  ],
);

export type Project = typeof project.$inferSelect;
export type NewProject = typeof project.$inferInsert;
