import { describe, it, expect } from "vitest";
import { SQL } from "drizzle-orm";
import {
  PgDialect,
  pgTable,
  text,
  integer,
  boolean,
  timestamp,
  uuid,
  numeric,
} from "drizzle-orm/pg-core";
import { format } from "sql-formatter";
import { createQuery, field } from "../index.js";

const dialect = new PgDialect();

function toSqlString(sqlObj: SQL): string {
  const query = dialect.sqlToQuery(sqlObj);
  const formatted = format(query.sql, {
    language: "postgresql",
    tabWidth: 2,
    keywordCase: "upper",
  });
  return `${formatted}\n-- Params: ${JSON.stringify(query.params)}`;
}

// =============================================================================
// TABLE DEFINITIONS
// =============================================================================

const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull(),
  name: text("name"),
  role: text("role").default("user"),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

const sections = pgTable("sections", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull(),
  parentId: uuid("parent_id"),
  sortOrder: integer("sort_order").default(0),
  isVisible: boolean("is_visible").default(true),
});

const tasks = pgTable("tasks", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull(),
  sectionId: uuid("section_id"),
  estimate: numeric("estimate", { precision: 10, scale: 2 }),
  capacity: integer("capacity").default(0),
  isPublished: boolean("is_published").default(false),
  createdAt: timestamp("created_at").defaultNow(),
  deletedAt: timestamp("deleted_at"),
});

const translations = pgTable("translations", {
  id: uuid("id").primaryKey().defaultRandom(),
  entityType: text("entity_type").notNull(),
  entityId: uuid("entity_id").notNull(),
  locale: text("locale").notNull(),
  field: text("field").notNull(),
  value: text("value"),
  searchValue: text("search_value"),
});

const sprints = pgTable("sprints", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(),
  status: text("status").default("pending"),
  totalDuration: numeric("total_duration", { precision: 10, scale: 2 }),
  timezone: text("timezone").default("UTC"),
  createdAt: timestamp("created_at").defaultNow(),
  completedAt: timestamp("completed_at"),
});

const sprintItems = pgTable("sprint_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  sprintId: uuid("sprint_id").notNull(),
  taskId: uuid("task_id").notNull(),
  points: integer("points").notNull(),
  unitEstimate: numeric("unit_estimate", { precision: 10, scale: 2 }),
});

// =============================================================================
// QUERY DEFINITIONS (Fluent API)
// =============================================================================

const sprintsQuery = createQuery(sprints, {
  id: field(sprints.id),
  userId: field(sprints.userId),
  status: field(sprints.status),
  totalDuration: field(sprints.totalDuration),
  timezone: field(sprints.timezone),
  createdAt: field(sprints.createdAt),
  completedAt: field(sprints.completedAt),
});

const usersQuery = createQuery(users, {
  id: field(users.id),
  email: field(users.email),
  name: field(users.name),
  role: field(users.role),
  isActive: field(users.isActive),
  createdAt: field(users.createdAt),
});

const translationsQuery = createQuery(translations, {
  id: field(translations.id),
  entityType: field(translations.entityType),
  entityId: field(translations.entityId),
  locale: field(translations.locale),
  field: field(translations.field),
  value: field(translations.value),
  searchValue: field(translations.searchValue),
});

const sectionsQuery = createQuery(sections, {
  id: field(sections.id),
  slug: field(sections.slug),
  parentId: field(sections.parentId),
  sortOrder: field(sections.sortOrder),
  isVisible: field(sections.isVisible),
});

const sprintItemsQuery = createQuery(sprintItems, {
  id: field(sprintItems.id),
  sprintId: field(sprintItems.sprintId),
  taskId: field(sprintItems.taskId),
  points: field(sprintItems.points),
  unitEstimate: field(sprintItems.unitEstimate),
});

const tasksQuery = createQuery(tasks, {
  id: field(tasks.id),
  code: field(tasks.code),
  sectionId: field(tasks.sectionId),
  estimate: field(tasks.estimate),
  capacity: field(tasks.capacity),
  isPublished: field(tasks.isPublished),
  deletedAt: field(tasks.deletedAt),
  createdAt: field(tasks.createdAt),
});

// Query with join: Users -> Sprints
const usersWithSprintsQuery = createQuery(users, {
  id: field(users.id),
  email: field(users.email),
  name: field(users.name),
  role: field(users.role),
  isActive: field(users.isActive),
  sprints: field(users.id).leftJoin(sprintsQuery, sprints.userId),
});

// Query with composite join: Tasks -> Translations
const tasksWithTranslationsQuery = createQuery(tasks, {
  id: field(tasks.id),
  code: field(tasks.code),
  sectionId: field(tasks.sectionId),
  estimate: field(tasks.estimate),
  capacity: field(tasks.capacity),
  isPublished: field(tasks.isPublished),
  deletedAt: field(tasks.deletedAt),
  translation: field(tasks.id).leftJoin(translationsQuery, translations.entityId),
});

// Query with camelCase keys: Sections -> Translations
const sectionsWithTranslationsQuery = createQuery(sections, {
  id: field(sections.id),
  slug: field(sections.slug),
  parentId: field(sections.parentId),
  sortOrder: field(sections.sortOrder),
  isVisible: field(sections.isVisible),
  translation: field(sections.id).leftJoin(translationsQuery, translations.entityId),
});

// Query with multiple joins: Sprints -> Users + SprintItems
const sprintsWithUserAndItemsQuery = createQuery(sprints, {
  id: field(sprints.id),
  status: field(sprints.status),
  totalDuration: field(sprints.totalDuration),
  timezone: field(sprints.timezone),
  createdAt: field(sprints.createdAt),
  user: field(sprints.userId).leftJoin(usersQuery, users.id),
  items: field(sprints.id).leftJoin(sprintItemsQuery, sprintItems.sprintId),
});

