/**
 * Type inference tests - compile-time validation
 * These tests verify that types are correctly inferred from schemas
 */
import { describe, it, expectTypeOf } from "vitest";
import { sql } from "drizzle-orm";
import { pgTable, pgView, text, uuid, integer, numeric } from "drizzle-orm/pg-core";
import { createQuery, field } from "../index.js";
import type { ResolvePathType, InferSelectResultFlat } from "../types.js";

// Test tables
const users = pgTable("users", {
  id: uuid("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  age: integer("age"),
});

const sprints = pgTable("sprints", {
  id: uuid("id").primaryKey(),
  userId: uuid("user_id").notNull(),
  status: text("status").notNull(),
  total: integer("total"),
});

const sprintItems = pgTable("sprint_items", {
  id: uuid("id").primaryKey(),
  sprintId: uuid("sprint_id").notNull(),
  taskName: text("task_name").notNull(),
  points: integer("points").notNull(),
});

// Create queries using fluent API
const userQuery = createQuery(users, {
  id: field(users.id),
  name: field(users.name),
  email: field(users.email),
  age: field(users.age),
});

const sprintItemQuery = createQuery(sprintItems, {
  id: field(sprintItems.id),
  taskName: field(sprintItems.taskName),
  points: field(sprintItems.points),
});

const sprintQuery = createQuery(sprints, {
  id: field(sprints.id),
  status: field(sprints.status),
  total: field(sprints.total),
  items: field(sprints.id).leftJoin(sprintItemQuery, sprintItems.sprintId),
});

describe("Type Inference", () => {
  describe("InferFieldTypes", () => {
    it("should infer types from table columns", () => {
      type UserTypes = (typeof userQuery)["__types"];

      // Basic field types
      expectTypeOf<UserTypes["id"]>().toEqualTypeOf<string>();
      expectTypeOf<UserTypes["name"]>().toEqualTypeOf<string>();
      expectTypeOf<UserTypes["email"]>().toEqualTypeOf<string>();
      expectTypeOf<UserTypes["age"]>().toEqualTypeOf<number | null>();
    });

    it("should infer nested types from joins", () => {
      type OrderTypes = (typeof sprintQuery)["__types"];

      // Root fields
      expectTypeOf<OrderTypes["id"]>().toEqualTypeOf<string>();
      expectTypeOf<OrderTypes["status"]>().toEqualTypeOf<string>();
      expectTypeOf<OrderTypes["total"]>().toEqualTypeOf<number | null>();
    });

    it("should use field key as result key (like Drizzle)", () => {
      // Table with snake_case columns
      const sections = pgTable("sections", {
        id: uuid("id").primaryKey(),
        parent_id: uuid("parent_id"),
        is_visible: integer("is_visible"),
      });

      // Query with camelCase keys mapping to snake_case columns
      const sectionQuery = createQuery(sections, {
        id: field(sections.id),
        parentId: field(sections.parent_id),
        isVisible: field(sections.is_visible),
      });

      type CatTypes = (typeof sectionQuery)["__types"];

      // Keys should be the field key (not column name)
      expectTypeOf<CatTypes["id"]>().toEqualTypeOf<string>();
      expectTypeOf<CatTypes["parentId"]>().toEqualTypeOf<string | null>();
      expectTypeOf<CatTypes["isVisible"]>().toEqualTypeOf<number | null>();
    });
  });

  describe("ResolvePathType", () => {
    it("should resolve simple paths", () => {
      type UserTypes = (typeof userQuery)["__types"];

      type IdType = ResolvePathType<UserTypes, "id">;
      type NameType = ResolvePathType<UserTypes, "name">;
      type AgeType = ResolvePathType<UserTypes, "age">;

      expectTypeOf<IdType>().toEqualTypeOf<string>();
      expectTypeOf<NameType>().toEqualTypeOf<string>();
      expectTypeOf<AgeType>().toEqualTypeOf<number | null>();
    });
  });

  describe("InferSelectResultFlat", () => {
    it("should create result type from select paths", () => {
      type UserTypes = (typeof userQuery)["__types"];
      type SelectPaths = readonly ["id", "name"];

      type Result = InferSelectResultFlat<UserTypes, SelectPaths>;

      expectTypeOf<Result>().toEqualTypeOf<{
        id: string;
        name: string;
      }>();
    });
  });

  describe("FluentQueryBuilder.execute()", () => {
    it("should return typed results", () => {
      // execute() returns full Types
      type ExecuteResult = Awaited<ReturnType<typeof userQuery.execute>>;
      type SingleResult = ExecuteResult[number];

      expectTypeOf<SingleResult["id"]>().toEqualTypeOf<string>();
      expectTypeOf<SingleResult["name"]>().toEqualTypeOf<string>();
      expectTypeOf<SingleResult["age"]>().toEqualTypeOf<number | null>();
    });
  });
});

// ============ VIEW TYPE TESTS ============

// Test view with computed fields
const tasks = pgTable("tasks", {
  id: uuid("id").primaryKey(),
  code: text("code").notNull(),
  estimate: numeric("estimate", { precision: 10, scale: 2 }),
  capacity: integer("capacity"),
});

const tasksView = pgView("tasks_view").as((qb) =>
  qb
    .select({
      id: tasks.id,
      code: tasks.code,
      estimate: tasks.estimate,
      capacity: tasks.capacity,
      displayName: sql<string>`UPPER(${tasks.code})`.as("display_name"),
      estimateRange: sql<string>`
        CASE
          WHEN ${tasks.estimate} < 100 THEN 'small'
          WHEN ${tasks.estimate} < 500 THEN 'medium'
          ELSE 'large'
        END
      `.as("estimate_range"),
    })
    .from(tasks),
);

// View query with auto-extracted fields
const tasksViewQuery = createQuery(tasksView);

// View query with explicit fields
const tasksViewExplicitQuery = createQuery(tasksView, {
  id: field(tasksView.id),
  code: field(tasksView.code),
  estimate: field(tasksView.estimate),
  capacity: field(tasksView.capacity),
  displayName: field(tasksView.displayName),
  estimateRange: field(tasksView.estimateRange),
});

// Translations for joins
const translations = pgTable("translations", {
  id: uuid("id").primaryKey(),
  entityId: uuid("entity_id").notNull(),
  value: text("value"),
});

const translationsQuery = createQuery(translations, {
  id: field(translations.id),
  entityId: field(translations.entityId),
  value: field(translations.value),
});

// View with join
const tasksViewWithJoinQuery = createQuery(tasksView, {
  id: field(tasksView.id),
  code: field(tasksView.code),
  estimateRange: field(tasksView.estimateRange),
  translation: field(tasksView.id).leftJoin(translationsQuery, translations.entityId),
});

describe("View Type Inference", () => {
  describe("Auto-extracted view fields", () => {
    it("should infer types from view columns", () => {
      type ViewTypes = (typeof tasksViewQuery)["__types"];

      expectTypeOf<ViewTypes["id"]>().toEqualTypeOf<string>();
      expectTypeOf<ViewTypes["code"]>().toEqualTypeOf<string>();
      expectTypeOf<ViewTypes["estimate"]>().toEqualTypeOf<string | null>(); // numeric is string
      expectTypeOf<ViewTypes["capacity"]>().toEqualTypeOf<number | null>();
    });

    it("should infer types from computed/aliased view fields", () => {
      type ViewTypes = (typeof tasksViewQuery)["__types"];

      // Computed fields should have correct types
      expectTypeOf<ViewTypes["displayName"]>().toEqualTypeOf<string>();
      expectTypeOf<ViewTypes["estimateRange"]>().toEqualTypeOf<string>();
    });
  });

  describe("Explicit view fields", () => {
    it("should infer types from explicit field definitions", () => {
      type ViewTypes = (typeof tasksViewExplicitQuery)["__types"];

      expectTypeOf<ViewTypes["id"]>().toEqualTypeOf<string>();
      expectTypeOf<ViewTypes["code"]>().toEqualTypeOf<string>();
      expectTypeOf<ViewTypes["displayName"]>().toEqualTypeOf<string>();
      expectTypeOf<ViewTypes["estimateRange"]>().toEqualTypeOf<string>();
    });
  });

  describe("View with joins", () => {
    it("should infer types from view fields and joined table fields", () => {
      type ViewTypes = (typeof tasksViewWithJoinQuery)["__types"];

      // Base view fields
      expectTypeOf<ViewTypes["id"]>().toEqualTypeOf<string>();
      expectTypeOf<ViewTypes["code"]>().toEqualTypeOf<string>();
      expectTypeOf<ViewTypes["estimateRange"]>().toEqualTypeOf<string>();
    });
  });

  describe("ResolvePathType with views", () => {
    it("should resolve simple paths from view", () => {
      type ViewTypes = (typeof tasksViewQuery)["__types"];

      type IdType = ResolvePathType<ViewTypes, "id">;
      type CodeType = ResolvePathType<ViewTypes, "code">;
      type DisplayNameType = ResolvePathType<ViewTypes, "displayName">;

      expectTypeOf<IdType>().toEqualTypeOf<string>();
      expectTypeOf<CodeType>().toEqualTypeOf<string>();
      expectTypeOf<DisplayNameType>().toEqualTypeOf<string>();
    });
  });

  describe("InferSelectResultFlat with views", () => {
    it("should create result type from view select paths", () => {
      type ViewTypes = (typeof tasksViewQuery)["__types"];
      type SelectPaths = readonly ["id", "code", "estimateRange"];

      type Result = InferSelectResultFlat<ViewTypes, SelectPaths>;

      expectTypeOf<Result>().toEqualTypeOf<{
        id: string;
        code: string;
        estimateRange: string;
      }>();
    });
  });

  describe("View execute() return types", () => {
    it("should return typed results from view query", () => {
      type ExecuteResult = Awaited<ReturnType<typeof tasksViewQuery.execute>>;
      type SingleResult = ExecuteResult[number];

      expectTypeOf<SingleResult["id"]>().toEqualTypeOf<string>();
      expectTypeOf<SingleResult["code"]>().toEqualTypeOf<string>();
      expectTypeOf<SingleResult["displayName"]>().toEqualTypeOf<string>();
      expectTypeOf<SingleResult["estimateRange"]>().toEqualTypeOf<string>();
    });

    it("should return typed results from view with joins", () => {
      type ExecuteResult = Awaited<ReturnType<typeof tasksViewWithJoinQuery.execute>>;
      type SingleResult = ExecuteResult[number];

      expectTypeOf<SingleResult["id"]>().toEqualTypeOf<string>();
      expectTypeOf<SingleResult["code"]>().toEqualTypeOf<string>();
      expectTypeOf<SingleResult["estimateRange"]>().toEqualTypeOf<string>();
    });
  });
});
