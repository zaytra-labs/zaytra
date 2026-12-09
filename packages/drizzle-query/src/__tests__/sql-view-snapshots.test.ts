import { describe, it, expect } from "vitest";
import { SQL, sql } from "drizzle-orm";
import {
  PgDialect,
  pgTable,
  pgView,
  pgSchema,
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
// BASE TABLES
// =============================================================================

const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull(),
  name: text("name"),
  role: text("role").default("user"),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow(),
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

const sections = pgTable("sections", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull(),
  parentId: uuid("parent_id"),
  sortOrder: integer("sort_order").default(0),
  isVisible: boolean("is_visible").default(true),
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

const translations = pgTable("translations", {
  id: uuid("id").primaryKey().defaultRandom(),
  entityType: text("entity_type").notNull(),
  entityId: uuid("entity_id").notNull(),
  locale: text("locale").notNull(),
  field: text("field").notNull(),
  value: text("value"),
  searchValue: text("search_value"),
});

// =============================================================================
// VIEWS - Basic
// =============================================================================

/**
 * Simple view: Active users with computed display name
 */
const activeUsersView = pgView("active_users_view").as((qb) =>
  qb
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      role: users.role,
      displayName: sql<string>`COALESCE(${users.name}, ${users.email})`.as("display_name"),
      createdAt: users.createdAt,
    })
    .from(users)
    .where(sql`${users.isActive} = true`),
);

/**
 * View: Task statistics with aggregated data
 */
const taskStatsView = pgView("task_stats_view").as((qb) =>
  qb
    .select({
      taskId: sprintItems.taskId,
      totalPointsDone: sql<number>`SUM(${sprintItems.points})`.as("total_points_done"),
      totalEffort: sql<number>`SUM(${sprintItems.points} * ${sprintItems.unitEstimate})`.as(
        "total_effort",
      ),
      sprintCount: sql<number>`COUNT(DISTINCT ${sprintItems.sprintId})`.as("sprint_count"),
    })
    .from(sprintItems)
    .groupBy(sprintItems.taskId),
);

/**
 * View: User sprint summary
 */
const userSprintSummaryView = pgView("user_sprint_summary_view").as((qb) =>
  qb
    .select({
      userId: sprints.userId,
      totalSprints: sql<number>`COUNT(*)`.as("total_sprints"),
      totalLogged: sql<number>`SUM(${sprints.totalDuration})`.as("total_logged"),
      avgSprintValue: sql<number>`AVG(${sprints.totalDuration})`.as("avg_sprint_value"),
      lastSprintDate: sql<Date>`MAX(${sprints.createdAt})`.as("last_sprint_date"),
    })
    .from(sprints)
    .groupBy(sprints.userId),
);

/**
 * View: Section task count
 */
const sectionStatsView = pgView("section_stats_view").as((qb) =>
  qb
    .select({
      sectionId: tasks.sectionId,
      taskCount: sql<number>`COUNT(*)`.as("task_count"),
      avgEstimate: sql<number>`AVG(${tasks.estimate})`.as("avg_estimate"),
      minEstimate: sql<number>`MIN(${tasks.estimate})`.as("min_estimate"),
      maxEstimate: sql<number>`MAX(${tasks.estimate})`.as("max_estimate"),
      totalCapacity: sql<number>`SUM(${tasks.capacity})`.as("total_capacity"),
    })
    .from(tasks)
    .where(sql`${tasks.deletedAt} IS NULL AND ${tasks.isPublished} = true`)
    .groupBy(tasks.sectionId),
);

/**
 * View: Published tasks with estimate range
 */
const publishedTasksView = pgView("published_tasks_view").as((qb) =>
  qb
    .select({
      id: tasks.id,
      code: tasks.code,
      sectionId: tasks.sectionId,
      estimate: tasks.estimate,
      capacity: tasks.capacity,
      createdAt: tasks.createdAt,
      estimateRange: sql<string>`
        CASE
          WHEN ${tasks.estimate} < 50 THEN 'small'
          WHEN ${tasks.estimate} < 200 THEN 'medium'
          ELSE 'large'
        END
      `.as("estimate_range"),
    })
    .from(tasks)
    .where(sql`${tasks.isPublished} = true AND ${tasks.deletedAt} IS NULL`),
);

// =============================================================================
// VIEWS - With Schema Qualification
// =============================================================================

const analyticsSchema = pgSchema("analytics");

const userActivityView = analyticsSchema.view("user_activity_view").as((qb) =>
  qb
    .select({
      userId: users.id,
      email: users.email,
      role: users.role,
      isActive: users.isActive,
      daysSinceCreation: sql<number>`EXTRACT(DAY FROM NOW() - ${users.createdAt})`.as(
        "days_since_creation",
      ),
    })
    .from(users),
);

// =============================================================================
// QUERIES - Basic Table Queries for Joins
// =============================================================================