// Query with chain joins: Tasks -> Translations + Sections
const tasksFullQuery = createQuery(tasks, {
  id: field(tasks.id),
  code: field(tasks.code),
  estimate: field(tasks.estimate),
  capacity: field(tasks.capacity),
  isPublished: field(tasks.isPublished),
  deletedAt: field(tasks.deletedAt),
  createdAt: field(tasks.createdAt),
  translation: field(tasks.id).leftJoin(translationsQuery, translations.entityId),
  section: field(tasks.sectionId).innerJoin(sectionsQuery, sections.id),
});

// Nested Level 2: SprintItems -> Tasks
const sprintItemsWithTaskQuery = createQuery(sprintItems, {
  id: field(sprintItems.id),
  sprintId: field(sprintItems.sprintId),
  taskId: field(sprintItems.taskId),
  points: field(sprintItems.points),
  unitEstimate: field(sprintItems.unitEstimate),
  task: field(sprintItems.taskId).leftJoin(tasksQuery, tasks.id),
});

// Nested Level 2 Query: Sprints -> SprintItems -> Tasks
const sprintsNestedLevel2Query = createQuery(sprints, {
  id: field(sprints.id),
  userId: field(sprints.userId),
  status: field(sprints.status),
  totalDuration: field(sprints.totalDuration),
  timezone: field(sprints.timezone),
  createdAt: field(sprints.createdAt),
  user: field(sprints.userId).leftJoin(usersQuery, users.id),
  items: field(sprints.id).leftJoin(sprintItemsWithTaskQuery, sprintItems.sprintId),
});

// Tasks -> Sections (for nested Level 3)
const tasksWithSectionQuery = createQuery(tasks, {
  id: field(tasks.id),
  code: field(tasks.code),
  sectionId: field(tasks.sectionId),
  estimate: field(tasks.estimate),
  capacity: field(tasks.capacity),
  isPublished: field(tasks.isPublished),
  deletedAt: field(tasks.deletedAt),
  section: field(tasks.sectionId).leftJoin(sectionsQuery, sections.id),
});

// SprintItems -> Tasks -> Sections
const sprintItemsWithTaskSectionQuery = createQuery(sprintItems, {
  id: field(sprintItems.id),
  sprintId: field(sprintItems.sprintId),
  taskId: field(sprintItems.taskId),
  points: field(sprintItems.points),
  unitEstimate: field(sprintItems.unitEstimate),
  task: field(sprintItems.taskId).leftJoin(tasksWithSectionQuery, tasks.id),
});

// Nested Level 3 Query: Sprints -> SprintItems -> Tasks -> Sections
const sprintsNestedLevel3Query = createQuery(sprints, {
  id: field(sprints.id),
  userId: field(sprints.userId),
  status: field(sprints.status),
  totalDuration: field(sprints.totalDuration),
  timezone: field(sprints.timezone),
  createdAt: field(sprints.createdAt),
  items: field(sprints.id).leftJoin(sprintItemsWithTaskSectionQuery, sprintItems.sprintId),
});

// Sections -> Translations (for nested Level 4)
const sectionsWithTranslationsNestedQuery = createQuery(sections, {
  id: field(sections.id),
  slug: field(sections.slug),
  parentId: field(sections.parentId),
  sortOrder: field(sections.sortOrder),
  isVisible: field(sections.isVisible),
  translation: field(sections.id).leftJoin(translationsQuery, translations.entityId),
});

// Tasks -> Sections -> Translations
const tasksWithSectionTranslationsQuery = createQuery(tasks, {
  id: field(tasks.id),
  code: field(tasks.code),
  sectionId: field(tasks.sectionId),
  estimate: field(tasks.estimate),
  capacity: field(tasks.capacity),
  isPublished: field(tasks.isPublished),
  deletedAt: field(tasks.deletedAt),
  section: field(tasks.sectionId).leftJoin(sectionsWithTranslationsNestedQuery, sections.id),
});

// SprintItems -> Tasks -> Sections -> Translations
const sprintItemsLevel4Query = createQuery(sprintItems, {
  id: field(sprintItems.id),
  sprintId: field(sprintItems.sprintId),
  taskId: field(sprintItems.taskId),
  points: field(sprintItems.points),
  unitEstimate: field(sprintItems.unitEstimate),
  task: field(sprintItems.taskId).leftJoin(tasksWithSectionTranslationsQuery, tasks.id),
});

// Nested Level 4 Query: Sprints -> SprintItems -> Tasks -> Sections -> Translations
const sprintsNestedLevel4Query = createQuery(sprints, {
  id: field(sprints.id),
  userId: field(sprints.userId),
  status: field(sprints.status),
  totalDuration: field(sprints.totalDuration),
  timezone: field(sprints.timezone),
  createdAt: field(sprints.createdAt),
  items: field(sprints.id).leftJoin(sprintItemsLevel4Query, sprintItems.sprintId),
});

// =============================================================================
// TESTS
// =============================================================================

