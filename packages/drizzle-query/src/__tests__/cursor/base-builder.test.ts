import { describe, it, expect } from "vitest";
import { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { format } from "sql-formatter";
import { createBaseCursorBuilder } from "../../cursor/base-builder.js";
import { encode, decode } from "../../cursor/cursor.js";
import { createSchema } from "../../schema.js";
import { tasks } from "../test/setup.js";
import type { DrizzleExecutor } from "../../types.js";

// ============ Test Setup ============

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

const createTasksBuilder = () =>
  createBaseCursorBuilder(tasksSchema, {
    cursorType: "task",
    tieBreaker: "id",
  });

// ============ Base Builder Tests ============

describe("createBaseCursorBuilder", () => {
  describe("validation", () => {
    it("throws when limit is not positive", () => {
      const builder = createTasksBuilder();
      expect(() => builder.getSql({ limit: 0, direction: "forward", select: ["id"] })).toThrow(
        "limit must be greater than 0",
      );
      expect(() => builder.getSql({ limit: -1, direction: "forward", select: ["id"] })).toThrow(
        "limit must be greater than 0",
      );
    });

    it("throws on invalid cursor type", () => {
      const builder = createTasksBuilder();
      const wrongTypeCursor = encode({
        type: "section",
        filtersHash: "",
        seek: [{ field: "id", value: "1", direction: "desc" }],
      });

      expect(() =>
        builder.getSql({
          limit: 10,
          direction: "forward",
          cursor: wrongTypeCursor,
          select: ["id"],
        }),
      ).toThrow("Expected cursor type 'task', got 'section'");
    });
  });

  describe("forward pagination", () => {
    it("generates correct SQL for forward pagination without cursor", () => {
      const builder = createTasksBuilder();

      const { sql, meta } = builder.getSql({
        limit: 10,
        direction: "forward",
        orderBy: [{ field: "estimate", direction: "desc" }],
        select: ["id", "estimate"],
      });

      expect(meta.direction).toBe("forward");
      expect(meta.limit).toBe(10);
      expect(meta.hasCursor).toBe(false);
      expect(meta.invertOrder).toBe(false);

      expect(toSqlString(sql)).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."id" AS "id",
          "t0_tasks"."estimate" AS "estimate"
        FROM
          "tasks" AS "t0_tasks"
        ORDER BY
          "t0_tasks"."estimate" DESC,
          "t0_tasks"."id" DESC
        LIMIT
          $1
        OFFSET
          $2
        -- Params: [11,0]"
      `);
    });

    it("generates correct SQL for forward pagination with cursor", () => {
      const builder = createTasksBuilder();
      const filtersHash = builder.getSql({ limit: 1, direction: "forward" }).meta.filtersHash;

      const cursor = encode({
        type: "task",
        filtersHash,
        seek: [
          { field: "estimate", value: 99.99, direction: "desc" },
          { field: "id", value: "tsk-123", direction: "desc" },
        ],
      });

      const { sql, meta } = builder.getSql({
        limit: 10,
        direction: "forward",
        cursor,
        orderBy: [{ field: "estimate", direction: "desc" }],
        select: ["id", "estimate"],
      });

      expect(meta.hasCursor).toBe(true);

      expect(toSqlString(sql)).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."id" AS "id",
          "t0_tasks"."estimate" AS "estimate"
        FROM
          "tasks" AS "t0_tasks"
        WHERE
          (
            "t0_tasks"."estimate" < $1
            OR (
              "t0_tasks"."estimate" = $2
              AND "t0_tasks"."id" < $3
            )
          )
        ORDER BY
          "t0_tasks"."estimate" DESC,
          "t0_tasks"."id" DESC
        LIMIT
          $4
        OFFSET
          $5
        -- Params: [99.99,99.99,"tsk-123",11,0]"
      `);
    });
  });

  describe("backward pagination", () => {
    it("inverts ORDER BY for backward pagination without cursor", () => {
      const builder = createTasksBuilder();

      const { sql, meta } = builder.getSql({
        limit: 10,
        direction: "backward",
        orderBy: [{ field: "estimate", direction: "desc" }],
        select: ["id", "estimate"],
      });

      expect(meta.direction).toBe("backward");
      expect(meta.invertOrder).toBe(true);

      // Order is inverted: estimate ASC, id ASC (to get last N items)
      expect(toSqlString(sql)).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."id" AS "id",
          "t0_tasks"."estimate" AS "estimate"
        FROM
          "tasks" AS "t0_tasks"
        ORDER BY
          "t0_tasks"."estimate" ASC,
          "t0_tasks"."id" ASC
        LIMIT
          $1
        OFFSET
          $2
        -- Params: [11,0]"
      `);
    });

    it("generates correct SQL for backward pagination with cursor", () => {
      const builder = createTasksBuilder();
      const filtersHash = builder.getSql({ limit: 1, direction: "forward" }).meta.filtersHash;

      const cursor = encode({
        type: "task",
        filtersHash,
        seek: [
          { field: "estimate", value: 50, direction: "desc" },
          { field: "id", value: "tsk-789", direction: "desc" },
        ],
      });

      const { sql, meta } = builder.getSql({
        limit: 10,
        direction: "backward",
        cursor,
        orderBy: [{ field: "estimate", direction: "desc" }],
        select: ["id", "estimate"],
      });

      expect(meta.hasCursor).toBe(true);
      expect(meta.invertOrder).toBe(true); // backward always inverts order

      // DESC + backward = _gt (seek before current position), order inverted
      expect(toSqlString(sql)).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."id" AS "id",
          "t0_tasks"."estimate" AS "estimate"
        FROM
          "tasks" AS "t0_tasks"
        WHERE
          (
            "t0_tasks"."estimate" > $1
            OR (
              "t0_tasks"."estimate" = $2
              AND "t0_tasks"."id" > $3
            )
          )
        ORDER BY
          "t0_tasks"."estimate" ASC,
          "t0_tasks"."id" ASC
        LIMIT
          $4
        OFFSET
          $5
        -- Params: [50,50,"tsk-789",11,0]"
      `);
    });
  });

  describe("filters handling", () => {
    it("ignores cursor when filters change", () => {
      const builder = createTasksBuilder();

      const cursor = encode({
        type: "task",
        filtersHash: builder.getSql({
          limit: 1,
          direction: "forward",
          filters: { status: "active" },
        }).meta.filtersHash,
        seek: [
          { field: "id", value: "tsk-123", direction: "desc" },
          { field: "id", value: "tsk-123", direction: "desc" },
        ],
      });

      const { meta } = builder.getSql({
        limit: 10,
        direction: "forward",
        cursor,
        select: ["id"],
      });

      expect(meta.filtersChanged).toBe(true);
      expect(meta.hasCursor).toBe(false);
    });

    it("uses cursor when filters match", () => {
      const builder = createTasksBuilder();
      const filters = { status: "active" };
      const filtersHash = builder.getSql({ limit: 1, direction: "forward", filters }).meta
        .filtersHash;

      const cursor = encode({
        type: "task",
        filtersHash,
        seek: [
          { field: "id", value: "tsk-123", direction: "desc" },
          { field: "id", value: "tsk-123", direction: "desc" },
        ],
      });

      const { meta } = builder.getSql({
        limit: 10,
        direction: "forward",
        cursor,
        filters,
        select: ["id"],
      });

      expect(meta.filtersChanged).toBe(false);
      expect(meta.hasCursor).toBe(true);
    });
  });

  describe("query execution", () => {
    it("returns correct result structure", async () => {
      const builder = createTasksBuilder();

      const fakeDb: DrizzleExecutor = {
        async execute() {
          return {
            rows: [
              { id: "tsk_1", handle: "alpha", estimate: 100 },
              { id: "tsk_2", handle: "bravo", estimate: 200 },
              { id: "tsk_3", handle: "charlie", estimate: 300 },
            ],
          };
        },
      };

      const result = await builder.query(fakeDb, {
        limit: 2,
        direction: "forward",
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate"],
      });

      // Should return 2 items (limit) and hasMore = true (3 > 2)
      expect(result.items).toHaveLength(2);
      expect(result.hasMore).toBe(true);
      expect(result.cursors).toHaveLength(2);
      expect(result.startCursor).toBe(result.cursors[0]);
      expect(result.endCursor).toBe(result.cursors[1]);
      expect(result.filtersChanged).toBe(false);
      expect(result.sortParams).toEqual([{ field: "estimate", direction: "asc" }]);
    });

    it("returns hasMore = false when no more items", async () => {
      const builder = createTasksBuilder();

      const fakeDb: DrizzleExecutor = {
        async execute() {
          return {
            rows: [{ id: "tsk_1", handle: "alpha", estimate: 100 }],
          };
        },
      };

      const result = await builder.query(fakeDb, {
        limit: 10,
        direction: "forward",
        select: ["id", "handle"],
      });

      expect(result.items).toHaveLength(1);
      expect(result.hasMore).toBe(false);
    });

    it("returns empty result for no rows", async () => {
      const builder = createTasksBuilder();

      const fakeDb: DrizzleExecutor = {
        async execute() {
          return { rows: [] };
        },
      };

      const result = await builder.query(fakeDb, {
        limit: 10,
        direction: "forward",
        select: ["id"],
      });

      expect(result.items).toHaveLength(0);
      expect(result.cursors).toHaveLength(0);
      expect(result.hasMore).toBe(false);
      expect(result.startCursor).toBeNull();
      expect(result.endCursor).toBeNull();
    });

    it("reverses items for backward pagination without cursor", async () => {
      const builder = createTasksBuilder();

      const fakeDb: DrizzleExecutor = {
        async execute() {
          // DB returns inverted order: oldest first
          return {
            rows: [
              { id: "tsk_1", handle: "alpha", estimate: 100 },
              { id: "tsk_2", handle: "bravo", estimate: 200 },
            ],
          };
        },
      };

      const result = await builder.query(fakeDb, {
        limit: 2,
        direction: "backward",
        orderBy: [{ field: "estimate", direction: "desc" }],
        select: ["id", "handle", "estimate"],
      });

      // Items should be reversed to restore natural order
      expect(result.items[0].id).toBe("tsk_2");
      expect(result.items[1].id).toBe("tsk_1");
    });

    it("applies mapResult transformation", async () => {
      const builder = createBaseCursorBuilder(tasksSchema, {
        cursorType: "task",
        tieBreaker: "id",
        mapResult: (row) => {
          const typedRow = row as { id: string; handle?: string };
          return {
            identifier: (typedRow.handle ?? "").toUpperCase(),
          };
        },
      });

      const fakeDb: DrizzleExecutor = {
        async execute() {
          return {
            rows: [
              { id: "tsk_1", handle: "alpha" },
              { id: "tsk_2", handle: "bravo" },
            ],
          };
        },
      };

      const result = await builder.query(fakeDb, {
        limit: 1,
        direction: "forward",
        select: ["id", "handle"],
      });

      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toEqual({ identifier: "ALPHA" });
    });
  });

  describe("cursor generation", () => {
    it("generates valid decodable cursors for each item", async () => {
      const builder = createTasksBuilder();

      const fakeDb: DrizzleExecutor = {
        async execute() {
          return {
            rows: [
              { id: "tsk_1", handle: "alpha", estimate: 100 },
              { id: "tsk_2", handle: "bravo", estimate: 200 },
            ],
          };
        },
      };

      const result = await builder.query(fakeDb, {
        limit: 10,
        direction: "forward",
        orderBy: [{ field: "estimate", direction: "asc" }],
        select: ["id", "handle", "estimate"],
      });

      expect(result.cursors).toHaveLength(2);

      // Verify first cursor
      const decoded1 = decode(result.cursors[0]);
      expect(decoded1.type).toBe("task");
      expect(decoded1.seek).toHaveLength(2); // estimate + id
      expect(decoded1.seek[0].field).toBe("estimate");
      expect(decoded1.seek[0].value).toBe(100);
      expect(decoded1.seek[1].field).toBe("id");
      expect(decoded1.seek[1].value).toBe("tsk_1");

      // Verify second cursor
      const decoded2 = decode(result.cursors[1]);
      expect(decoded2.seek[0].value).toBe(200);
      expect(decoded2.seek[1].value).toBe("tsk_2");
    });

    it("applies encode transform to cursor seek values", async () => {
      const builder = createBaseCursorBuilder(tasksSchema, {
        cursorType: "task",
        tieBreaker: "id",
        seekTransforms: {
          id: {
            encode: (v) => `global-id-${v}`,
            decode: (v) => (v as string).replace("global-id-", ""),
          },
        },
      });

      const fakeDb: DrizzleExecutor = {
        async execute() {
          return {
            rows: [{ id: "uuid-123", handle: "alpha", estimate: 100 }],
          };
        },
      };

      const result = await builder.query(fakeDb, {
        limit: 10,
        direction: "forward",
        select: ["id", "handle", "estimate"],
      });

      expect(result.cursors).toHaveLength(1);

      // Verify cursor contains encoded id
      const decoded = decode(result.cursors[0]);
      expect(decoded.seek[0].field).toBe("id");
      expect(decoded.seek[0].value).toBe("global-id-uuid-123");
    });

    it("applies encode transform to sort field and tieBreaker", async () => {
      const builder = createBaseCursorBuilder(tasksSchema, {
        cursorType: "task",
        tieBreaker: "id",
        seekTransforms: {
          id: {
            encode: (v) => `encoded-${v}`,
            decode: (v) => (v as string).replace("encoded-", ""),
          },
          estimate: {
            encode: (v) => `estimate-${v}`,
            decode: (v) => parseInt((v as string).replace("estimate-", ""), 10),
          },
        },
      });

      const fakeDb: DrizzleExecutor = {
        async execute() {
          return {
            rows: [{ id: "uuid-1", estimate: 50 }],
          };
        },
      };

      const result = await builder.query(fakeDb, {
        limit: 10,
        direction: "forward",
        orderBy: [{ field: "estimate", direction: "desc" }],
        select: ["id", "estimate"],
      });

      const decoded = decode(result.cursors[0]);
      expect(decoded.seek).toHaveLength(2);
      expect(decoded.seek[0].field).toBe("estimate");
      expect(decoded.seek[0].value).toBe("estimate-50");
      expect(decoded.seek[1].field).toBe("id");
      expect(decoded.seek[1].value).toBe("encoded-uuid-1");
    });

    it("does not transform fields without seekTransforms", async () => {
      const builder = createBaseCursorBuilder(tasksSchema, {
        cursorType: "task",
        tieBreaker: "id",
        seekTransforms: {
          id: {
            encode: (v) => `global-${v}`,
            decode: (v) => (v as string).replace("global-", ""),
          },
        },
      });

      const fakeDb: DrizzleExecutor = {
        async execute() {
          return {
            rows: [{ id: "uuid-1", estimate: 99 }],
          };
        },
      };

      const result = await builder.query(fakeDb, {
        limit: 10,
        direction: "forward",
        orderBy: [{ field: "estimate", direction: "desc" }],
        select: ["id", "estimate"],
      });

      const decoded = decode(result.cursors[0]);
      // estimate should not be transformed
      expect(decoded.seek[0].value).toBe(99);
      // id should be transformed
      expect(decoded.seek[1].value).toBe("global-uuid-1");
    });
  });

  describe("seekTransforms in cursor WHERE", () => {
    it("applies decode transform when using cursor", async () => {
      const builder = createBaseCursorBuilder(tasksSchema, {
        cursorType: "task",
        tieBreaker: "id",
        seekTransforms: {
          id: {
            encode: (v) => `global-${v}`,
            decode: (v) => (v as string).replace("global-", ""),
          },
        },
      });

      // Cursor with encoded global ID
      // When no orderBy, default sort is by tieBreaker (id) desc
      // Cursor needs: sort fields + tieBreaker = 1 + 1 = 2 seek values
      const cursor = encode({
        type: "task",
        filtersHash: builder.getSql({ limit: 1, direction: "forward" }).meta.filtersHash,
        seek: [
          { field: "id", value: "global-uuid-123", direction: "desc" }, // sort field
          { field: "id", value: "global-uuid-123", direction: "desc" }, // tieBreaker
        ],
      });

      const { sql } = builder.getSql({
        limit: 10,
        direction: "forward",
        cursor,
        select: ["id"],
      });

      // SQL should contain decoded UUID, not global ID
      const sqlString = toSqlString(sql);
      expect(sqlString).toContain("uuid-123");
      expect(sqlString).not.toContain("global-uuid-123");
    });
  });
});