const sectionsQuery = createQuery(sections, {
  id: field(sections.id),
  slug: field(sections.slug),
  parentId: field(sections.parentId),
  sortOrder: field(sections.sortOrder),
  isVisible: field(sections.isVisible),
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

// =============================================================================
// VIEW QUERIES - Auto-generated fields
// =============================================================================

// View query using automatic field extraction
const activeUsersViewQuery = createQuery(activeUsersView);

const taskStatsViewQuery = createQuery(taskStatsView);

const userSprintSummaryViewQuery = createQuery(userSprintSummaryView);

const sectionStatsViewQuery = createQuery(sectionStatsView);

const publishedTasksViewQuery = createQuery(publishedTasksView);

const userActivityViewQuery = createQuery(userActivityView);

// =============================================================================
// VIEW QUERIES - With Custom Fields
// =============================================================================

// View query with explicit field definitions
const activeUsersCustomQuery = createQuery(activeUsersView, {
  id: field(activeUsersView.id),
  email: field(activeUsersView.email),
  name: field(activeUsersView.name),
  role: field(activeUsersView.role),
  displayName: field(activeUsersView.displayName),
  createdAt: field(activeUsersView.createdAt),
});

// =============================================================================
// VIEW QUERIES - With JOINs to Tables
// =============================================================================

// View -> Table: Active users with their sprints (LEFT JOIN to table)
const activeUsersWithSprintsQuery = createQuery(activeUsersView, {
  id: field(activeUsersView.id),
  email: field(activeUsersView.email),
  displayName: field(activeUsersView.displayName),
  role: field(activeUsersView.role),
  sprints: field(activeUsersView.id).leftJoin(
    createQuery(sprints, {
      id: field(sprints.id),
      status: field(sprints.status),
      totalDuration: field(sprints.totalDuration),
      timezone: field(sprints.timezone),
      createdAt: field(sprints.createdAt),
    }),
    sprints.userId,
  ),
});

// Table -> View: Tasks with stats from view
const tasksWithStatsQuery = createQuery(tasks, {
  id: field(tasks.id),
  code: field(tasks.code),
  estimate: field(tasks.estimate),
  capacity: field(tasks.capacity),
  isPublished: field(tasks.isPublished),
  deletedAt: field(tasks.deletedAt),
  stats: field(tasks.id).leftJoin(taskStatsViewQuery, taskStatsView.taskId),
});

// Table -> View: Users with sprint summary from view
const usersWithSummaryQuery = createQuery(users, {
  id: field(users.id),
  email: field(users.email),
  name: field(users.name),
  role: field(users.role),
  isActive: field(users.isActive),
  summary: field(users.id).leftJoin(userSprintSummaryViewQuery, userSprintSummaryView.userId),
});

// =============================================================================
// VIEW QUERIES - With JOINs to Views (View -> View)
// =============================================================================

// View -> View: Published tasks with section stats
const publishedWithSectionStatsQuery = createQuery(publishedTasksView, {
  id: field(publishedTasksView.id),
  code: field(publishedTasksView.code),
  estimate: field(publishedTasksView.estimate),
  estimateRange: field(publishedTasksView.estimateRange),
  sectionStats: field(publishedTasksView.sectionId).leftJoin(
    sectionStatsViewQuery,
    sectionStatsView.sectionId,
  ),
});

// =============================================================================
// DEEP NESTED QUERIES - View chains
// =============================================================================

// Published tasks with section (Table)
const publishedWithSectionQuery = createQuery(publishedTasksView, {
  id: field(publishedTasksView.id),
  code: field(publishedTasksView.code),
  estimate: field(publishedTasksView.estimate),
  estimateRange: field(publishedTasksView.estimateRange),
  section: field(publishedTasksView.sectionId).leftJoin(sectionsQuery, sections.id),
});

// Sections with translations
const sectionsWithTranslationsQuery = createQuery(sections, {
  id: field(sections.id),
  slug: field(sections.slug),
  parentId: field(sections.parentId),
  sortOrder: field(sections.sortOrder),
  isVisible: field(sections.isVisible),
  translation: field(sections.id).leftJoin(translationsQuery, translations.entityId),
});

// Deep: View -> Table -> Table (Published tasks -> Section -> Translation)
const publishedWithSectionTranslationsQuery = createQuery(publishedTasksView, {
  id: field(publishedTasksView.id),
  code: field(publishedTasksView.code),
  estimate: field(publishedTasksView.estimate),
  estimateRange: field(publishedTasksView.estimateRange),
  section: field(publishedTasksView.sectionId).leftJoin(sectionsWithTranslationsQuery, sections.id),
});

// Active users with sprint summary (View) and tasks stats (View)
// =============================================================================
// TESTS
// =============================================================================

describe("View SQL Snapshot Tests", () => {
  describe("Basic View SELECT", () => {
    it("should generate SELECT from view with auto-extracted fields", () => {
      expect(
        toSqlString(
          activeUsersViewQuery.getSql({
            select: ["id", "email", "displayName", "role"],
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_active_users_view"."id" AS "id",
          "t0_active_users_view"."email" AS "email",
          "t0_active_users_view"."display_name" AS "displayName",
          "t0_active_users_view"."role" AS "role"
        FROM
          "active_users_view" AS "t0_active_users_view"
        LIMIT
          $1
        OFFSET
          $2
        -- Params: [20,0]"
      `);
    });

    it("should generate SELECT from view with custom limit/offset", () => {
      expect(
        toSqlString(
          taskStatsViewQuery.getSql({
            select: ["taskId", "totalPointsDone", "totalEffort"],
            limit: 50,
            offset: 100,
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_task_stats_view"."task_id" AS "taskId",
          "t0_task_stats_view"."total_points_done" AS "totalPointsDone",
          "t0_task_stats_view"."total_effort" AS "totalEffort"
        FROM
          "task_stats_view" AS "t0_task_stats_view"
        LIMIT
          $1
        OFFSET
          $2
        -- Params: [50,100]"
      `);
    });

    it("should generate SELECT from view with explicit field definitions", () => {
      expect(
        toSqlString(
          activeUsersCustomQuery.getSql({
            select: ["id", "email", "displayName"],
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_active_users_view"."id" AS "id",
          "t0_active_users_view"."email" AS "email",
          "t0_active_users_view"."display_name" AS "displayName"
        FROM
          "active_users_view" AS "t0_active_users_view"
        LIMIT
          $1
        OFFSET
          $2
        -- Params: [20,0]"
      `);
    });

    it("should generate SELECT from schema-qualified view", () => {
      expect(
        toSqlString(
          userActivityViewQuery.getSql({
            select: ["userId", "email", "role", "daysSinceCreation"],
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_user_activity_view"."id" AS "userId",
          "t0_user_activity_view"."email" AS "email",
          "t0_user_activity_view"."role" AS "role",
          "t0_user_activity_view"."days_since_creation" AS "daysSinceCreation"
        FROM
          "analytics"."user_activity_view" AS "t0_user_activity_view"
        LIMIT
          $1
        OFFSET
          $2
        -- Params: [20,0]"
      `);
    });
  });

  describe("View WHERE conditions", () => {
    it("should generate WHERE with equality operator on view", () => {
      expect(
        toSqlString(
          activeUsersViewQuery.getSql({
            select: ["id", "email", "role"],
            where: { role: { _eq: "admin" } },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_active_users_view"."id" AS "id",
          "t0_active_users_view"."email" AS "email",
          "t0_active_users_view"."role" AS "role"
        FROM
          "active_users_view" AS "t0_active_users_view"
        WHERE
          "t0_active_users_view"."role" = $1
        LIMIT
          $2
        OFFSET
          $3
        -- Params: ["admin",20,0]"
      `);
    });

    it("should generate WHERE with comparison operators on aggregated fields", () => {
      expect(
        toSqlString(
          taskStatsViewQuery.getSql({
            select: ["taskId", "totalPointsDone", "totalEffort", "sprintCount"],
            where: {
              totalPointsDone: { _gte: 100 },
              totalEffort: { _gt: 5000 },
            },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_task_stats_view"."task_id" AS "taskId",
          "t0_task_stats_view"."total_points_done" AS "totalPointsDone",
          "t0_task_stats_view"."total_effort" AS "totalEffort",
          "t0_task_stats_view"."sprint_count" AS "sprintCount"
        FROM
          "task_stats_view" AS "t0_task_stats_view"
        WHERE
          (
            "t0_task_stats_view"."total_points_done" >= $1
            AND "t0_task_stats_view"."total_effort" > $2
          )
        LIMIT
          $3
        OFFSET
          $4
        -- Params: [100,5000,20,0]"
      `);
    });

    it("should generate WHERE with string operators on view fields", () => {
      expect(
        toSqlString(
          activeUsersViewQuery.getSql({
            select: ["id", "email", "displayName"],
            where: {
              email: { _endsWithi: "@gmail.com" },
              displayName: { _containsi: "john" },
            },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_active_users_view"."id" AS "id",
          "t0_active_users_view"."email" AS "email",
          "t0_active_users_view"."display_name" AS "displayName"
        FROM
          "active_users_view" AS "t0_active_users_view"
        WHERE
          (
            "t0_active_users_view"."email" ILIKE $1
            AND "t0_active_users_view"."display_name" ILIKE $2
          )
        LIMIT
          $3
        OFFSET
          $4
        -- Params: ["%@gmail.com","%john%",20,0]"
      `);
    });

    it("should generate WHERE with _in operator on view", () => {
      expect(
        toSqlString(
          publishedTasksViewQuery.getSql({
            select: ["id", "code", "estimateRange"],
            where: {
              estimateRange: { _in: ["small", "medium"] },
            },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_published_tasks_view"."id" AS "id",
          "t0_published_tasks_view"."code" AS "code",
          "t0_published_tasks_view"."estimate_range" AS "estimateRange"
        FROM
          "published_tasks_view" AS "t0_published_tasks_view"
        WHERE
          "t0_published_tasks_view"."estimate_range" IN ($1, $2)
        LIMIT
          $3
        OFFSET
          $4
        -- Params: ["small","medium",20,0]"
      `);
    });

    it("should generate WHERE with _and/_or logical operators on view", () => {
      expect(
        toSqlString(
          userSprintSummaryViewQuery.getSql({
            select: ["userId", "totalSprints", "totalLogged", "avgSprintValue"],
            where: {
              _or: [
                { totalSprints: { _gte: 10 } },
                {
                  _and: [{ totalLogged: { _gte: 1000 } }, { avgSprintValue: { _gte: 100 } }],
                },
              ],
            },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_user_sprint_summary_view"."user_id" AS "userId",
          "t0_user_sprint_summary_view"."total_sprints" AS "totalSprints",
          "t0_user_sprint_summary_view"."total_logged" AS "totalLogged",
          "t0_user_sprint_summary_view"."avg_sprint_value" AS "avgSprintValue"
        FROM
          "user_sprint_summary_view" AS "t0_user_sprint_summary_view"
        WHERE
          (
            "t0_user_sprint_summary_view"."total_sprints" >= $1
            OR (
              "t0_user_sprint_summary_view"."total_logged" >= $2
              AND "t0_user_sprint_summary_view"."avg_sprint_value" >= $3
            )
          )
        LIMIT
          $4
        OFFSET
          $5
        -- Params: [10,1000,100,20,0]"
      `);
    });

    it("should generate WHERE with null checks on view", () => {
      expect(
        toSqlString(
          sectionStatsViewQuery.getSql({
            select: ["sectionId", "taskCount", "avgEstimate"],
            where: {
              sectionId: { _isNot: null },
              avgEstimate: { _is: null },
            },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_section_stats_view"."section_id" AS "sectionId",
          "t0_section_stats_view"."task_count" AS "taskCount",
          "t0_section_stats_view"."avg_estimate" AS "avgEstimate"
        FROM
          "section_stats_view" AS "t0_section_stats_view"
        WHERE
          (
            "t0_section_stats_view"."section_id" IS NOT NULL
            AND "t0_section_stats_view"."avg_estimate" IS NULL
          )
        LIMIT
          $1
        OFFSET
          $2
        -- Params: [20,0]"
      `);
    });
  });

  describe("View ORDER BY", () => {
    it("should generate ORDER BY on view fields", () => {
      expect(
        toSqlString(
          taskStatsViewQuery.getSql({
            select: ["taskId", "totalEffort", "sprintCount"],
            order: [{ field: "totalEffort", direction: "desc" }],
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_task_stats_view"."task_id" AS "taskId",
          "t0_task_stats_view"."total_effort" AS "totalEffort",
          "t0_task_stats_view"."sprint_count" AS "sprintCount"
        FROM
          "task_stats_view" AS "t0_task_stats_view"
        ORDER BY
          "t0_task_stats_view"."total_effort" DESC
        LIMIT
          $1
        OFFSET
          $2
        -- Params: [20,0]"
      `);
    });

    it("should generate multi-field ORDER BY on view", () => {
      expect(
        toSqlString(
          userSprintSummaryViewQuery.getSql({
            select: ["userId", "totalSprints", "totalLogged"],
            order: [
              { field: "totalLogged", direction: "desc" },
              { field: "totalSprints", direction: "desc" },
            ],
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_user_sprint_summary_view"."user_id" AS "userId",
          "t0_user_sprint_summary_view"."total_sprints" AS "totalSprints",
          "t0_user_sprint_summary_view"."total_logged" AS "totalLogged"
        FROM
          "user_sprint_summary_view" AS "t0_user_sprint_summary_view"
        ORDER BY
          "t0_user_sprint_summary_view"."total_logged" DESC,
          "t0_user_sprint_summary_view"."total_sprints" DESC
        LIMIT
          $1
        OFFSET
          $2
        -- Params: [20,0]"
      `);
    });

    it("should generate ORDER BY on computed/aliased view fields", () => {
      expect(
        toSqlString(
          publishedTasksViewQuery.getSql({
            select: ["id", "code", "estimateRange"],
            order: [
              { field: "estimateRange", direction: "asc" },
              { field: "estimate", direction: "desc" },
            ],
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_published_tasks_view"."id" AS "id",
          "t0_published_tasks_view"."code" AS "code",
          "t0_published_tasks_view"."estimate_range" AS "estimateRange"
        FROM
          "published_tasks_view" AS "t0_published_tasks_view"
        ORDER BY
          "t0_published_tasks_view"."estimate_range" ASC,
          "t0_published_tasks_view"."estimate" DESC
        LIMIT
          $1
        OFFSET
          $2
        -- Params: [20,0]"
      `);
    });
  });

  describe("View JOINs - View to Table", () => {
    it("should generate LEFT JOIN from view to table", () => {
      expect(
        toSqlString(
          activeUsersWithSprintsQuery.getSql({
            select: ["id", "email", "displayName", "sprints.status", "sprints.totalDuration"],
            where: {
              sprints: { status: { _eq: "completed" } },
            },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_active_users_view"."id" AS "id",
          "t0_active_users_view"."email" AS "email",
          "t0_active_users_view"."display_name" AS "displayName",
          "t1_sprints"."status" AS "sprints.status",
          "t1_sprints"."total_duration" AS "sprints.totalDuration"
        FROM
          "active_users_view" AS "t0_active_users_view"
          LEFT JOIN "sprints" AS "t1_sprints" ON "t0_active_users_view"."id" = "t1_sprints"."user_id"
        WHERE
          "t1_sprints"."status" = $1
        LIMIT
          $2
        OFFSET
          $3
        -- Params: ["completed",20,0]"
      `);
    });

    it("should generate LEFT JOIN from table to view", () => {
      expect(
        toSqlString(
          tasksWithStatsQuery.getSql({
            select: ["id", "code", "estimate", "stats.totalPointsDone", "stats.totalEffort"],
            where: {
              stats: { totalPointsDone: { _gte: 50 } },
              isPublished: { _eq: true },
            },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."id" AS "id",
          "t0_tasks"."code" AS "code",
          "t0_tasks"."estimate" AS "estimate",
          "t1_task_stats_view"."total_points_done" AS "stats.totalPointsDone",
          "t1_task_stats_view"."total_effort" AS "stats.totalEffort"
        FROM
          "tasks" AS "t0_tasks"
          LEFT JOIN "task_stats_view" AS "t1_task_stats_view" ON "t0_tasks"."id" = "t1_task_stats_view"."task_id"
        WHERE
          (
            "t1_task_stats_view"."total_points_done" >= $1
            AND "t0_tasks"."is_published" = $2
          )
        LIMIT
          $3
        OFFSET
          $4
        -- Params: [50,true,20,0]"
      `);
    });

    it("should generate complex WHERE with view join fields", () => {
      expect(
        toSqlString(
          usersWithSummaryQuery.getSql({
            select: ["id", "email", "name", "summary.totalSprints", "summary.totalLogged"],
            where: {
              _and: [
                { isActive: { _eq: true } },
                { role: { _in: ["admin", "manager"] } },
                {
                  _or: [
                    { summary: { totalSprints: { _gte: 5 } } },
                    { summary: { totalLogged: { _gte: 500 } } },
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
          "t1_user_sprint_summary_view"."total_sprints" AS "summary.totalSprints",
          "t1_user_sprint_summary_view"."total_logged" AS "summary.totalLogged"
        FROM
          "users" AS "t0_users"
          LEFT JOIN "user_sprint_summary_view" AS "t1_user_sprint_summary_view" ON "t0_users"."id" = "t1_user_sprint_summary_view"."user_id"
        WHERE
          (
            "t0_users"."is_active" = $1
            AND "t0_users"."role" IN ($2, $3)
            AND (
              "t1_user_sprint_summary_view"."total_sprints" >= $4
              OR "t1_user_sprint_summary_view"."total_logged" >= $5
            )
          )
        LIMIT
          $6
        OFFSET
          $7
        -- Params: [true,"admin","manager",5,500,20,0]"
      `);
    });
  });

  describe("View JOINs - View to View", () => {
    it("should generate LEFT JOIN from view to view", () => {
      expect(
        toSqlString(
          publishedWithSectionStatsQuery.getSql({
            select: [
              "id",
              "code",
              "estimateRange",
              "sectionStats.taskCount",
              "sectionStats.avgEstimate",
            ],
            where: {
              sectionStats: { taskCount: { _gte: 5 } },
            },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_published_tasks_view"."id" AS "id",
          "t0_published_tasks_view"."code" AS "code",
          "t0_published_tasks_view"."estimate_range" AS "estimateRange",
          "t1_section_stats_view"."task_count" AS "sectionStats.taskCount",
          "t1_section_stats_view"."avg_estimate" AS "sectionStats.avgEstimate"
        FROM
          "published_tasks_view" AS "t0_published_tasks_view"
          LEFT JOIN "section_stats_view" AS "t1_section_stats_view" ON "t0_published_tasks_view"."section_id" = "t1_section_stats_view"."section_id"
        WHERE
          "t1_section_stats_view"."task_count" >= $1
        LIMIT
          $2
        OFFSET
          $3
        -- Params: [5,20,0]"
      `);
    });

    it("should generate ORDER BY on joined view fields", () => {
      expect(
        toSqlString(
          publishedWithSectionStatsQuery.getSql({
            select: ["id", "code", "estimateRange", "sectionStats.avgEstimate"],
            order: [
              { field: "sectionStats.avgEstimate", direction: "desc" },
              { field: "estimate", direction: "asc" },
            ],
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_published_tasks_view"."id" AS "id",
          "t0_published_tasks_view"."code" AS "code",
          "t0_published_tasks_view"."estimate_range" AS "estimateRange",
          "t1_section_stats_view"."avg_estimate" AS "sectionStats.avgEstimate"
        FROM
          "published_tasks_view" AS "t0_published_tasks_view"
          LEFT JOIN "section_stats_view" AS "t1_section_stats_view" ON "t0_published_tasks_view"."section_id" = "t1_section_stats_view"."section_id"
        ORDER BY
          "t1_section_stats_view"."avg_estimate" DESC,
          "t0_published_tasks_view"."estimate" ASC
        LIMIT
          $1
        OFFSET
          $2
        -- Params: [20,0]"
      `);
    });
  });

  describe("Deep Nested JOINs with Views", () => {
    it("should generate View -> Table chain", () => {
      expect(
        toSqlString(
          publishedWithSectionQuery.getSql({
            select: ["id", "code", "estimateRange", "section.slug", "section.isVisible"],
            where: {
              section: { isVisible: { _eq: true } },
            },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_published_tasks_view"."id" AS "id",
          "t0_published_tasks_view"."code" AS "code",
          "t0_published_tasks_view"."estimate_range" AS "estimateRange",
          "t1_sections"."slug" AS "section.slug",
          "t1_sections"."is_visible" AS "section.isVisible"
        FROM
          "published_tasks_view" AS "t0_published_tasks_view"
          LEFT JOIN "sections" AS "t1_sections" ON "t0_published_tasks_view"."section_id" = "t1_sections"."id"
        WHERE
          "t1_sections"."is_visible" = $1
        LIMIT
          $2
        OFFSET
          $3
        -- Params: [true,20,0]"
      `);
    });

    it("should generate View -> Table -> Table deep chain", () => {
      expect(
        toSqlString(
          publishedWithSectionTranslationsQuery.getSql({
            select: [
              "id",
              "code",
              "estimateRange",
              "section.slug",
              "section.translation.value",
              "section.translation.locale",
            ],
            where: {
              section: {
                isVisible: { _eq: true },
                translation: { locale: { _eq: "en" } },
              },
            },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_published_tasks_view"."id" AS "id",
          "t0_published_tasks_view"."code" AS "code",
          "t0_published_tasks_view"."estimate_range" AS "estimateRange",
          "t1_sections"."slug" AS "section.slug",
          "t2_translations"."value" AS "section.translation.value",
          "t2_translations"."locale" AS "section.translation.locale"
        FROM
          "published_tasks_view" AS "t0_published_tasks_view"
          LEFT JOIN "sections" AS "t1_sections" ON "t0_published_tasks_view"."section_id" = "t1_sections"."id"
          LEFT JOIN "translations" AS "t2_translations" ON "t1_sections"."id" = "t2_translations"."entity_id"
        WHERE
          (
            "t1_sections"."is_visible" = $1
            AND "t2_translations"."locale" = $2
          )
        LIMIT
          $3
        OFFSET
          $4
        -- Params: [true,"en",20,0]"
      `);
    });

    it("should generate ORDER BY across deep nested view chain", () => {
      expect(
        toSqlString(
          publishedWithSectionTranslationsQuery.getSql({
            select: ["id", "code", "section.slug", "section.translation.value"],
            where: {
              section: { translation: { locale: { _eq: "en" } } },
            },
            order: [
              { field: "section.translation.value", direction: "asc" },
              { field: "section.slug", direction: "asc" },
              { field: "estimate", direction: "desc" },
            ],
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_published_tasks_view"."id" AS "id",
          "t0_published_tasks_view"."code" AS "code",
          "t1_sections"."slug" AS "section.slug",
          "t2_translations"."value" AS "section.translation.value"
        FROM
          "published_tasks_view" AS "t0_published_tasks_view"
          LEFT JOIN "sections" AS "t1_sections" ON "t0_published_tasks_view"."section_id" = "t1_sections"."id"
          LEFT JOIN "translations" AS "t2_translations" ON "t1_sections"."id" = "t2_translations"."entity_id"
        WHERE
          "t2_translations"."locale" = $1
        ORDER BY
          "t2_translations"."value" ASC,
          "t1_sections"."slug" ASC,
          "t0_published_tasks_view"."estimate" DESC
        LIMIT
          $2
        OFFSET
          $3
        -- Params: ["en",20,0]"
      `);
    });
  });

  describe("View JOIN Types", () => {
    it("should generate INNER JOIN with view", () => {
      const tasksWithStatsInnerQuery = createQuery(tasks, {
        id: field(tasks.id),
        code: field(tasks.code),
        estimate: field(tasks.estimate),
        stats: field(tasks.id).innerJoin(taskStatsViewQuery, taskStatsView.taskId),
      });

      expect(
        toSqlString(
          tasksWithStatsInnerQuery.getSql({
            select: ["id", "code", "stats.totalEffort"],
            where: { stats: { totalEffort: { _gt: 1000 } } },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."id" AS "id",
          "t0_tasks"."code" AS "code",
          "t1_task_stats_view"."total_effort" AS "stats.totalEffort"
        FROM
          "tasks" AS "t0_tasks"
          INNER JOIN "task_stats_view" AS "t1_task_stats_view" ON "t0_tasks"."id" = "t1_task_stats_view"."task_id"
        WHERE
          "t1_task_stats_view"."total_effort" > $1
        LIMIT
          $2
        OFFSET
          $3
        -- Params: [1000,20,0]"
      `);
    });

    it("should generate RIGHT JOIN with view", () => {
      const tasksWithStatsRightQuery = createQuery(tasks, {
        id: field(tasks.id),
        code: field(tasks.code),
        stats: field(tasks.id).rightJoin(taskStatsViewQuery, taskStatsView.taskId),
      });

      expect(
        toSqlString(
          tasksWithStatsRightQuery.getSql({
            select: ["id", "code", "stats.sprintCount"],
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."id" AS "id",
          "t0_tasks"."code" AS "code",
          "t1_task_stats_view"."sprint_count" AS "stats.sprintCount"
        FROM
          "tasks" AS "t0_tasks"
          RIGHT JOIN "task_stats_view" AS "t1_task_stats_view" ON "t0_tasks"."id" = "t1_task_stats_view"."task_id"
        LIMIT
          $1
        OFFSET
          $2
        -- Params: [20,0]"
      `);
    });

    it("should generate FULL JOIN with view", () => {
      const tasksWithStatsFullQuery = createQuery(tasks, {
        id: field(tasks.id),
        code: field(tasks.code),
        stats: field(tasks.id).fullJoin(taskStatsViewQuery, taskStatsView.taskId),
      });

      expect(
        toSqlString(
          tasksWithStatsFullQuery.getSql({
            select: ["id", "code", "stats.totalPointsDone"],
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."id" AS "id",
          "t0_tasks"."code" AS "code",
          "t1_task_stats_view"."total_points_done" AS "stats.totalPointsDone"
        FROM
          "tasks" AS "t0_tasks"
          FULL JOIN "task_stats_view" AS "t1_task_stats_view" ON "t0_tasks"."id" = "t1_task_stats_view"."task_id"
        LIMIT
          $1
        OFFSET
          $2
        -- Params: [20,0]"
      `);
    });
  });

  describe("Complex View Queries", () => {
    it("should generate complex query with WHERE, ORDER, and multiple JOINs on view", () => {
      expect(
        toSqlString(
          tasksWithStatsQuery.getSql({
            select: [
              "id",
              "code",
              "estimate",
              "capacity",
              "stats.totalPointsDone",
              "stats.totalEffort",
            ],
            where: {
              _and: [
                { isPublished: { _eq: true } },
                { deletedAt: { _is: null } },
                {
                  _or: [
                    { stats: { totalPointsDone: { _gte: 100 } } },
                    { stats: { totalEffort: { _gte: 10000 } } },
                  ],
                },
                { estimate: { _gte: 10, _lte: 1000 } },
              ],
            },
            order: [
              { field: "stats.totalEffort", direction: "desc" },
              { field: "estimate", direction: "asc" },
            ],
            limit: 50,
            offset: 0,
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."id" AS "id",
          "t0_tasks"."code" AS "code",
          "t0_tasks"."estimate" AS "estimate",
          "t0_tasks"."capacity" AS "capacity",
          "t1_task_stats_view"."total_points_done" AS "stats.totalPointsDone",
          "t1_task_stats_view"."total_effort" AS "stats.totalEffort"
        FROM
          "tasks" AS "t0_tasks"
          LEFT JOIN "task_stats_view" AS "t1_task_stats_view" ON "t0_tasks"."id" = "t1_task_stats_view"."task_id"
        WHERE
          (
            "t0_tasks"."is_published" = $1
            AND "t0_tasks"."deleted_at" IS NULL
            AND (
              "t1_task_stats_view"."total_points_done" >= $2
              OR "t1_task_stats_view"."total_effort" >= $3
            )
            AND "t0_tasks"."estimate" >= $4
            AND "t0_tasks"."estimate" <= $5
          )
        ORDER BY
          "t1_task_stats_view"."total_effort" DESC,
          "t0_tasks"."estimate" ASC
        LIMIT
          $6
        OFFSET
          $7
        -- Params: [true,100,10000,10,1000,50,0]"
      `);
    });

    it("should generate deeply nested OR/AND with view fields", () => {
      expect(
        toSqlString(
          usersWithSummaryQuery.getSql({
            select: ["id", "email", "name", "role"],
            where: {
              _or: [
                {
                  _and: [{ role: { _eq: "lead" } }, { summary: { totalLogged: { _gte: 10000 } } }],
                },
                {
                  _and: [
                    { role: { _eq: "regular" } },
                    {
                      _or: [
                        { summary: { totalSprints: { _gte: 50 } } },
                        {
                          _and: [
                            { summary: { avgSprintValue: { _gte: 200 } } },
                            { isActive: { _eq: true } },
                          ],
                        },
                      ],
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
          "t0_users"."id" AS "id",
          "t0_users"."email" AS "email",
          "t0_users"."name" AS "name",
          "t0_users"."role" AS "role"
        FROM
          "users" AS "t0_users"
          LEFT JOIN "user_sprint_summary_view" AS "t1_user_sprint_summary_view" ON "t0_users"."id" = "t1_user_sprint_summary_view"."user_id"
        WHERE
          (
            (
              "t0_users"."role" = $1
              AND "t1_user_sprint_summary_view"."total_logged" >= $2
            )
            OR (
              "t0_users"."role" = $3
              AND (
                "t1_user_sprint_summary_view"."total_sprints" >= $4
                OR (
                  "t1_user_sprint_summary_view"."avg_sprint_value" >= $5
                  AND "t0_users"."is_active" = $6
                )
              )
            )
          )
        LIMIT
          $7
        OFFSET
          $8
        -- Params: ["lead",10000,"regular",50,200,true,100,0]"
      `);
    });

    it("should NOT add JOIN when only base view fields are used", () => {
      expect(
        toSqlString(
          publishedWithSectionStatsQuery.getSql({
            select: ["id", "code", "estimate", "estimateRange"],
            where: {
              estimateRange: { _eq: "large" },
            },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_published_tasks_view"."id" AS "id",
          "t0_published_tasks_view"."code" AS "code",
          "t0_published_tasks_view"."estimate" AS "estimate",
          "t0_published_tasks_view"."estimate_range" AS "estimateRange"
        FROM
          "published_tasks_view" AS "t0_published_tasks_view"
        WHERE
          "t0_published_tasks_view"."estimate_range" = $1
        LIMIT
          $2
        OFFSET
          $3
        -- Params: ["large",20,0]"
      `);
    });
  });

  describe("View Configuration", () => {
    it("should respect maxLimit on view query", () => {
      const limitedViewQuery = activeUsersViewQuery.maxLimit(10);

      expect(
        toSqlString(
          limitedViewQuery.getSql({
            select: ["id", "email"],
            limit: 10,
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_active_users_view"."id" AS "id",
          "t0_active_users_view"."email" AS "email"
        FROM
          "active_users_view" AS "t0_active_users_view"
        LIMIT
          $1
        OFFSET
          $2
        -- Params: [10,0]"
      `);
    });

    it("should throw when limit exceeds maxLimit on view query", () => {
      const limitedViewQuery = activeUsersViewQuery.maxLimit(10);

      expect(() =>
        limitedViewQuery.getSql({
          select: ["id", "email"],
          limit: 100,
        }),
      ).toThrow("Requested limit 100 exceeds maximum allowed limit 10");
    });

    it("should apply defaultOrder on view query", () => {
      const orderedViewQuery = taskStatsViewQuery.defaultOrder({
        field: "totalEffort",
        direction: "desc",
      });

      expect(
        toSqlString(
          orderedViewQuery.getSql({
            select: ["taskId", "totalEffort"],
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_task_stats_view"."task_id" AS "taskId",
          "t0_task_stats_view"."total_effort" AS "totalEffort"
        FROM
          "task_stats_view" AS "t0_task_stats_view"
        ORDER BY
          "t0_task_stats_view"."total_effort" DESC
        LIMIT
          $1
        OFFSET
          $2
        -- Params: [20,0]"
      `);
    });

    it("should apply where on view query", () => {
      expect(
        toSqlString(
          sectionStatsViewQuery.getSql({
            select: ["sectionId", "taskCount"],
            where: { taskCount: { _gte: 1 } },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_section_stats_view"."section_id" AS "sectionId",
          "t0_section_stats_view"."task_count" AS "taskCount"
        FROM
          "section_stats_view" AS "t0_section_stats_view"
        WHERE
          "t0_section_stats_view"."task_count" >= $1
        LIMIT
          $2
        OFFSET
          $3
        -- Params: [1,20,0]"
      `);
    });
  });

  describe("Edge Cases", () => {
    it("should handle empty WHERE on view", () => {
      expect(
        toSqlString(
          activeUsersViewQuery.getSql({
            select: ["id", "email"],
            where: {},
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_active_users_view"."id" AS "id",
          "t0_active_users_view"."email" AS "email"
        FROM
          "active_users_view" AS "t0_active_users_view"
        LIMIT
          $1
        OFFSET
          $2
        -- Params: [20,0]"
      `);
    });

    it("should handle undefined values in WHERE on view", () => {
      expect(
        toSqlString(
          activeUsersViewQuery.getSql({
            select: ["id", "email", "role"],
            where: { role: undefined, email: { _containsi: "test" } },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_active_users_view"."id" AS "id",
          "t0_active_users_view"."email" AS "email",
          "t0_active_users_view"."role" AS "role"
        FROM
          "active_users_view" AS "t0_active_users_view"
        WHERE
          "t0_active_users_view"."email" ILIKE $1
        LIMIT
          $2
        OFFSET
          $3
        -- Params: ["%test%",20,0]"
      `);
    });

    it("should handle large IN clause on view field", () => {
      const roles = Array.from({ length: 10 }, (_, i) => `role_${i}`);

      expect(
        toSqlString(
          activeUsersViewQuery.getSql({
            select: ["id", "email", "role"],
            where: { role: { _in: roles } },
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_active_users_view"."id" AS "id",
          "t0_active_users_view"."email" AS "email",
          "t0_active_users_view"."role" AS "role"
        FROM
          "active_users_view" AS "t0_active_users_view"
        WHERE
          "t0_active_users_view"."role" IN ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        LIMIT
          $11
        OFFSET
          $12
        -- Params: ["role_0","role_1","role_2","role_3","role_4","role_5","role_6","role_7","role_8","role_9",20,0]"
      `);
    });

    it("should handle multiple aggregated fields in ORDER", () => {
      expect(
        toSqlString(
          sectionStatsViewQuery.getSql({
            select: ["sectionId", "taskCount", "avgEstimate", "totalCapacity"],
            order: [
              { field: "taskCount", direction: "desc" },
              { field: "avgEstimate", direction: "desc" },
              { field: "totalCapacity", direction: "asc" },
            ],
          }),
        ),
      ).toMatchInlineSnapshot(`
        "SELECT
          "t0_section_stats_view"."section_id" AS "sectionId",
          "t0_section_stats_view"."task_count" AS "taskCount",
          "t0_section_stats_view"."avg_estimate" AS "avgEstimate",
          "t0_section_stats_view"."total_capacity" AS "totalCapacity"
        FROM
          "section_stats_view" AS "t0_section_stats_view"
        ORDER BY
          "t0_section_stats_view"."task_count" DESC,
          "t0_section_stats_view"."avg_estimate" DESC,
          "t0_section_stats_view"."total_capacity" ASC
        LIMIT
          $1
        OFFSET
          $2
        -- Params: [20,0]"
      `);
    });
  });
});
