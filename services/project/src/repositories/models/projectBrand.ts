import { sql } from "drizzle-orm";
import {
  check,
  index,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { projectSchema } from "./schema.js";

/** Project-owned brand presentation settings. Media IDs belong to Media service. */
export const projectBrand = projectSchema.table(
  "project_brand",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`uuidv7()`),
    projectId: uuid("project_id").notNull(),
    defaultLogoMediaId: uuid("default_logo_media_id"),
    squareLogoMediaId: uuid("square_logo_media_id"),
    coverImageMediaId: uuid("cover_image_media_id"),
    primaryColor: varchar("primary_color", { length: 7 }).notNull().default("#1677FF"),
    secondaryColor: varchar("secondary_color", { length: 7 }).notNull().default("#101112"),
    slogan: varchar("slogan", { length: 255 }),
    shortDescription: varchar("short_description", { length: 500 }),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "string",
    })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", {
      withTimezone: true,
      mode: "string",
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("project_brand_project_unique").on(table.projectId),
    check("project_brand_primary_color_check", sql`${table.primaryColor} ~ '^#[0-9A-Fa-f]{6}$'`),
    check(
      "project_brand_secondary_color_check",
      sql`${table.secondaryColor} ~ '^#[0-9A-Fa-f]{6}$'`,
    ),
    check(
      "project_brand_slogan_not_blank_check",
      sql`${table.slogan} IS NULL OR btrim(${table.slogan}) <> ''`,
    ),
    check(
      "project_brand_short_description_not_blank_check",
      sql`${table.shortDescription} IS NULL OR btrim(${table.shortDescription}) <> ''`,
    ),
  ],
);

/** Ordered social profiles associated with a project brand. */
export const projectBrandSocialLink = projectSchema.table(
  "project_brand_social_link",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`uuidv7()`),
    projectId: uuid("project_id").notNull(),
    brandId: uuid("brand_id")
      .notNull()
      .references(() => projectBrand.id, { onDelete: "cascade" }),
    platform: varchar("platform", { length: 32 }).notNull(),
    url: text("url").notNull(),
    position: smallint("position").notNull().default(0),
    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "string",
    })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", {
      withTimezone: true,
      mode: "string",
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("project_brand_social_link_platform_unique").on(table.brandId, table.platform),
    index("project_brand_social_link_project_position_idx").on(
      table.projectId,
      table.position,
      table.id,
    ),
    check(
      "project_brand_social_link_platform_format_check",
      sql`${table.platform} ~ '^[a-z][a-z0-9_-]{0,31}$'`,
    ),
    check("project_brand_social_link_url_check", sql`${table.url} ~* '^https?://[^[:space:]]+$'`),
    check("project_brand_social_link_position_check", sql`${table.position} >= 0`),
  ],
);

export type ProjectBrand = typeof projectBrand.$inferSelect;
export type NewProjectBrand = typeof projectBrand.$inferInsert;
export type ProjectBrandSocialLink = typeof projectBrandSocialLink.$inferSelect;
export type NewProjectBrandSocialLink = typeof projectBrandSocialLink.$inferInsert;
