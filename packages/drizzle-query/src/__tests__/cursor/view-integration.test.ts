import { describe, it, expect, beforeEach } from "vitest";
import "../test/setup.js";
import { getDb, tasks, translations, tasksView, clearTables } from "../test/setup.js";
import { createRelayBuilder } from "../../cursor/relay-builder.js";
import { createSchema } from "../../schema.js";
import { decode } from "../../cursor/cursor.js";

// ============ Test Schemas ============

// Basic view schema
const tasksViewSchema = createSchema({
  table: tasksView,
  tableName: "tasks_view",
  fields: {
    id: { column: "id" },
    handle: { column: "handle" },
    estimate: { column: "estimate" },
    deletedAt: { column: "deleted_at" },
    displayHandle: { column: "display_handle" },
    estimateRange: { column: "estimate_range" },
  },
});

// Translations schema for joins
const translationsSchema = createSchema({
  table: translations,
  tableName: "translations",
  fields: {
    id: { column: "id" },
    entityId: { column: "entity_id" },
    field: { column: "field" },
    value: { column: "value" },
    searchValue: { column: "search_value" },
  },
});

// View with translation join (View -> Table)
const tasksViewWithTranslationSchema = createSchema({
  table: tasksView,
  tableName: "tasks_view",
  fields: {
    id: { column: "id" },
    handle: { column: "handle" },
    estimate: { column: "estimate" },
    displayHandle: { column: "display_handle" },
    estimateRange: { column: "estimate_range" },
    translation: {
      column: "id",
      join: {
        schema: () => translationsSchema,
        column: "entityId",
      },
    },
  },
});

// ============ Helper Functions ============

function createViewQb() {
  return createRelayBuilder(tasksViewSchema, {
    cursorType: "task",
    tieBreaker: "id",
  });
}

function createViewWithTranslationQb() {
  return createRelayBuilder(tasksViewWithTranslationSchema, {
    cursorType: "task",
    tieBreaker: "id",
  });
}

// ============ Integration Tests ============

