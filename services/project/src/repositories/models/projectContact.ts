import { sql } from "drizzle-orm";
import { check, index, smallint, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";
import { projectSchema } from "./schema.js";

/** Legal/contact address configured for a project. */
export const projectAddress = projectSchema.table(
  "project_address",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`uuidv7()`),
    projectId: uuid("project_id").notNull(),
    companyName: varchar("company_name", { length: 255 }),
    countryCode: varchar("country_code", { length: 2 }).notNull(),
    addressLine1: varchar("address_line_1", { length: 255 }),
    addressLine2: varchar("address_line_2", { length: 255 }),
    city: varchar("city", { length: 128 }),
    administrativeArea: varchar("administrative_area", { length: 128 }),
    postalCode: varchar("postal_code", { length: 32 }),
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
    uniqueIndex("project_address_project_unique").on(table.projectId),
    check("project_address_country_code_format_check", sql`${table.countryCode} ~ '^[A-Z]{2}$'`),
    check(
      "project_address_company_name_not_blank_check",
      sql`${table.companyName} IS NULL OR btrim(${table.companyName}) <> ''`,
    ),
    check(
      "project_address_line_1_not_blank_check",
      sql`${table.addressLine1} IS NULL OR btrim(${table.addressLine1}) <> ''`,
    ),
    check(
      "project_address_line_2_not_blank_check",
      sql`${table.addressLine2} IS NULL OR btrim(${table.addressLine2}) <> ''`,
    ),
    check(
      "project_address_city_not_blank_check",
      sql`${table.city} IS NULL OR btrim(${table.city}) <> ''`,
    ),
    check(
      "project_address_administrative_area_not_blank_check",
      sql`${table.administrativeArea} IS NULL OR btrim(${table.administrativeArea}) <> ''`,
    ),
    check(
      "project_address_postal_code_not_blank_check",
      sql`${table.postalCode} IS NULL OR btrim(${table.postalCode}) <> ''`,
    ),
  ],
);

/** Ordered list of canonical E.164 phone numbers shown for the project. */
export const projectPhone = projectSchema.table(
  "project_phone",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`uuidv7()`),
    projectId: uuid("project_id").notNull(),
    phoneNumber: varchar("phone_number", { length: 16 }).notNull(),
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
    uniqueIndex("project_phone_project_number_unique").on(table.projectId, table.phoneNumber),
    index("project_phone_project_position_idx").on(table.projectId, table.position, table.id),
    check("project_phone_number_e164_check", sql`${table.phoneNumber} ~ '^[+][1-9][0-9]{1,14}$'`),
    check("project_phone_position_check", sql`${table.position} >= 0`),
  ],
);

export type ProjectAddress = typeof projectAddress.$inferSelect;
export type NewProjectAddress = typeof projectAddress.$inferInsert;
export type ProjectPhone = typeof projectPhone.$inferSelect;
export type NewProjectPhone = typeof projectPhone.$inferInsert;
