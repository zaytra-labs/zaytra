import { describe, it, expect, beforeEach } from "vitest";
import "../test/setup.js";
import { getDb, tasks, translations, clearTables } from "../test/setup.js";
import { createRelayBuilder } from "../../cursor/relay-builder.js";
import { createSchema } from "../../schema.js";
import { decode } from "../../cursor/cursor.js";

// ============ Test Schemas ============

const tasksSchema = createSchema({
  table: tasks,
  tableName: "tasks",
  fields: {
    id: { column: "id" },
    handle: { column: "handle" },
    estimate: { column: "estimate" },
    deletedAt: { column: "deleted_at" },
  },
});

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

const tasksWithTranslationsSchema = createSchema({
  table: tasks,
  tableName: "tasks",
  fields: {
    id: { column: "id" },
    handle: { column: "handle" },
    estimate: { column: "estimate" },
    deletedAt: { column: "deleted_at" },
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

function createTasksQb() {
  return createRelayBuilder(tasksSchema, {
    cursorType: "task",
    tieBreaker: "id",
  });
}

function createTasksWithJoinQb() {
  return createRelayBuilder(tasksWithTranslationsSchema, {
    cursorType: "task",
    tieBreaker: "id",
  });
}

// ============ Integration Tests ============

describe("Cursor Pagination Integration Tests", () => {
  beforeEach(async () => {
    await clearTables();
  });

  describe("Forward pagination (first/after)", () => {
    it("keeps the lookahead row at maxLimit in both directions", async () => {
      const db = getDb();
      await db.insert(tasks).values([
        { handle: "max-limit-1", estimate: 100 },
        { handle: "max-limit-2", estimate: 200 },
        { handle: "max-limit-3", estimate: 300 },
      ]);
      const qb = createRelayBuilder(tasksSchema, {
        cursorType: "task",
        tieBreaker: "id",
        queryConfig: { maxLimit: 2 },
      });
      const orderBy = [{ field: "estimate" as const, direction: "asc" as const }];
      const first = await qb.query(db as never, { first: 2, orderBy });
      expect(first.edges).toHaveLength(2);
      expect(first.pageInfo.hasNextPage).toBe(true);
      const rest = await qb.query(db as never, {
        first: 2,
        after: first.pageInfo.endCursor!,
        orderBy,
      });
      expect(rest.edges).toHaveLength(1);
      expect(rest.pageInfo.hasNextPage).toBe(false);
      const last = await qb.query(db as never, { last: 2, orderBy });
      expect(last.edges).toHaveLength(2);
      expect(last.pageInfo.hasPreviousPage).toBe(true);
      expect(() => qb.getSql({ first: 3 })).toThrow("exceeds maximum allowed limit 2");
    });

    it("should paginate through all tasks in order", async () => {
      const db = getDb();

      // Insert 5 tasks with sequential estimates for predictable ordering
      await db.insert(tasks).values([
        { handle: "task-1", estimate: 100 },
        { handle: "task-2", estimate: 200 },
        { handle: "task-3", estimate: 300 },
        { handle: "task-4", estimate: 400 },
        { handle: "task-5", estimate: 500 },
      ]);

      const qb = createTasksQb();

      // First page: get first 2 items ordered by estimate ASC
      const page1 = await qb.query(db as never, {
        first: 2,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate"],
      });

      expect(page1.edges).toHaveLength(2);
      expect(page1.edges[0].node.estimate).toBe(100);
      expect(page1.edges[1].node.estimate).toBe(200);
      expect(page1.pageInfo.hasNextPage).toBe(true);
      expect(page1.pageInfo.hasPreviousPage).toBe(false);
      expect(page1.pageInfo.startCursor).not.toBeNull();
      expect(page1.pageInfo.endCursor).not.toBeNull();

      // Second page: use endCursor from page1
      const page2 = await qb.query(db as never, {
        first: 2,
        after: page1.pageInfo.endCursor!,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate"],
      });

      expect(page2.edges).toHaveLength(2);
      expect(page2.edges[0].node.estimate).toBe(300);
      expect(page2.edges[1].node.estimate).toBe(400);
      expect(page2.pageInfo.hasNextPage).toBe(true);
      expect(page2.pageInfo.hasPreviousPage).toBe(true);

      // Third page: last item
      const page3 = await qb.query(db as never, {
        first: 2,
        after: page2.pageInfo.endCursor!,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate"],
      });

      expect(page3.edges).toHaveLength(1);
      expect(page3.edges[0].node.estimate).toBe(500);
      expect(page3.pageInfo.hasNextPage).toBe(false);
      expect(page3.pageInfo.hasPreviousPage).toBe(true);
    });

    it("should handle DESC order correctly", async () => {
      const db = getDb();

      await db.insert(tasks).values([
        { handle: "compact", estimate: 100 },
        { handle: "medium", estimate: 500 },
        { handle: "extensive", estimate: 1000 },
      ]);

      const qb = createTasksQb();

      // First page: DESC order
      const page1 = await qb.query(db as never, {
        first: 2,
        orderBy: [{ field: "estimate", direction: "desc" }],
        select: ["id", "handle", "estimate"],
      });

      expect(page1.edges).toHaveLength(2);
      expect(page1.edges[0].node.estimate).toBe(1000);
      expect(page1.edges[1].node.estimate).toBe(500);

      // Second page
      const page2 = await qb.query(db as never, {
        first: 2,
        after: page1.pageInfo.endCursor!,
        orderBy: [{ field: "estimate", direction: "desc" }],
        select: ["id", "handle", "estimate"],
      });

      expect(page2.edges).toHaveLength(1);
      expect(page2.edges[0].node.estimate).toBe(100);
      expect(page2.pageInfo.hasNextPage).toBe(false);
    });

    it("should handle single item per page", async () => {
      const db = getDb();

      await db.insert(tasks).values([
        { handle: "a", estimate: 1 },
        { handle: "b", estimate: 2 },
        { handle: "c", estimate: 3 },
      ]);

      const qb = createTasksQb();
      const allHandles: string[] = [];
      let cursor: string | undefined;

      // Iterate one by one
      for (let i = 0; i < 5; i++) {
        const result = await qb.query(db as never, {
          first: 1,
          after: cursor,
          orderBy: [{ field: "handle", direction: "asc" }],
          select: ["id", "handle"],
        });

        if (result.edges.length === 0) {
          break;
        }

        allHandles.push(result.edges[0].node.handle);
        cursor = result.pageInfo.endCursor ?? undefined;
      }

      expect(allHandles).toEqual(["a", "b", "c"]);
    });
  });

  describe("Backward pagination (last/before)", () => {
    it("should get last N items without cursor", async () => {
      const db = getDb();

      await db.insert(tasks).values([
        { handle: "task-1", estimate: 100 },
        { handle: "task-2", estimate: 200 },
        { handle: "task-3", estimate: 300 },
        { handle: "task-4", estimate: 400 },
        { handle: "task-5", estimate: 500 },
      ]);

      const qb = createTasksQb();

      // Get last 2 items (should be task-4 and task-5 when sorted by estimate ASC)
      const result = await qb.query(db as never, {
        last: 2,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate"],
      });

      expect(result.edges).toHaveLength(2);
      // Last 2 in ASC order: 400, 500
      expect(result.edges[0].node.estimate).toBe(400);
      expect(result.edges[1].node.estimate).toBe(500);
      expect(result.pageInfo.hasPreviousPage).toBe(true);
      expect(result.pageInfo.hasNextPage).toBe(false);
    });

    it("should paginate backward with before cursor", async () => {
      const db = getDb();

      await db.insert(tasks).values([
        { handle: "task-1", estimate: 100 },
        { handle: "task-2", estimate: 200 },
        { handle: "task-3", estimate: 300 },
        { handle: "task-4", estimate: 400 },
        { handle: "task-5", estimate: 500 },
      ]);

      const qb = createTasksQb();

      // First, get some pages forward to establish cursors
      const page1 = await qb.query(db as never, {
        first: 2,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate"],
      });

      expect(page1.edges[0].node.estimate).toBe(100);
      expect(page1.edges[1].node.estimate).toBe(200);

      const page2 = await qb.query(db as never, {
        first: 2,
        after: page1.pageInfo.endCursor!,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate"],
      });

      expect(page2.edges[0].node.estimate).toBe(300);
      expect(page2.edges[1].node.estimate).toBe(400);

      // Now go backward from start of page2 using before cursor
      const backPage = await qb.query(db as never, {
        last: 2,
        before: page2.pageInfo.startCursor!,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate"],
      });

      // Should get the 2 items before estimate=300
      expect(backPage.edges).toHaveLength(2);
      expect(backPage.edges[0].node.estimate).toBe(100);
      expect(backPage.edges[1].node.estimate).toBe(200);
      expect(backPage.pageInfo.hasNextPage).toBe(true); // there are items after
      expect(backPage.pageInfo.hasPreviousPage).toBe(false); // no items before
    });

    it("should handle DESC order with backward pagination", async () => {
      const db = getDb();

      await db.insert(tasks).values([
        { handle: "compact", estimate: 100 },
        { handle: "medium", estimate: 500 },
        { handle: "extensive", estimate: 1000 },
      ]);

      const qb = createTasksQb();

      // Get last 2 items in DESC order (should be 500, 100)
      const result = await qb.query(db as never, {
        last: 2,
        orderBy: [{ field: "estimate", direction: "desc" }],
        select: ["id", "handle", "estimate"],
      });

      expect(result.edges).toHaveLength(2);
      expect(result.edges[0].node.estimate).toBe(500);
      expect(result.edges[1].node.estimate).toBe(100);
      expect(result.pageInfo.hasPreviousPage).toBe(true);
    });
  });

  describe("Full navigation journey", () => {
    it("should navigate forward and backward through pages", async () => {
      const db = getDb();

      // Create 10 tasks
      const taskData = Array.from({ length: 10 }, (_, i) => ({
        handle: `task-${String(i + 1).padStart(2, "0")}`,
        estimate: (i + 1) * 100,
      }));
      await db.insert(tasks).values(taskData);

      const qb = createTasksQb();

      // Page 1: first 3 items (100, 200, 300)
      const page1 = await qb.query(db as never, {
        first: 3,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate"],
      });

      expect(page1.edges.map((e) => e.node.estimate)).toEqual([100, 200, 300]);
      expect(page1.pageInfo.hasNextPage).toBe(true);
      expect(page1.pageInfo.hasPreviousPage).toBe(false);

      // Page 2: next 3 items (400, 500, 600)
      const page2 = await qb.query(db as never, {
        first: 3,
        after: page1.pageInfo.endCursor!,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate"],
      });

      expect(page2.edges.map((e) => e.node.estimate)).toEqual([400, 500, 600]);
      expect(page2.pageInfo.hasNextPage).toBe(true);
      expect(page2.pageInfo.hasPreviousPage).toBe(true);

      // Go back: get 3 items before page2.startCursor
      const backToPage1 = await qb.query(db as never, {
        last: 3,
        before: page2.pageInfo.startCursor!,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate"],
      });

      expect(backToPage1.edges.map((e) => e.node.estimate)).toEqual([100, 200, 300]);
      expect(backToPage1.pageInfo.hasPreviousPage).toBe(false);
      expect(backToPage1.pageInfo.hasNextPage).toBe(true);

      // Continue forward to last page
      const page3 = await qb.query(db as never, {
        first: 3,
        after: page2.pageInfo.endCursor!,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate"],
      });

      expect(page3.edges.map((e) => e.node.estimate)).toEqual([700, 800, 900]);

      const page4 = await qb.query(db as never, {
        first: 3,
        after: page3.pageInfo.endCursor!,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate"],
      });

      expect(page4.edges.map((e) => e.node.estimate)).toEqual([1000]);
      expect(page4.pageInfo.hasNextPage).toBe(false);
    });

    it("should maintain consistency when paginating with same cursors", async () => {
      const db = getDb();

      await db.insert(tasks).values([
        { handle: "a", estimate: 100 },
        { handle: "b", estimate: 200 },
        { handle: "c", estimate: 300 },
      ]);

      const qb = createTasksQb();

      // Get all items first
      const all = await qb.query(db as never, {
        first: 10,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate"],
      });

      // Use cursor from first item to get items after it
      const afterFirst = await qb.query(db as never, {
        first: 10,
        after: all.edges[0].cursor,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate"],
      });

      expect(afterFirst.edges.map((e) => e.node.estimate)).toEqual([200, 300]);

      // Use cursor from second item
      const afterSecond = await qb.query(db as never, {
        first: 10,
        after: all.edges[1].cursor,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate"],
      });

      expect(afterSecond.edges.map((e) => e.node.estimate)).toEqual([300]);
    });
  });

  describe("Cursor with filters", () => {
    it("should respect where clause during pagination", async () => {
      const db = getDb();

      await db.insert(tasks).values([
        { handle: "active-1", estimate: 100 },
        { handle: "deleted-1", estimate: 200, deletedAt: new Date() },
        { handle: "active-2", estimate: 300 },
        { handle: "deleted-2", estimate: 400, deletedAt: new Date() },
        { handle: "active-3", estimate: 500 },
      ]);

      const qb = createTasksQb();

      // Get only active tasks (deletedAt is null)
      const page1 = await qb.query(db as never, {
        first: 2,
        where: { deletedAt: { _is: null } },
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate"],
      });

      expect(page1.edges).toHaveLength(2);
      expect(page1.edges[0].node.handle).toBe("active-1");
      expect(page1.edges[1].node.handle).toBe("active-2");

      // Continue pagination with same filter
      const page2 = await qb.query(db as never, {
        first: 2,
        after: page1.pageInfo.endCursor!,
        where: { deletedAt: { _is: null } },
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate"],
      });

      expect(page2.edges).toHaveLength(1);
      expect(page2.edges[0].node.handle).toBe("active-3");
    });

    it("should reject cursor when filters change", async () => {
      const db = getDb();

      await db.insert(tasks).values([
        { handle: "compact-1", estimate: 100 },
        { handle: "compact-2", estimate: 200 },
        { handle: "extensive-1", estimate: 1000 },
        { handle: "extensive-2", estimate: 2000 },
      ]);

      const qb = createTasksQb();

      // Get compact tasks with filters
      const compactPage = await qb.query(db as never, {
        first: 2,
        filters: { section: "compact" },
        where: { estimate: { _lt: 500 } },
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate"],
      });

      expect(compactPage.edges).toHaveLength(2);
      expect(compactPage.filtersChanged).toBe(false);

      // Use cursor from compact query but with different filters
      await expect(
        qb.query(db as never, {
          first: 2,
          after: compactPage.pageInfo.endCursor!,
          filters: { section: "extensive" },
          where: { estimate: { _gte: 500 } },
          orderBy: [{ field: "estimate", direction: "asc" }],
          select: ["id", "handle", "estimate"],
        }),
      ).rejects.toThrow("Cursor does not belong to this connection");
    });
  });

  describe("Multiple sort fields", () => {
    it("should handle multi-field sort correctly", async () => {
      const db = getDb();

      // Tasks with same estimate but different handles
      await db.insert(tasks).values([
        { handle: "z-task", estimate: 100 },
        { handle: "a-task", estimate: 100 },
        { handle: "m-task", estimate: 100 },
        { handle: "x-task", estimate: 200 },
        { handle: "b-task", estimate: 200 },
      ]);

      const qb = createTasksQb();

      // Sort by estimate ASC, then handle ASC
      const page1 = await qb.query(db as never, {
        first: 3,
        orderBy: [
          { field: "estimate", direction: "asc" },
          { field: "handle", direction: "asc" },
        ],
        select: ["id", "handle", "estimate"],
      });

      expect(page1.edges.map((e) => e.node.handle)).toEqual(["a-task", "m-task", "z-task"]);

      // Next page
      const page2 = await qb.query(db as never, {
        first: 3,
        after: page1.pageInfo.endCursor!,
        orderBy: [
          { field: "estimate", direction: "asc" },
          { field: "handle", direction: "asc" },
        ],
        select: ["id", "handle", "estimate"],
      });

      expect(page2.edges.map((e) => e.node.handle)).toEqual(["b-task", "x-task"]);
    });

    it("should handle mixed ASC/DESC sort", async () => {
      const db = getDb();

      await db.insert(tasks).values([
        { handle: "a", estimate: 100 },
        { handle: "b", estimate: 100 },
        { handle: "a", estimate: 200 },
        { handle: "b", estimate: 200 },
      ]);

      const qb = createTasksQb();

      // Sort by handle ASC, estimate DESC
      const result = await qb.query(db as never, {
        first: 10,
        orderBy: [
          { field: "handle", direction: "asc" },
          { field: "estimate", direction: "desc" },
        ],
        select: ["id", "handle", "estimate"],
      });

      // a tasks first (estimate DESC: 200, 100), then b tasks (estimate DESC: 200, 100)
      expect(result.edges.map((e) => ({ h: e.node.handle, p: e.node.estimate }))).toEqual([
        { h: "a", p: 200 },
        { h: "a", p: 100 },
        { h: "b", p: 200 },
        { h: "b", p: 100 },
      ]);
    });
  });

  describe("Edge cases", () => {
    it("should handle empty result set", async () => {
      const db = getDb();
      const qb = createTasksQb();

      const result = await qb.query(db as never, {
        first: 10,
        select: ["id", "handle"],
      });

      expect(result.edges).toHaveLength(0);
      expect(result.pageInfo.startCursor).toBeNull();
      expect(result.pageInfo.endCursor).toBeNull();
      expect(result.pageInfo.hasNextPage).toBe(false);
      expect(result.pageInfo.hasPreviousPage).toBe(false);
    });

    it("should handle single item", async () => {
      const db = getDb();

      await db.insert(tasks).values({ handle: "only-one", estimate: 100 });

      const qb = createTasksQb();

      const result = await qb.query(db as never, {
        first: 10,
        select: ["id", "handle"],
      });

      expect(result.edges).toHaveLength(1);
      expect(result.pageInfo.hasNextPage).toBe(false);
      expect(result.pageInfo.hasPreviousPage).toBe(false);
      expect(result.pageInfo.startCursor).toBe(result.pageInfo.endCursor);
    });

    it("should handle exact page size", async () => {
      const db = getDb();

      await db.insert(tasks).values([
        { handle: "a", estimate: 100 },
        { handle: "b", estimate: 200 },
        { handle: "c", estimate: 300 },
      ]);

      const qb = createTasksQb();

      // Request exactly 3 items when there are 3
      const result = await qb.query(db as never, {
        first: 3,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle"],
      });

      expect(result.edges).toHaveLength(3);
      expect(result.pageInfo.hasNextPage).toBe(false);
    });

    it("should handle the maximum default page size", async () => {
      const db = getDb();

      await db.insert(tasks).values([
        { handle: "a", estimate: 100 },
        { handle: "b", estimate: 200 },
      ]);

      const qb = createTasksQb();

      const result = await qb.query(db as never, {
        first: 100,
        select: ["id", "handle"],
      });

      expect(result.edges).toHaveLength(2);
      expect(result.pageInfo.hasNextPage).toBe(false);
    });
  });

  describe("Cursor structure validation", () => {
    it("should generate valid decodable cursors", async () => {
      const db = getDb();

      await db.insert(tasks).values([{ handle: "test-task", estimate: 999 }]);

      const qb = createTasksQb();

      const result = await qb.query(db as never, {
        first: 1,
        orderBy: [{ field: "estimate", direction: "desc" }],
        select: ["id", "handle", "estimate"],
      });

      const cursor = result.edges[0].cursor;
      const decoded = decode(cursor);

      expect(decoded.type).toBe("task");
      expect(decoded.seek).toHaveLength(2); // estimate + id (tieBreaker)
      expect(decoded.seek[0].field).toBe("estimate");
      expect(decoded.seek[0].value).toBe(999);
      expect(decoded.seek[0].direction).toBe("desc");
    });

    it("should include correct filtersHash in cursor", async () => {
      const db = getDb();

      await db.insert(tasks).values([{ handle: "test", estimate: 100 }]);

      const qb = createTasksQb();

      // Query with filters
      const result = await qb.query(db as never, {
        first: 1,
        filters: { status: "active", section: "engineering" },
        select: ["id", "handle"],
      });

      const decoded = decode(result.edges[0].cursor);

      // filtersHash should be non-empty when filters are provided
      expect(decoded.filtersHash).toBeTruthy();
      expect(decoded.filtersHash.length).toBeGreaterThan(0);
    });
  });

  describe("With JOIN queries", () => {
    it("should paginate tasks with translations", async () => {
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

      const qb = createTasksWithJoinQb();

      // First page
      const page1 = await qb.query(db as never, {
        first: 2,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate", "translation.value"],
      });

      expect(page1.edges).toHaveLength(2);
      expect(page1.edges[0].node.estimate).toBe(599);
      expect(page1.edges[1].node.estimate).toBe(999);

      // Second page
      const page2 = await qb.query(db as never, {
        first: 2,
        after: page1.pageInfo.endCursor!,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate", "translation.value"],
      });

      expect(page2.edges).toHaveLength(1);
      expect(page2.edges[0].node.estimate).toBe(1999);
    });

    it("should filter through join and paginate", async () => {
      const db = getDb();

      // Insert tasks
      const [p1] = await db.insert(tasks).values({ handle: "ingest", estimate: 999 }).returning();
      const [p2] = await db.insert(tasks).values({ handle: "sidebar", estimate: 899 }).returning();
      const [p3] = await db.insert(tasks).values({ handle: "pixel", estimate: 799 }).returning();
      const [p4] = await db.insert(tasks).values({ handle: "metrics", estimate: 1999 }).returning();

      // Insert translations with searchable values
      await db.insert(translations).values([
        { entityId: p1.id, field: "title", value: "Ingest 15", searchValue: "portal mobile audit" },
        {
          entityId: p2.id,
          field: "title",
          value: "Gateway S24",
          searchValue: "portal mobile sidebar",
        },
        { entityId: p3.id, field: "title", value: "Pixel 8", searchValue: "portal mobile google" },
        { entityId: p4.id, field: "title", value: "Metrics Pro", searchValue: "layout audit" },
      ]);

      const qb = createTasksWithJoinQb();

      // Filter for portals only
      const page1 = await qb.query(db as never, {
        first: 2,
        where: { translation: { searchValue: { _containsi: "portal" } } },
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate"],
      });

      expect(page1.edges).toHaveLength(2);
      expect(page1.edges[0].node.handle).toBe("pixel"); // 799
      expect(page1.edges[1].node.handle).toBe("sidebar"); // 899

      // Next page
      const page2 = await qb.query(db as never, {
        first: 2,
        after: page1.pageInfo.endCursor!,
        where: { translation: { searchValue: { _containsi: "portal" } } },
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate"],
      });

      expect(page2.edges).toHaveLength(1);
      expect(page2.edges[0].node.handle).toBe("ingest"); // 999
    });
  });

  describe("Null values in sort fields", () => {
    it("should handle null values in sort field", async () => {
      const db = getDb();

      await db.insert(tasks).values([
        { handle: "with-estimate-1", estimate: 100 },
        { handle: "no-estimate-1", estimate: null },
        { handle: "with-estimate-2", estimate: 200 },
        { handle: "no-estimate-2", estimate: null },
      ]);

      const qb = createTasksQb();

      // ASC order: nulls go last in PostgreSQL by default
      const result = await qb.query(db as never, {
        first: 10,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate"],
      });

      expect(result.edges).toHaveLength(4);
      // Non-null values first in ASC
      expect(result.edges[0].node.estimate).toBe(100);
      expect(result.edges[1].node.estimate).toBe(200);
      // Nulls last
      expect(result.edges[2].node.estimate).toBeNull();
      expect(result.edges[3].node.estimate).toBeNull();
    });

    it("should paginate correctly with null values using handle sort", async () => {
      const db = getDb();

      // Use handle for sorting since it's never null
      await db.insert(tasks).values([
        { handle: "a", estimate: 100 },
        { handle: "b", estimate: null },
        { handle: "c", estimate: 200 },
        { handle: "d", estimate: null },
      ]);

      const qb = createTasksQb();

      // Sort by handle (non-null) - this allows reliable cursor pagination
      const page1 = await qb.query(db as never, {
        first: 2,
        orderBy: [{ field: "handle", direction: "asc" }],
        select: ["id", "handle", "estimate"],
      });

      expect(page1.edges[0].node.handle).toBe("a");
      expect(page1.edges[1].node.handle).toBe("b");
      expect(page1.edges[0].node.estimate).toBe(100);
      expect(page1.edges[1].node.estimate).toBeNull();

      // Second page
      const page2 = await qb.query(db as never, {
        first: 2,
        after: page1.pageInfo.endCursor!,
        orderBy: [{ field: "handle", direction: "asc" }],
        select: ["id", "handle", "estimate"],
      });

      expect(page2.edges).toHaveLength(2);
      expect(page2.edges[0].node.handle).toBe("c");
      expect(page2.edges[1].node.handle).toBe("d");
    });
  });

  describe("Tie-breaker consistency", () => {
    it("should use id as tie-breaker for stable ordering", async () => {
      const db = getDb();

      // Insert tasks with same estimate - order should be stable via id
      const inserted = await db
        .insert(tasks)
        .values([
          { handle: "same-estimate-1", estimate: 100 },
          { handle: "same-estimate-2", estimate: 100 },
          { handle: "same-estimate-3", estimate: 100 },
        ])
        .returning();

      const qb = createTasksQb();

      // Get all with estimate sort (tie-breaker follows sort direction: estimate ASC -> id ASC)
      const result = await qb.query(db as never, {
        first: 10,
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate"],
      });

      // Results should be ordered by estimate, then by id ASC (follows last sort field direction)
      const sortedByIdAsc = [...inserted].sort((a, b) => a.id.localeCompare(b.id));
      expect(result.edges.map((e) => e.node.id)).toEqual(sortedByIdAsc.map((p) => p.id));
    });

    it("should use DESC tie-breaker when sorting DESC", async () => {
      const db = getDb();

      const inserted = await db
        .insert(tasks)
        .values([
          { handle: "same-estimate-1", estimate: 100 },
          { handle: "same-estimate-2", estimate: 100 },
          { handle: "same-estimate-3", estimate: 100 },
        ])
        .returning();

      const qb = createTasksQb();

      // Get all with estimate DESC (tie-breaker follows: id DESC)
      const result = await qb.query(db as never, {
        first: 10,
        orderBy: [{ field: "estimate", direction: "desc" }],
        select: ["id", "handle", "estimate"],
      });

      // Results should be ordered by estimate DESC, then by id DESC
      const sortedByIdDesc = [...inserted].sort((a, b) => b.id.localeCompare(a.id));
      expect(result.edges.map((e) => e.node.id)).toEqual(sortedByIdDesc.map((p) => p.id));
    });

    it("should paginate correctly through items with same sort value", async () => {
      const db = getDb();

      // 6 items with same estimate but different handles for predictable ordering
      await db.insert(tasks).values([
        { handle: "item-a", estimate: 100 },
        { handle: "item-b", estimate: 100 },
        { handle: "item-c", estimate: 100 },
        { handle: "item-d", estimate: 100 },
        { handle: "item-e", estimate: 100 },
        { handle: "item-f", estimate: 100 },
      ]);

      const qb = createTasksQb();

      // Use handle sort for reliable ordering (not random UUIDs)
      const page1 = await qb.query(db as never, {
        first: 2,
        orderBy: [{ field: "handle", direction: "asc" }],
        select: ["id", "handle"],
      });

      expect(page1.edges).toHaveLength(2);
      expect(page1.edges.map((e) => e.node.handle)).toEqual(["item-a", "item-b"]);

      const page2 = await qb.query(db as never, {
        first: 2,
        after: page1.pageInfo.endCursor!,
        orderBy: [{ field: "handle", direction: "asc" }],
        select: ["id", "handle"],
      });

      expect(page2.edges).toHaveLength(2);
      expect(page2.edges.map((e) => e.node.handle)).toEqual(["item-c", "item-d"]);

      const page3 = await qb.query(db as never, {
        first: 2,
        after: page2.pageInfo.endCursor!,
        orderBy: [{ field: "handle", direction: "asc" }],
        select: ["id", "handle"],
      });

      expect(page3.edges).toHaveLength(2);
      expect(page3.edges.map((e) => e.node.handle)).toEqual(["item-e", "item-f"]);

      // All ids should be unique
      const allIds = [
        ...page1.edges.map((e) => e.node.id),
        ...page2.edges.map((e) => e.node.id),
        ...page3.edges.map((e) => e.node.id),
      ];
      const uniqueIds = new Set(allIds);
      expect(uniqueIds.size).toBe(6);
    });
  });
});