describe("Complex SQL Snapshot Tests", () => {
  describe("Single-level joins", () => {
    it("should filter users by sprint status and total (Users -> Sprints)", () => {
      // Simple join filter using nested path
      expect(
        toSqlString(
          usersWithSprintsQuery.getSql({
            select: ["id", "email", "name", "role", "isActive"],
            where: {
              sprints: { status: { _eq: "completed" } },
              isActive: { _eq: true },
            },
            limit: 50,
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_users"."id" AS "id",
          "t0_users"."email" AS "email",
          "t0_users"."name" AS "name",
          "t0_users"."role" AS "role",
          "t0_users"."is_active" AS "isActive"
        FROM
          "users" AS "t0_users"
          LEFT JOIN "sprints" AS "t1_sprints" ON "t0_users"."id" = "t1_sprints"."user_id"
        WHERE
          (
            "t1_sprints"."status" = $1
            AND "t0_users"."is_active" = $2
          )
        LIMIT
          $3
        OFFSET
          $4
        -- Params: ["completed",true,50,0]"
      `);

      // Complex OR with join fields using nested paths
      expect(
        toSqlString(
          usersWithSprintsQuery.getSql({
            select: ["id", "email", "name", "role"],
            where: {
              _or: [
                {
                  _and: [
                    { sprints: { status: { _eq: "completed" } } },
                    { sprints: { totalDuration: { _gte: 500 } } },
                  ],
                },
                {
                  _and: [{ sprints: { status: { _eq: "pending" } } }, { role: { _eq: "lead" } }],
                },
              ],
            },
            limit: 100,
            offset: 50,
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_users"."id" AS "id",
          "t0_users"."email" AS "email",
          "t0_users"."name" AS "name",
          "t0_users"."role" AS "role"
        FROM
          "users" AS "t0_users"
          LEFT JOIN "sprints" AS "t1_sprints" ON "t0_users"."id" = "t1_sprints"."user_id"
        WHERE
          (
            (
              "t1_sprints"."status" = $1
              AND "t1_sprints"."total_duration" >= $2
            )
            OR (
              "t1_sprints"."status" = $3
              AND "t0_users"."role" = $4
            )
          )
        LIMIT
          $5
        OFFSET
          $6
        -- Params: ["completed",500,"pending","lead",100,50]"
      `);
    });

    it("should filter tasks with translations", () => {
      expect(
        toSqlString(
          tasksWithTranslationsQuery.getSql({
            select: ["id", "code", "estimate", "capacity", "isPublished"],
            where: {
              translation: { value: { _containsi: "smartportal" } },
              isPublished: { _eq: true },
              deletedAt: { _is: null },
            },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."id" AS "id",
          "t0_tasks"."code" AS "code",
          "t0_tasks"."estimate" AS "estimate",
          "t0_tasks"."capacity" AS "capacity",
          "t0_tasks"."is_published" AS "isPublished"
        FROM
          "tasks" AS "t0_tasks"
          LEFT JOIN "translations" AS "t1_translations" ON "t0_tasks"."id" = "t1_translations"."entity_id"
        WHERE
          (
            "t1_translations"."value" ILIKE $1
            AND "t0_tasks"."is_published" = $2
            AND "t0_tasks"."deleted_at" IS NULL
          )
        LIMIT
          $3
        OFFSET
          $4
        -- Params: ["%smartportal%",true,20,0]"
      `);
    });

    it("should filter sections with translation fields", () => {
      expect(
        toSqlString(
          sectionsWithTranslationsQuery.getSql({
            select: ["id", "slug", "parentId", "isVisible"],
            where: {
              translation: { value: { _containsi: "engineering" } },
              isVisible: { _eq: true },
              parentId: { _isNot: null },
            },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_sections"."id" AS "id",
          "t0_sections"."slug" AS "slug",
          "t0_sections"."parent_id" AS "parentId",
          "t0_sections"."is_visible" AS "isVisible"
        FROM
          "sections" AS "t0_sections"
          LEFT JOIN "translations" AS "t1_translations" ON "t0_sections"."id" = "t1_translations"."entity_id"
        WHERE
          (
            "t1_translations"."value" ILIKE $1
            AND "t0_sections"."is_visible" = $2
            AND "t0_sections"."parent_id" IS NOT NULL
          )
        LIMIT
          $3
        OFFSET
          $4
        -- Params: ["%engineering%",true,20,0]"
      `);
    });

    it("should filter sprints with multiple joins (users + items)", () => {
      expect(
        toSqlString(
          sprintsWithUserAndItemsQuery.getSql({
            select: ["id", "status", "totalDuration", "timezone"],
            where: {
              user: { email: { _endsWithi: "@gmail.com" } },
              items: { points: { _gte: 5 } },
              status: { _in: ["pending", "processing", "submitted"] },
            },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_sprints"."id" AS "id",
          "t0_sprints"."status" AS "status",
          "t0_sprints"."total_duration" AS "totalDuration",
          "t0_sprints"."timezone" AS "timezone"
        FROM
          "sprints" AS "t0_sprints"
          LEFT JOIN "users" AS "t1_users" ON "t0_sprints"."user_id" = "t1_users"."id"
          LEFT JOIN "sprint_items" AS "t1_sprint_items" ON "t0_sprints"."id" = "t1_sprint_items"."sprint_id"
        WHERE
          (
            "t1_users"."email" ILIKE $1
            AND "t1_sprint_items"."points" >= $2
            AND "t0_sprints"."status" IN ($3, $4, $5)
          )
        LIMIT
          $6
        OFFSET
          $7
        -- Params: ["%@gmail.com",5,"pending","processing","submitted",20,0]"
      `);
    });

    it("should filter tasks with chain joins (translations + sections)", () => {
      expect(
        toSqlString(
          tasksFullQuery.getSql({
            select: ["id", "code", "estimate", "capacity", "isPublished"],
            where: {
              section: {
                slug: { _in: ["engineering", "compliance", "portals"] },
              },
              isPublished: { _eq: true },
              deletedAt: { _is: null },
            },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."id" AS "id",
          "t0_tasks"."code" AS "code",
          "t0_tasks"."estimate" AS "estimate",
          "t0_tasks"."capacity" AS "capacity",
          "t0_tasks"."is_published" AS "isPublished"
        FROM
          "tasks" AS "t0_tasks"
          INNER JOIN "sections" AS "t1_sections" ON "t0_tasks"."section_id" = "t1_sections"."id"
        WHERE
          (
            "t1_sections"."slug" IN ($1, $2, $3)
            AND "t0_tasks"."is_published" = $4
            AND "t0_tasks"."deleted_at" IS NULL
          )
        LIMIT
          $5
        OFFSET
          $6
        -- Params: ["engineering","compliance","portals",true,20,0]"
      `);
    });

    it("should NOT add join when no nested fields used", () => {
      // Only using main table fields - no join needed
      expect(
        toSqlString(
          usersWithSprintsQuery.getSql({
            select: ["id", "email", "name"],
            where: {
              email: { _endsWithi: "@gmail.com" },
            },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_users"."id" AS "id",
          "t0_users"."email" AS "email",
          "t0_users"."name" AS "name"
        FROM
          "users" AS "t0_users"
        WHERE
          "t0_users"."email" ILIKE $1
        LIMIT
          $2
        OFFSET
          $3
        -- Params: ["%@gmail.com",20,0]"
      `);
    });
  });

  describe("Nested joins (2-4 levels)", () => {
    it("should filter by nested t2 field (Sprints -> SprintItems -> Tasks)", () => {
      expect(
        toSqlString(
          sprintsNestedLevel2Query.getSql({
            select: ["id", "status", "totalDuration", "timezone"],
            where: {
              status: { _eq: "pending" },
              items: { task: { code: { _startsWith: "PORTAL-" } } },
            },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_sprints"."id" AS "id",
          "t0_sprints"."status" AS "status",
          "t0_sprints"."total_duration" AS "totalDuration",
          "t0_sprints"."timezone" AS "timezone"
        FROM
          "sprints" AS "t0_sprints"
          LEFT JOIN "sprint_items" AS "t1_sprint_items" ON "t0_sprints"."id" = "t1_sprint_items"."sprint_id"
          LEFT JOIN "tasks" AS "t2_tasks" ON "t1_sprint_items"."task_id" = "t2_tasks"."id"
        WHERE
          (
            "t0_sprints"."status" = $1
            AND "t2_tasks"."code" LIKE $2
          )
        LIMIT
          $3
        OFFSET
          $4
        -- Params: ["pending","PORTAL-%",20,0]"
      `);

      // Combine direct join and nested join
      expect(
        toSqlString(
          sprintsNestedLevel2Query.getSql({
            select: ["id", "status", "totalDuration"],
            where: {
              _and: [
                { user: { email: { _endsWithi: "@company.com" } } },
                { status: { _in: ["pending", "processing"] } },
                {
                  _or: [
                    { items: { task: { code: { _startsWith: "LAYOUT-" } } } },
                    { items: { task: { code: { _startsWith: "PORTAL-" } } } },
                  ],
                },
              ],
            },
            limit: 50,
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_sprints"."id" AS "id",
          "t0_sprints"."status" AS "status",
          "t0_sprints"."total_duration" AS "totalDuration"
        FROM
          "sprints" AS "t0_sprints"
          LEFT JOIN "users" AS "t1_users" ON "t0_sprints"."user_id" = "t1_users"."id"
          LEFT JOIN "sprint_items" AS "t1_sprint_items" ON "t0_sprints"."id" = "t1_sprint_items"."sprint_id"
          LEFT JOIN "tasks" AS "t2_tasks" ON "t1_sprint_items"."task_id" = "t2_tasks"."id"
        WHERE
          (
            "t1_users"."email" ILIKE $1
            AND "t0_sprints"."status" IN ($2, $3)
            AND (
              "t2_tasks"."code" LIKE $4
              OR "t2_tasks"."code" LIKE $5
            )
          )
        LIMIT
          $6
        OFFSET
          $7
        -- Params: ["%@company.com","pending","processing","LAYOUT-%","PORTAL-%",50,0]"
      `);
    });

    it("should filter by nested t3 field (Sprints -> SprintItems -> Tasks -> Sections)", () => {
      expect(
        toSqlString(
          sprintsNestedLevel3Query.getSql({
            select: ["id", "status", "totalDuration", "timezone"],
            where: {
              status: { _eq: "completed" },
              items: {
                task: {
                  section: { slug: { _in: ["engineering", "compliance"] } },
                },
              },
            },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_sprints"."id" AS "id",
          "t0_sprints"."status" AS "status",
          "t0_sprints"."total_duration" AS "totalDuration",
          "t0_sprints"."timezone" AS "timezone"
        FROM
          "sprints" AS "t0_sprints"
          LEFT JOIN "sprint_items" AS "t1_sprint_items" ON "t0_sprints"."id" = "t1_sprint_items"."sprint_id"
          LEFT JOIN "tasks" AS "t2_tasks" ON "t1_sprint_items"."task_id" = "t2_tasks"."id"
          LEFT JOIN "sections" AS "t3_sections" ON "t2_tasks"."section_id" = "t3_sections"."id"
        WHERE
          (
            "t0_sprints"."status" = $1
            AND "t3_sections"."slug" IN ($2, $3)
          )
        LIMIT
          $4
        OFFSET
          $5
        -- Params: ["completed","engineering","compliance",20,0]"
      `);

      // Combine t1, t2, t3 conditions
      expect(
        toSqlString(
          sprintsNestedLevel3Query.getSql({
            select: ["id", "status", "totalDuration", "timezone"],
            where: {
              _or: [
                {
                  _and: [{ status: { _eq: "processing" } }, { items: { points: { _gte: 5 } } }],
                },
                {
                  _and: [
                    { items: { task: { code: { _startsWith: "LEAD-" } } } },
                    { items: { task: { estimate: { _gte: 1000 } } } },
                  ],
                },
                {
                  _and: [
                    {
                      items: {
                        task: { section: { slug: { _eq: "large" } } },
                      },
                    },
                    {
                      items: {
                        task: { section: { isVisible: { _eq: true } } },
                      },
                    },
                  ],
                },
              ],
            },
            limit: 100,
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_sprints"."id" AS "id",
          "t0_sprints"."status" AS "status",
          "t0_sprints"."total_duration" AS "totalDuration",
          "t0_sprints"."timezone" AS "timezone"
        FROM
          "sprints" AS "t0_sprints"
          LEFT JOIN "sprint_items" AS "t1_sprint_items" ON "t0_sprints"."id" = "t1_sprint_items"."sprint_id"
          LEFT JOIN "tasks" AS "t2_tasks" ON "t1_sprint_items"."task_id" = "t2_tasks"."id"
          LEFT JOIN "sections" AS "t3_sections" ON "t2_tasks"."section_id" = "t3_sections"."id"
        WHERE
          (
            (
              "t0_sprints"."status" = $1
              AND "t1_sprint_items"."points" >= $2
            )
            OR (
              "t2_tasks"."code" LIKE $3
              AND "t2_tasks"."estimate" >= $4
            )
            OR (
              "t3_sections"."slug" = $5
              AND "t3_sections"."is_visible" = $6
            )
          )
        LIMIT
          $7
        OFFSET
          $8
        -- Params: ["processing",5,"LEAD-%",1000,"large",true,100,0]"
      `);
    });

    it("should filter by nested t4 field (Sprints -> SprintItems -> Tasks -> Sections -> Translations)", () => {
      expect(
        toSqlString(
          sprintsNestedLevel4Query.getSql({
            select: ["id", "status", "totalDuration", "timezone"],
            where: {
              status: { _eq: "completed" },
              items: {
                task: {
                  section: {
                    translation: { value: { _containsi: "Engineering" } },
                  },
                },
              },
            },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_sprints"."id" AS "id",
          "t0_sprints"."status" AS "status",
          "t0_sprints"."total_duration" AS "totalDuration",
          "t0_sprints"."timezone" AS "timezone"
        FROM
          "sprints" AS "t0_sprints"
          LEFT JOIN "sprint_items" AS "t1_sprint_items" ON "t0_sprints"."id" = "t1_sprint_items"."sprint_id"
          LEFT JOIN "tasks" AS "t2_tasks" ON "t1_sprint_items"."task_id" = "t2_tasks"."id"
          LEFT JOIN "sections" AS "t3_sections" ON "t2_tasks"."section_id" = "t3_sections"."id"
          LEFT JOIN "translations" AS "t4_translations" ON "t3_sections"."id" = "t4_translations"."entity_id"
        WHERE
          (
            "t0_sprints"."status" = $1
            AND "t4_translations"."value" ILIKE $2
          )
        LIMIT
          $3
        OFFSET
          $4
        -- Params: ["completed","%Engineering%",20,0]"
      `);

      // Full 4-level conditions
      expect(
        toSqlString(
          sprintsNestedLevel4Query.getSql({
            select: ["id", "status", "totalDuration"],
            where: {
              _and: [
                {
                  items: {
                    task: {
                      section: { translation: { locale: { _eq: "en" } } },
                    },
                  },
                },
                {
                  items: {
                    task: {
                      section: {
                        translation: { value: { _notContainsi: "test" } },
                      },
                    },
                  },
                },
                {
                  items: {
                    task: { section: { isVisible: { _eq: true } } },
                  },
                },
              ],
            },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_sprints"."id" AS "id",
          "t0_sprints"."status" AS "status",
          "t0_sprints"."total_duration" AS "totalDuration"
        FROM
          "sprints" AS "t0_sprints"
          LEFT JOIN "sprint_items" AS "t1_sprint_items" ON "t0_sprints"."id" = "t1_sprint_items"."sprint_id"
          LEFT JOIN "tasks" AS "t2_tasks" ON "t1_sprint_items"."task_id" = "t2_tasks"."id"
          LEFT JOIN "sections" AS "t3_sections" ON "t2_tasks"."section_id" = "t3_sections"."id"
          LEFT JOIN "translations" AS "t4_translations" ON "t3_sections"."id" = "t4_translations"."entity_id"
        WHERE
          (
            "t4_translations"."locale" = $1
            AND "t4_translations"."value" NOT ILIKE $2
            AND "t3_sections"."is_visible" = $3
          )
        LIMIT
          $4
        OFFSET
          $5
        -- Params: ["en","%test%",true,20,0]"
      `);
    });
  });

  describe("ORDER BY with nested joins", () => {
    it("should order by fields across different nesting levels", () => {
      // Order by t0 field - no join needed
      expect(
        toSqlString(
          sprintsNestedLevel2Query.getSql({
            select: ["id", "status", "totalDuration", "timezone"],
            where: { status: { _eq: "completed" } },
            order: [{ field: "totalDuration", direction: "desc" }],
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_sprints"."id" AS "id",
          "t0_sprints"."status" AS "status",
          "t0_sprints"."total_duration" AS "totalDuration",
          "t0_sprints"."timezone" AS "timezone"
        FROM
          "sprints" AS "t0_sprints"
        WHERE
          "t0_sprints"."status" = $1
        ORDER BY
          "t0_sprints"."total_duration" DESC
        LIMIT
          $2
        OFFSET
          $3
        -- Params: ["completed",20,0]"
      `);

      // Order by t1 field - join added via order
      expect(
        toSqlString(
          sprintsNestedLevel2Query.getSql({
            where: {
              status: { _eq: "pending" },
              items: { points: { _gte: 1 } },
            },
            order: [{ field: "items.points", direction: "desc" }],
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_sprints"."id" AS "id",
          "t0_sprints"."user_id" AS "userId",
          "t0_sprints"."status" AS "status",
          "t0_sprints"."total_duration" AS "totalDuration",
          "t0_sprints"."timezone" AS "timezone",
          "t0_sprints"."created_at" AS "createdAt"
        FROM
          "sprints" AS "t0_sprints"
          LEFT JOIN "sprint_items" AS "t1_sprint_items" ON "t0_sprints"."id" = "t1_sprint_items"."sprint_id"
        WHERE
          (
            "t0_sprints"."status" = $1
            AND "t1_sprint_items"."points" >= $2
          )
        ORDER BY
          "t1_sprint_items"."points" DESC
        LIMIT
          $3
        OFFSET
          $4
        -- Params: ["pending",1,20,0]"
      `);

      // Order by t2 field - joins added via nested where and order
      expect(
        toSqlString(
          sprintsNestedLevel2Query.getSql({
            where: { items: { task: { isPublished: { _eq: true } } } },
            order: [{ field: "items.task.estimate", direction: "desc" }],
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_sprints"."id" AS "id",
          "t0_sprints"."user_id" AS "userId",
          "t0_sprints"."status" AS "status",
          "t0_sprints"."total_duration" AS "totalDuration",
          "t0_sprints"."timezone" AS "timezone",
          "t0_sprints"."created_at" AS "createdAt"
        FROM
          "sprints" AS "t0_sprints"
          LEFT JOIN "sprint_items" AS "t1_sprint_items" ON "t0_sprints"."id" = "t1_sprint_items"."sprint_id"
          LEFT JOIN "tasks" AS "t2_tasks" ON "t1_sprint_items"."task_id" = "t2_tasks"."id"
        WHERE
          "t2_tasks"."is_published" = $1
        ORDER BY
          "t2_tasks"."estimate" DESC
        LIMIT
          $2
        OFFSET
          $3
        -- Params: [true,20,0]"
      `);

      // Order by t3 field
      expect(
        toSqlString(
          sprintsNestedLevel3Query.getSql({
            where: {
              items: { task: { section: { isVisible: { _eq: true } } } },
            },
            order: [{ field: "items.task.section.slug", direction: "asc" }],
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_sprints"."id" AS "id",
          "t0_sprints"."user_id" AS "userId",
          "t0_sprints"."status" AS "status",
          "t0_sprints"."total_duration" AS "totalDuration",
          "t0_sprints"."timezone" AS "timezone",
          "t0_sprints"."created_at" AS "createdAt"
        FROM
          "sprints" AS "t0_sprints"
          LEFT JOIN "sprint_items" AS "t1_sprint_items" ON "t0_sprints"."id" = "t1_sprint_items"."sprint_id"
          LEFT JOIN "tasks" AS "t2_tasks" ON "t1_sprint_items"."task_id" = "t2_tasks"."id"
          LEFT JOIN "sections" AS "t3_sections" ON "t2_tasks"."section_id" = "t3_sections"."id"
        WHERE
          "t3_sections"."is_visible" = $1
        ORDER BY
          "t3_sections"."slug" ASC
        LIMIT
          $2
        OFFSET
          $3
        -- Params: [true,20,0]"
      `);

      // Order by t4 field
      expect(
        toSqlString(
          sprintsNestedLevel4Query.getSql({
            where: {
              items: {
                task: {
                  section: { translation: { locale: { _eq: "en" } } },
                },
              },
            },
            order: [{ field: "items.task.section.translation.value", direction: "asc" }],
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_sprints"."id" AS "id",
          "t0_sprints"."user_id" AS "userId",
          "t0_sprints"."status" AS "status",
          "t0_sprints"."total_duration" AS "totalDuration",
          "t0_sprints"."timezone" AS "timezone",
          "t0_sprints"."created_at" AS "createdAt"
        FROM
          "sprints" AS "t0_sprints"
          LEFT JOIN "sprint_items" AS "t1_sprint_items" ON "t0_sprints"."id" = "t1_sprint_items"."sprint_id"
          LEFT JOIN "tasks" AS "t2_tasks" ON "t1_sprint_items"."task_id" = "t2_tasks"."id"
          LEFT JOIN "sections" AS "t3_sections" ON "t2_tasks"."section_id" = "t3_sections"."id"
          LEFT JOIN "translations" AS "t4_translations" ON "t3_sections"."id" = "t4_translations"."entity_id"
        WHERE
          "t4_translations"."locale" = $1
        ORDER BY
          "t4_translations"."value" ASC
        LIMIT
          $2
        OFFSET
          $3
        -- Params: ["en",20,0]"
      `);

      // Multiple fields across levels
      expect(
        toSqlString(
          sprintsNestedLevel3Query.getSql({
            where: {
              status: { _neq: "cancelled" },
              items: { task: { section: { isVisible: { _eq: true } } } },
            },
            order: [
              { field: "items.task.section.slug", direction: "asc" },
              { field: "items.task.estimate", direction: "desc" },
              { field: "items.points", direction: "desc" },
              { field: "totalDuration", direction: "desc" },
            ],
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_sprints"."id" AS "id",
          "t0_sprints"."user_id" AS "userId",
          "t0_sprints"."status" AS "status",
          "t0_sprints"."total_duration" AS "totalDuration",
          "t0_sprints"."timezone" AS "timezone",
          "t0_sprints"."created_at" AS "createdAt"
        FROM
          "sprints" AS "t0_sprints"
          LEFT JOIN "sprint_items" AS "t1_sprint_items" ON "t0_sprints"."id" = "t1_sprint_items"."sprint_id"
          LEFT JOIN "tasks" AS "t2_tasks" ON "t1_sprint_items"."task_id" = "t2_tasks"."id"
          LEFT JOIN "sections" AS "t3_sections" ON "t2_tasks"."section_id" = "t3_sections"."id"
        WHERE
          (
            "t0_sprints"."status" <> $1
            AND "t3_sections"."is_visible" = $2
          )
        ORDER BY
          "t3_sections"."slug" ASC,
          "t2_tasks"."estimate" DESC,
          "t1_sprint_items"."points" DESC,
          "t0_sprints"."total_duration" DESC
        LIMIT
          $3
        OFFSET
          $4
        -- Params: ["cancelled",true,20,0]"
      `);
    });
  });

  describe("SELECT with nested joins", () => {
    it("should select fields from different nesting levels", () => {
      // Select t0, t1 fields - join added via select
      expect(
        toSqlString(
          sprintsNestedLevel2Query.getSql({
            where: { items: { points: { _gte: 1 } } },
            select: ["id", "status", "items.points", "items.unitEstimate"],
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_sprints"."id" AS "id",
          "t0_sprints"."status" AS "status",
          "t1_sprint_items"."points" AS "items.points",
          "t1_sprint_items"."unit_estimate" AS "items.unitEstimate"
        FROM
          "sprints" AS "t0_sprints"
          LEFT JOIN "sprint_items" AS "t1_sprint_items" ON "t0_sprints"."id" = "t1_sprint_items"."sprint_id"
        WHERE
          "t1_sprint_items"."points" >= $1
        LIMIT
          $2
        OFFSET
          $3
        -- Params: [1,20,0]"
      `);

      // Select t2 fields
      expect(
        toSqlString(
          sprintsNestedLevel2Query.getSql({
            where: { items: { task: { isPublished: { _eq: true } } } },
            select: ["id", "items.task.code", "items.task.estimate"],
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_sprints"."id" AS "id",
          "t2_tasks"."code" AS "items.task.code",
          "t2_tasks"."estimate" AS "items.task.estimate"
        FROM
          "sprints" AS "t0_sprints"
          LEFT JOIN "sprint_items" AS "t1_sprint_items" ON "t0_sprints"."id" = "t1_sprint_items"."sprint_id"
          LEFT JOIN "tasks" AS "t2_tasks" ON "t1_sprint_items"."task_id" = "t2_tasks"."id"
        WHERE
          "t2_tasks"."is_published" = $1
        LIMIT
          $2
        OFFSET
          $3
        -- Params: [true,20,0]"
      `);

      // Select t3 fields
      expect(
        toSqlString(
          sprintsNestedLevel3Query.getSql({
            where: {
              items: { task: { section: { isVisible: { _eq: true } } } },
            },
            select: ["id", "status", "items.task.section.slug", "items.task.section.isVisible"],
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_sprints"."id" AS "id",
          "t0_sprints"."status" AS "status",
          "t3_sections"."slug" AS "items.task.section.slug",
          "t3_sections"."is_visible" AS "items.task.section.isVisible"
        FROM
          "sprints" AS "t0_sprints"
          LEFT JOIN "sprint_items" AS "t1_sprint_items" ON "t0_sprints"."id" = "t1_sprint_items"."sprint_id"
          LEFT JOIN "tasks" AS "t2_tasks" ON "t1_sprint_items"."task_id" = "t2_tasks"."id"
          LEFT JOIN "sections" AS "t3_sections" ON "t2_tasks"."section_id" = "t3_sections"."id"
        WHERE
          "t3_sections"."is_visible" = $1
        LIMIT
          $2
        OFFSET
          $3
        -- Params: [true,20,0]"
      `);

      // Select t4 fields
      expect(
        toSqlString(
          sprintsNestedLevel4Query.getSql({
            where: {
              items: {
                task: {
                  section: { translation: { locale: { _eq: "en" } } },
                },
              },
            },
            select: [
              "id",
              "status",
              "items.task.section.translation.value",
              "items.task.section.translation.locale",
            ],
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_sprints"."id" AS "id",
          "t0_sprints"."status" AS "status",
          "t4_translations"."value" AS "items.task.section.translation.value",
          "t4_translations"."locale" AS "items.task.section.translation.locale"
        FROM
          "sprints" AS "t0_sprints"
          LEFT JOIN "sprint_items" AS "t1_sprint_items" ON "t0_sprints"."id" = "t1_sprint_items"."sprint_id"
          LEFT JOIN "tasks" AS "t2_tasks" ON "t1_sprint_items"."task_id" = "t2_tasks"."id"
          LEFT JOIN "sections" AS "t3_sections" ON "t2_tasks"."section_id" = "t3_sections"."id"
          LEFT JOIN "translations" AS "t4_translations" ON "t3_sections"."id" = "t4_translations"."entity_id"
        WHERE
          "t4_translations"."locale" = $1
        LIMIT
          $2
        OFFSET
          $3
        -- Params: ["en",20,0]"
      `);
    });
  });

  describe("Edge cases", () => {
    it("should handle large IN clause", () => {
      const taskCodes = Array.from({ length: 20 }, (_, i) => `CODE-${String(i).padStart(4, "0")}`);

      expect(
        toSqlString(
          tasksFullQuery.getSql({
            select: ["id", "code", "isPublished"],
            where: { code: { _in: taskCodes }, isPublished: { _eq: true } },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."id" AS "id",
          "t0_tasks"."code" AS "code",
          "t0_tasks"."is_published" AS "isPublished"
        FROM
          "tasks" AS "t0_tasks"
        WHERE
          (
            "t0_tasks"."code" IN (
              $1,
              $2,
              $3,
              $4,
              $5,
              $6,
              $7,
              $8,
              $9,
              $10,
              $11,
              $12,
              $13,
              $14,
              $15,
              $16,
              $17,
              $18,
              $19,
              $20
            )
            AND "t0_tasks"."is_published" = $21
          )
        LIMIT
          $22
        OFFSET
          $23
        -- Params: ["CODE-0000","CODE-0001","CODE-0002","CODE-0003","CODE-0004","CODE-0005","CODE-0006","CODE-0007","CODE-0008","CODE-0009","CODE-0010","CODE-0011","CODE-0012","CODE-0013","CODE-0014","CODE-0015","CODE-0016","CODE-0017","CODE-0018","CODE-0019",true,20,0]"
      `);
    });

    it("should handle 10+ conditions with mixed operators and nested paths", () => {
      expect(
        toSqlString(
          tasksFullQuery.getSql({
            select: ["id", "code", "estimate", "capacity", "isPublished"],

            where: {
              _and: [
                { id: { _neq: "00000000-0000-0000-0000-000000000000" } },
                { code: { _startsWith: "" } },
                { code: { _notContains: "TEST-" } },
                { estimate: { _gt: 0 } },
                { estimate: { _lt: 999999 } },
                { capacity: { _gte: 0 } },
                { capacity: { _lte: 10000 } },
                { isPublished: { _eq: true } },
                { deletedAt: { _is: null } },
                { section: { slug: { _in: ["a", "b", "c", "d", "e"] } } },
                { section: { isVisible: { _isNot: null } } },
                { translation: { value: { _containsi: "keyword" } } },
              ],
            },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."id" AS "id",
          "t0_tasks"."code" AS "code",
          "t0_tasks"."estimate" AS "estimate",
          "t0_tasks"."capacity" AS "capacity",
          "t0_tasks"."is_published" AS "isPublished"
        FROM
          "tasks" AS "t0_tasks"
          INNER JOIN "sections" AS "t1_sections" ON "t0_tasks"."section_id" = "t1_sections"."id"
          LEFT JOIN "translations" AS "t1_translations" ON "t0_tasks"."id" = "t1_translations"."entity_id"
        WHERE
          (
            "t0_tasks"."id" <> $1
            AND "t0_tasks"."code" LIKE $2
            AND "t0_tasks"."code" NOT LIKE $3
            AND "t0_tasks"."estimate" > $4
            AND "t0_tasks"."estimate" < $5
            AND "t0_tasks"."capacity" >= $6
            AND "t0_tasks"."capacity" <= $7
            AND "t0_tasks"."is_published" = $8
            AND "t0_tasks"."deleted_at" IS NULL
            AND "t1_sections"."slug" IN ($9, $10, $11, $12, $13)
            AND "t1_sections"."is_visible" IS NOT NULL
            AND "t1_translations"."value" ILIKE $14
          )
        LIMIT
          $15
        OFFSET
          $16
        -- Params: ["00000000-0000-0000-0000-000000000000","%","%TEST-%",0,999999,0,10000,true,"a","b","c","d","e","%keyword%",20,0]"
      `);
    });

    it("should handle maxLimit and pagination without joins", () => {
      const limitedQuery = tasksFullQuery.maxLimit(1000);
      expect(
        toSqlString(
          limitedQuery.getSql({
            select: ["id", "code", "isPublished"],
            where: { isPublished: { _eq: true } },
            limit: 1000,
            offset: 99000,
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."id" AS "id",
          "t0_tasks"."code" AS "code",
          "t0_tasks"."is_published" AS "isPublished"
        FROM
          "tasks" AS "t0_tasks"
        WHERE
          "t0_tasks"."is_published" = $1
        LIMIT
          $2
        OFFSET
          $3
        -- Params: [true,1000,99000]"
      `);
    });

    it("should handle deeply nested OR/AND (4+ levels) with nested paths", () => {
      expect(
        toSqlString(
          usersWithSprintsQuery.getSql({
            select: ["id", "email", "name", "role", "isActive"],
            where: {
              _or: [
                {
                  _and: [
                    { role: { _eq: "admin" } },
                    {
                      _or: [
                        { email: { _endsWithi: "@company.com" } },
                        { email: { _endsWithi: "@corp.com" } },
                      ],
                    },
                  ],
                },
                {
                  _and: [
                    { role: { _eq: "manager" } },
                    {
                      _or: [
                        {
                          _and: [
                            { sprints: { status: { _eq: "completed" } } },
                            { sprints: { totalDuration: { _gte: 1000 } } },
                          ],
                        },
                        {
                          _and: [{ isActive: { _eq: true } }, { name: { _isNot: null } }],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_users"."id" AS "id",
          "t0_users"."email" AS "email",
          "t0_users"."name" AS "name",
          "t0_users"."role" AS "role",
          "t0_users"."is_active" AS "isActive"
        FROM
          "users" AS "t0_users"
          LEFT JOIN "sprints" AS "t1_sprints" ON "t0_users"."id" = "t1_sprints"."user_id"
        WHERE
          (
            (
              "t0_users"."role" = $1
              AND (
                "t0_users"."email" ILIKE $2
                OR "t0_users"."email" ILIKE $3
              )
            )
            OR (
              "t0_users"."role" = $4
              AND (
                (
                  "t1_sprints"."status" = $5
                  AND "t1_sprints"."total_duration" >= $6
                )
                OR (
                  "t0_users"."is_active" = $7
                  AND "t0_users"."name" IS NOT NULL
                )
              )
            )
          )
        LIMIT
          $8
        OFFSET
          $9
        -- Params: ["admin","%@company.com","%@corp.com","manager","completed",1000,true,20,0]"
      `);
    });
  });
});
