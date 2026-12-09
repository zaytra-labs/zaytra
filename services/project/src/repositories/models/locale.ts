import { uuid, boolean, timestamp, index, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { projectSchema } from "./schema.js";
import { localeCodeEnum, type LocaleCode } from "./reference.js";

export { localeCodeEnum, type LocaleCode };

export const locale = projectSchema.table(
  "locale",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`uuidv7()`),
    projectId: uuid("project_id").notNull(),
    code: localeCodeEnum("code").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("locale_project_code_unique").on(table.projectId, table.code),
    index("idx_locale_project_id").on(table.projectId),
    index("idx_locale_project_active").on(table.projectId, table.isActive),
  ],
);

export type Locale = typeof locale.$inferSelect;
export type NewLocale = typeof locale.$inferInsert;