describe("View Pagination Integration Tests", () => {
  beforeEach(async () => {
    await clearTables();
  });

  describe("Basic View Pagination", () => {
    it("should paginate through view with computed fields", async () => {
      const db = getDb();

      // Insert tasks (view filters out deleted)
      await db.insert(tasks).values([
        { handle: "task-a", estimate: 50 }, // small
        { handle: "task-b", estimate: 150 }, // medium
        { handle: "task-c", estimate: 600 }, // large
        { handle: "task-d", estimate: 80 }, // small
        { handle: "deleted", estimate: 200, deletedAt: new Date() }, // should be filtered by view
      ]);

      const qb = createViewQb();

      // First page sorted by estimate ASC
      const page1 = await qb.query(db as never, {
        first: 2,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate", "estimateRange"],
      });

      expect(page1.edges).toHaveLength(2);
      expect(page1.edges[0].node.estimate).toBe(50);
      expect(page1.edges[0].node.estimateRange).toBe("small");
      expect(page1.edges[1].node.estimate).toBe(80);
      expect(page1.edges[1].node.estimateRange).toBe("small");
      expect(page1.pageInfo.hasNextPage).toBe(true);

      // Second page
      const page2 = await qb.query(db as never, {
        first: 2,
        after: page1.pageInfo.endCursor!,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate", "estimateRange"],
      });

      expect(page2.edges).toHaveLength(2);
      expect(page2.edges[0].node.estimate).toBe(150);
      expect(page2.edges[0].node.estimateRange).toBe("medium");
      expect(page2.edges[1].node.estimate).toBe(600);
      expect(page2.edges[1].node.estimateRange).toBe("large");
      expect(page2.pageInfo.hasNextPage).toBe(false);
    });

    it("should handle sorting by computed view field", async () => {
      const db = getDb();

      await db.insert(tasks).values([
        { handle: "apple", estimate: 100 },
        { handle: "banana", estimate: 200 },
        { handle: "cherry", estimate: 50 },
      ]);

      const qb = createViewQb();

      // Sort by displayHandle (computed UPPER(handle))
      const result = await qb.query(db as never, {
        first: 10,
        orderBy: [{ field: "displayHandle", direction: "asc" }],
        select: ["id", "handle", "displayHandle"],
      });

      expect(result.edges.map((e) => e.node.displayHandle)).toEqual(["APPLE", "BANANA", "CHERRY"]);
    });

    it("should filter by computed view field", async () => {
      const db = getDb();

      await db.insert(tasks).values([
        { handle: "compact", estimate: 50 },
        { handle: "medium", estimate: 200 },
        { handle: "extensive", estimate: 1000 },
      ]);

      const qb = createViewQb();

      const result = await qb.query(db as never, {
        first: 10,
        where: { estimateRange: { _eq: "medium" } },
        select: ["id", "handle", "estimateRange"],
      });

      expect(result.edges).toHaveLength(1);
      expect(result.edges[0].node.handle).toBe("medium");
      expect(result.edges[0].node.estimateRange).toBe("medium");
    });
  });

  describe("View with Nested Field Pagination", () => {
    it("should paginate view with joined table (View -> Table)", async () => {
      const db = getDb();

      // Insert tasks
      const [p1] = await db.insert(tasks).values({ handle: "portal", estimate: 999 }).returning();
      const [p2] = await db.insert(tasks).values({ handle: "layout", estimate: 1999 }).returning();
      const [p3] = await db.insert(tasks).values({ handle: "toolbar", estimate: 599 }).returning();

      // Insert translations
      await db.insert(translations).values([
        { entityId: p1.id, field: "title", value: "Smartportal Pro" },
        { entityId: p2.id, field: "title", value: "Global Layout" },
        { entityId: p3.id, field: "title", value: "Toolbar Mini" },
      ]);

      const qb = createViewWithTranslationQb();

      // First page
      const page1 = await qb.query(db as never, {
        first: 2,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate", "estimateRange", "translation.value"],
      });

      expect(page1.edges).toHaveLength(2);
      expect(page1.edges[0].node.handle).toBe("toolbar");
      expect(page1.edges[0].node["translation.value"]).toBe("Toolbar Mini");
      expect(page1.edges[1].node.handle).toBe("portal");
      expect(page1.edges[1].node["translation.value"]).toBe("Smartportal Pro");

      // Second page
      const page2 = await qb.query(db as never, {
        first: 2,
        after: page1.pageInfo.endCursor!,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate", "translation.value"],
      });

      expect(page2.edges).toHaveLength(1);
      expect(page2.edges[0].node.handle).toBe("layout");
      expect(page2.edges[0].node["translation.value"]).toBe("Global Layout");
    });

    it("should sort by nested joined field from view", async () => {
      const db = getDb();

      // Insert tasks
      const [p1] = await db.insert(tasks).values({ handle: "zportal", estimate: 100 }).returning();
      const [p2] = await db.insert(tasks).values({ handle: "alayout", estimate: 200 }).returning();
      const [p3] = await db.insert(tasks).values({ handle: "mtoolbar", estimate: 150 }).returning();

      // Insert translations with different sort values
      await db.insert(translations).values([
        { entityId: p1.id, field: "title", value: "Zebra Portal" },
        { entityId: p2.id, field: "title", value: "Alpha Layout" },
        { entityId: p3.id, field: "title", value: "Meta Toolbar" },
      ]);

      const qb = createViewWithTranslationQb();

      // Sort by nested translation.value
      const result = await qb.query(db as never, {
        first: 10,
        orderBy: [{ field: "translation.value", direction: "asc" }],
        select: ["id", "handle", "translation.value"],
      });

      expect(result.edges.map((e) => e.node["translation.value"])).toEqual([
        "Alpha Layout",
        "Meta Toolbar",
        "Zebra Portal",
      ]);
    });

    it("should filter by nested joined field from view", async () => {
      const db = getDb();

      // Insert tasks
      const [p1] = await db.insert(tasks).values({ handle: "portal-1", estimate: 100 }).returning();
      const [p2] = await db.insert(tasks).values({ handle: "portal-2", estimate: 200 }).returning();
      const [p3] = await db.insert(tasks).values({ handle: "layout", estimate: 1000 }).returning();

      // Insert translations
      await db.insert(translations).values([
        {
          entityId: p1.id,
          field: "title",
          value: "Ingest Mini",
          searchValue: "audit portal mobile",
        },
        {
          entityId: p2.id,
          field: "title",
          value: "Analytics Portal",
          searchValue: "analytics portal mobile",
        },
        { entityId: p3.id, field: "title", value: "Metrics", searchValue: "audit layout computer" },
      ]);

      const qb = createViewWithTranslationQb();

      // Filter by nested translation.searchValue
      const result = await qb.query(db as never, {
        first: 10,
        where: { translation: { searchValue: { _containsi: "portal" } } },
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "translation.value"],
      });

      expect(result.edges).toHaveLength(2);
      expect(result.edges.map((e) => e.node.handle)).toEqual(["portal-1", "portal-2"]);
    });
  });

  describe("Cursor Structure with Nested Fields", () => {
    it("should build cursor with nested sort field from view", async () => {
      const db = getDb();

      // Insert task
      const [p1] = await db
        .insert(tasks)
        .values({ handle: "test-task", estimate: 500 })
        .returning();

      // Insert translation
      await db.insert(translations).values({
        entityId: p1.id,
        field: "title",
        value: "Test Task Title",
      });

      const qb = createViewWithTranslationQb();

      const result = await qb.query(db as never, {
        first: 1,
        orderBy: [{ field: "translation.value", direction: "desc" }],
        select: ["id", "handle", "translation.value"],
      });

      expect(result.edges).toHaveLength(1);
      const cursor = result.edges[0].cursor;
      const decoded = decode(cursor);

      expect(decoded.type).toBe("task");
      expect(decoded.seek).toHaveLength(2); // translation.value + id (tieBreaker)
      expect(decoded.seek[0].field).toBe("translation.value");
      expect(decoded.seek[0].value).toBe("Test Task Title");
      expect(decoded.seek[0].direction).toBe("desc");
      expect(decoded.seek[1].field).toBe("id"); // tieBreaker
    });

    it("should paginate correctly using cursor with nested field", async () => {
      const db = getDb();

      // Insert tasks
      const [p1] = await db.insert(tasks).values({ handle: "tsk-1", estimate: 100 }).returning();
      const [p2] = await db.insert(tasks).values({ handle: "tsk-2", estimate: 200 }).returning();
      const [p3] = await db.insert(tasks).values({ handle: "tsk-3", estimate: 300 }).returning();

      // Insert translations with specific ordering
      await db.insert(translations).values([
        { entityId: p1.id, field: "title", value: "Alpha" },
        { entityId: p2.id, field: "title", value: "Beta" },
        { entityId: p3.id, field: "title", value: "Gamma" },
      ]);

      const qb = createViewWithTranslationQb();

      // First page sorted by translation.value
      const page1 = await qb.query(db as never, {
        first: 2,
        orderBy: [{ field: "translation.value", direction: "asc" }],
        select: ["id", "handle", "translation.value"],
      });

      expect(page1.edges.map((e) => e.node["translation.value"])).toEqual(["Alpha", "Beta"]);

      // Second page using cursor
      const page2 = await qb.query(db as never, {
        first: 2,
        after: page1.pageInfo.endCursor!,
        orderBy: [{ field: "translation.value", direction: "asc" }],
        select: ["id", "handle", "translation.value"],
      });

      expect(page2.edges).toHaveLength(1);
      expect(page2.edges[0].node["translation.value"]).toBe("Gamma");
      expect(page2.pageInfo.hasNextPage).toBe(false);
    });

    it("should handle multi-field sort with nested fields from view", async () => {
      const db = getDb();

      // Insert tasks with same estimate
      const [p1] = await db.insert(tasks).values({ handle: "tsk-1", estimate: 100 }).returning();
      const [p2] = await db.insert(tasks).values({ handle: "tsk-2", estimate: 100 }).returning();
      const [p3] = await db.insert(tasks).values({ handle: "tsk-3", estimate: 100 }).returning();

      // Insert translations
      await db.insert(translations).values([
        { entityId: p1.id, field: "title", value: "Zebra" },
        { entityId: p2.id, field: "title", value: "Alpha" },
        { entityId: p3.id, field: "title", value: "Mango" },
      ]);

      const qb = createViewWithTranslationQb();

      // Sort by estimate ASC, then translation.value ASC
      const page1 = await qb.query(db as never, {
        first: 2,
        orderBy: [
          { field: "estimate", direction: "asc" },
          { field: "translation.value", direction: "asc" },
        ],
        select: ["id", "handle", "estimate", "translation.value"],
      });

      // All have same estimate, so sorted by translation.value
      expect(page1.edges.map((e) => e.node["translation.value"])).toEqual(["Alpha", "Mango"]);

      // Cursor should have both sort fields
      const decoded = decode(page1.edges[1].cursor);
      expect(decoded.seek).toHaveLength(3); // estimate + translation.value + id
      expect(decoded.seek[0].field).toBe("estimate");
      expect(decoded.seek[1].field).toBe("translation.value");
      expect(decoded.seek[1].value).toBe("Mango");

      // Continue pagination
      const page2 = await qb.query(db as never, {
        first: 2,
        after: page1.pageInfo.endCursor!,
        orderBy: [
          { field: "estimate", direction: "asc" },
          { field: "translation.value", direction: "asc" },
        ],
        select: ["id", "handle", "estimate", "translation.value"],
      });

      expect(page2.edges).toHaveLength(1);
      expect(page2.edges[0].node["translation.value"]).toBe("Zebra");
    });
  });

  describe("Backward Pagination with Views", () => {
    it("should paginate backward through view with nested fields", async () => {
      const db = getDb();

      // Insert tasks
      const [p1] = await db.insert(tasks).values({ handle: "tsk-1", estimate: 100 }).returning();
      const [p2] = await db.insert(tasks).values({ handle: "tsk-2", estimate: 200 }).returning();
      const [p3] = await db.insert(tasks).values({ handle: "tsk-3", estimate: 300 }).returning();
      const [p4] = await db.insert(tasks).values({ handle: "tsk-4", estimate: 400 }).returning();

      // Insert translations
      await db.insert(translations).values([
        { entityId: p1.id, field: "title", value: "First" },
        { entityId: p2.id, field: "title", value: "Second" },
        { entityId: p3.id, field: "title", value: "Third" },
        { entityId: p4.id, field: "title", value: "Fourth" },
      ]);

      const qb = createViewWithTranslationQb();

      // Get all items first to establish context
      const all = await qb.query(db as never, {
        first: 10,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate", "translation.value"],
      });

      expect(all.edges.map((e) => e.node["translation.value"])).toEqual([
        "First",
        "Second",
        "Third",
        "Fourth",
      ]);

      // Get last 2 items
      const lastPage = await qb.query(db as never, {
        last: 2,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate", "translation.value"],
      });

      expect(lastPage.edges.map((e) => e.node["translation.value"])).toEqual(["Third", "Fourth"]);
      expect(lastPage.pageInfo.hasPreviousPage).toBe(true);

      // Go backward using before cursor
      const prevPage = await qb.query(db as never, {
        last: 2,
        before: lastPage.pageInfo.startCursor!,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate", "translation.value"],
      });

      expect(prevPage.edges.map((e) => e.node["translation.value"])).toEqual(["First", "Second"]);
      expect(prevPage.pageInfo.hasPreviousPage).toBe(false);
    });
  });

  describe("Edge Cases", () => {
    it("should handle null nested values in cursor", async () => {
      const db = getDb();

      // Insert tasks - one without translation
      const [p1] = await db
        .insert(tasks)
        .values({ handle: "with-translation", estimate: 100 })
        .returning();

      await db.insert(tasks).values({ handle: "without-translation", estimate: 200 });

      await db.insert(translations).values({
        entityId: p1.id,
        field: "title",
        value: "Has Translation",
      });

      const qb = createViewWithTranslationQb();

      // Sort by estimate (not nested field) - should work with null nested values
      const result = await qb.query(db as never, {
        first: 10,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate", "translation.value"],
      });

      expect(result.edges).toHaveLength(2);
      expect(result.edges[0].node["translation.value"]).toBe("Has Translation");
      expect(result.edges[1].node["translation.value"]).toBeNull();
    });

    it("should handle empty result set from view", async () => {
      const db = getDb();

      // Insert only deleted tasks (view filters them out)
      await db.insert(tasks).values([
        { handle: "deleted-1", estimate: 100, deletedAt: new Date() },
        { handle: "deleted-2", estimate: 200, deletedAt: new Date() },
      ]);

      const qb = createViewQb();

      const result = await qb.query(db as never, {
        first: 10,
        select: ["id", "handle"],
      });

      expect(result.edges).toHaveLength(0);
      expect(result.pageInfo.startCursor).toBeNull();
      expect(result.pageInfo.endCursor).toBeNull();
    });

    it("should respect filters combined with view filters", async () => {
      const db = getDb();

      await db.insert(tasks).values([
        { handle: "compact-active", estimate: 50 },
        { handle: "extensive-active", estimate: 1000 },
        { handle: "compact-deleted", estimate: 30, deletedAt: new Date() },
      ]);

      const qb = createViewQb();

      // View already filters deleted, add additional filter for large
      const result = await qb.query(db as never, {
        first: 10,
        where: { estimateRange: { _eq: "large" } },
        select: ["id", "handle", "estimateRange"],
      });

      expect(result.edges).toHaveLength(1);
      expect(result.edges[0].node.handle).toBe("extensive-active");
    });
  });
});
