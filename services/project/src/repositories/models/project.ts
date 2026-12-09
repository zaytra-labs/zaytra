import { check, uuid, varchar, timestamp, index, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { projectSchema } from "./schema.js";
import { localeCodeEnum, type LocaleCode } from "./locale.js";

export { localeCodeEnum, type LocaleCode };

export const projectStatusEnum = projectSchema.enum("project_status", ["active", "inactive"]);

export const project = projectSchema.table(
  "project",
  {
    id: uuid("id").primaryKey(),
    // Organization that owns this project (from IAM)
    organizationId: uuid("organization_id").notNull(),
    externalSystem: varchar("external_system", { length: 64 }),
    externalId: varchar("external_id", { length: 255 }),
    /** URL/subdomain-safe project slug (kept as `name` in the public model). */
    name: varchar("name", { length: 63 }).notNull(),
    /** Human-readable project name. */
    displayName: varchar("display_name", { length: 255 }).notNull(),
    status: projectStatusEnum("status").notNull().default("active"),
    timezone: varchar("timezone", { length: 64 }).notNull().default("UTC"),
    email: varchar("email", { length: 255 }),
    defaultLocale: localeCodeEnum("default_locale").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    check("project_name_format_check", sql`${table.name} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
    check("project_display_name_not_blank_check", sql`btrim(${table.displayName}) <> ''`),
    check("project_timezone_not_blank_check", sql`btrim(${table.timezone}) <> ''`),
    check(
      "project_email_not_blank_check",
      sql`${table.email} IS NULL OR btrim(${table.email}) <> ''`,
    ),
    check(
      "project_external_identity_pair_check",
      sql`(${table.externalSystem} IS NULL) = (${table.externalId} IS NULL)`,
    ),
    uniqueIndex("project_name_key")
      .on(table.name)
      .where(sql`${table.deletedAt} IS NULL`),
    index("idx_project_status").on(table.status),
    index("idx_project_created_at").on(table.createdAt),
    index("idx_project_deleted_at")
      .on(table.deletedAt)
      .where(sql`deleted_at IS NOT NULL`),
    uniqueIndex("project_external_identity_key")
      .on(table.externalSystem, table.externalId)
      .where(
        sql`${table.externalSystem} IS NOT NULL AND ${table.externalId} IS NOT NULL AND ${table.deletedAt} IS NULL`,
      ),
    index("idx_project_organization").on(table.organizationId),
  ],
);

export type ProjectRecord = typeof project.$inferSelect;
export type NewProject = typeof project.$inferInsert;
export type ProjectStatus = "active" | "inactive";
