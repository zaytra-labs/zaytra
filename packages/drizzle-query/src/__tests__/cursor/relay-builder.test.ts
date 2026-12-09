import { describe, it, expect } from "vitest";
import { SQL } from "drizzle-orm";
import { PgDialect, pgTable, text } from "drizzle-orm/pg-core";
import { format } from "sql-formatter";
import { createRelayBuilder } from "../../cursor/relay-builder.js";
import { encode, decode } from "../../cursor/cursor.js";
import { createQuery, field } from "../../builder/index.js";
import { createRelayQuery } from "../../relay/index.js";
import { createSchema } from "../../schema.js";
import { tasks, translations } from "../test/setup.js";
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

// Create queries using fluent API
const tasksQuery = createQuery(tasks, {
  id: field(tasks.id),
  handle: field(tasks.handle),
  estimate: field(tasks.estimate),
  deletedAt: field(tasks.deletedAt),
});

const translationsQuery = createQuery(translations, {
  id: field(translations.id),
  entityId: field(translations.entityId),
  field: field(translations.field),
  value: field(translations.value),
  searchValue: field(translations.searchValue),
});

const tasksWithTranslationsQuery = createQuery(tasks, {
  id: field(tasks.id),
  handle: field(tasks.handle),
  estimate: field(tasks.estimate),
  deletedAt: field(tasks.deletedAt),
  translation: field(tasks.id).leftJoin(translationsQuery, translations.entityId),
});

const createTasksPagination = () =>
  createRelayQuery(tasksQuery, {
    name: "task",
    tieBreaker: "id",
  });

// ============ Validation Tests ============

describe("createRelayQuery (fluent API)", () => {
  describe("validation", () => {
    it("throws when both first and last are provided", () => {
      const qb = createTasksPagination();
      expect(() => qb.getSql({ first: 10, last: 5 })).toThrow(
        "Cannot specify both 'first' and 'last'",
      );
    });

    it("throws when neither first nor last is provided", () => {
      const qb = createTasksPagination();
      expect(() => qb.getSql({})).toThrow("Either 'first' or 'last' must be provided");
    });

    it("throws when first is not positive", () => {
      const qb = createTasksPagination();
      expect(() => qb.getSql({ first: 0 })).toThrow("first must be greater than 0");
      expect(() => qb.getSql({ first: -1 })).toThrow("first must be greater than 0");
    });

    it("throws when last is not positive", () => {
      const qb = createTasksPagination();
      expect(() => qb.getSql({ last: 0 })).toThrow("last must be greater than 0");
    });

    it("throws when the requested page exceeds maxLimit", () => {
      const qb = createRelayQuery(tasksQuery.maxLimit(100), {
        name: "task",
        tieBreaker: "id",
      });

      expect(() => qb.getSql({ first: 101 })).toThrow(
        "Requested limit 101 exceeds maximum allowed limit 100",
      );
      expect(() => qb.getSql({ last: 101 })).toThrow(
        "Requested limit 101 exceeds maximum allowed limit 100",
      );
    });

    it("throws on invalid cursor type", () => {
      const qb = createTasksPagination();
      const wrongTypeCursor = encode({
        type: "section",
        filtersHash: "",
        seek: [{ field: "id", value: "1", direction: "desc" }],
      });

      expect(() => qb.getSql({ first: 10, after: wrongTypeCursor })).toThrow(
        "Expected cursor type 'task', got 'section'",
      );
    });

    it("rejects before with first and after with last", () => {
      const qb = createTasksPagination();
      expect(() => qb.getSql({ first: 1, before: "cursor" })).toThrow(
        "before is not allowed with first",
      );
      expect(() => qb.getSql({ last: 1, after: "cursor" })).toThrow(
        "after is not allowed with last",
      );
    });

    it("handles single item request (first: 1)", () => {
      const qb = createTasksPagination();

      const { sql, meta } = qb.getSql({
        first: 1,
        select: ["id"],
      });

      expect(meta.limit).toBe(1);
      // LIMIT should be 2 (1 + 1 for hasMore detection)
      expect(toSqlString(sql)).toContain("Params: [2,0]");
    });

    it("handles single item request (last: 1)", () => {
      const qb = createTasksPagination();

      const { sql, meta } = qb.getSql({
        last: 1,
        select: ["id"],
      });

      expect(meta.limit).toBe(1);
      // LIMIT should be 2 (1 + 1 for hasMore detection)
      expect(toSqlString(sql)).toContain("Params: [2,0]");
    });
  });

  // ============ Cursor Seek Condition Tests ============

  describe("cursor seek conditions", () => {
    it("keeps NULL rows when the SQL column name matches another TypeScript key", () => {
      const items = pgTable("items", {
        id: text("id").primaryKey(),
        displayName: text("name"),
        name: text("internal_name").notNull(),
      });
      const query = createRelayQuery(createQuery(items), { name: "items", tieBreaker: "id" });
      const orderBy = [{ field: "displayName", direction: "asc" }] as const;
      const input = { first: 1, orderBy: [...orderBy] };
      const after = encode({
        type: "items",
        filtersHash: query.getSql(input).meta.filtersHash,
        seek: [
          { field: "displayName", value: "Alice", direction: "asc" },
          { field: "id", value: "item-1", direction: "asc" },
        ],
      });

      const { sql } = query.getSql({ ...input, after });
      expect(toSqlString(sql)).toContain('"name" IS NULL');
      expect(toSqlString(sql)).not.toContain('"internal_name" >');
    });

    it("forward pagination (first) with cursor builds correct WHERE", () => {
      const qb = createTasksPagination();
      const filtersHash = qb.getSql({ first: 1 }).meta.filtersHash;

      // Default sort is id:desc, so cursor needs: [sort field] + [tie-breaker]
      // Since default sort field IS the tie-breaker, we get id twice
      const cursor = encode({
        type: "task",
        filtersHash,
        seek: [
          { field: "id", value: "tsk-123", direction: "desc" }, // sort field
          { field: "id", value: "tsk-123", direction: "desc" }, // tie-breaker
        ],
      });

      const { sql, meta } = qb.getSql({
        first: 10,
        after: cursor,
        select: ["id", "handle"],
      });

      expect(meta.isForward).toBe(true);
      expect(meta.hasCursor).toBe(true);

      // DESC + forward = _lt (seek after current position)
      // When sort field = tie-breaker, the WHERE simplifies (both conditions use same field)
      expect(toSqlString(sql)).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."handle" AS "handle",
          "t0_tasks"."id" AS "id"
        FROM
          "tasks" AS "t0_tasks"
        WHERE
          "t0_tasks"."id" < $1
        ORDER BY
          "t0_tasks"."id" DESC
        LIMIT
          $2
        OFFSET
          $3
        -- Params: ["tsk-123",11,0]"
      `);
    });

    it("forward pagination with two-field cursor (estimate DESC, id DESC)", () => {
      const qb = createTasksPagination();
      const filtersHash = qb.getSql({ first: 1 }).meta.filtersHash;

      // orderBy: [{ field: "estimate", direction: "desc" }] + tie-breaker (id follows estimate direction = desc)
      const cursor = encode({
        type: "task",
        filtersHash,
        seek: [
          { field: "estimate", value: 99.99, direction: "desc" },
          { field: "id", value: "tsk-123", direction: "desc" }, // tie-breaker
        ],
      });

      const { sql } = qb.getSql({
        first: 10,
        after: cursor,
        orderBy: [{ field: "estimate", direction: "desc" }],
        select: ["id", "estimate"],
      });

      // Lexicographic seek: (estimate < 99.99) OR (estimate = 99.99 AND id < "tsk-123")
      expect(toSqlString(sql)).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."estimate" AS "estimate",
          "t0_tasks"."id" AS "id"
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

    it("forward pagination with ASC sort uses _gt operator", () => {
      const qb = createTasksPagination();
      const filtersHash = qb.getSql({ first: 1 }).meta.filtersHash;

      // orderBy: [{ field: "handle", direction: "asc" }] + tie-breaker (id follows handle direction = asc)
      const cursor = encode({
        type: "task",
        filtersHash,
        seek: [
          { field: "handle", value: "apple", direction: "asc" },
          { field: "id", value: "tsk-100", direction: "asc" }, // tie-breaker
        ],
      });

      const { sql } = qb.getSql({
        first: 10,
        after: cursor,
        orderBy: [{ field: "handle", direction: "asc" }],
        select: ["id", "handle"],
      });

      // ASC + forward = _gt
      expect(toSqlString(sql)).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."handle" AS "handle",
          "t0_tasks"."id" AS "id"
        FROM
          "tasks" AS "t0_tasks"
        WHERE
          (
            "t0_tasks"."handle" > $1
            OR (
              "t0_tasks"."handle" = $2
              AND "t0_tasks"."id" > $3
            )
          )
        ORDER BY
          "t0_tasks"."handle" ASC,
          "t0_tasks"."id" ASC
        LIMIT
          $4
        OFFSET
          $5
        -- Params: ["apple","apple","tsk-100",11,0]"
      `);
    });

    it("forward pagination with mixed ASC/DESC sort (handle ASC, estimate DESC)", () => {
      const qb = createTasksPagination();
      const filtersHash = qb.getSql({ first: 1 }).meta.filtersHash;

      // orderBy: [{ field: "handle", direction: "asc" }, { field: "estimate", direction: "desc" }] + tie-breaker (id follows LAST sort field = desc)
      const cursor = encode({
        type: "task",
        filtersHash,
        seek: [
          { field: "handle", value: "ingest", direction: "asc" },
          { field: "estimate", value: 999, direction: "desc" },
          { field: "id", value: "tsk-777", direction: "desc" }, // tie-breaker follows estimate:desc
        ],
      });

      const { sql } = qb.getSql({
        first: 10,
        after: cursor,
        orderBy: [
          { field: "handle", direction: "asc" },
          { field: "estimate", direction: "desc" },
        ],
        select: ["id", "handle", "estimate"],
      });

      // Mixed: handle ASC -> _gt, estimate DESC -> _lt, id DESC -> _lt
      expect(toSqlString(sql)).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."estimate" AS "estimate",
          "t0_tasks"."handle" AS "handle",
          "t0_tasks"."id" AS "id"
        FROM
          "tasks" AS "t0_tasks"
        WHERE
          (
            "t0_tasks"."handle" > $1
            OR (
              "t0_tasks"."handle" = $2
              AND "t0_tasks"."estimate" < $3
            )
            OR (
              "t0_tasks"."handle" = $4
              AND "t0_tasks"."estimate" = $5
              AND "t0_tasks"."id" < $6
            )
          )
        ORDER BY
          "t0_tasks"."handle" ASC,
          "t0_tasks"."estimate" DESC,
          "t0_tasks"."id" DESC
        LIMIT
          $7
        OFFSET
          $8
        -- Params: ["ingest","ingest",999,"ingest",999,"tsk-777",11,0]"
      `);
    });

    it("backward pagination (last + before) inverts comparison operators", () => {
      const qb = createTasksPagination();
      const filtersHash = qb.getSql({ first: 1 }).meta.filtersHash;

      const cursor = encode({
        type: "task",
        filtersHash,
        seek: [
          { field: "estimate", value: 50, direction: "desc" },
          { field: "id", value: "tsk-789", direction: "desc" },
        ],
      });

      const { sql, meta } = qb.getSql({
        last: 10,
        before: cursor,
        orderBy: [{ field: "estimate", direction: "desc" }],
        select: ["id", "estimate"],
      });

      expect(meta.isForward).toBe(false);
      expect(meta.hasCursor).toBe(true);
      expect(meta.invertOrder).toBe(true); // backward always inverts order

      // DESC + backward = _gt (seek before current position), order inverted
      expect(toSqlString(sql)).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."estimate" AS "estimate",
          "t0_tasks"."id" AS "id"
        FROM
          "tasks" AS "t0_tasks"
        WHERE
          (
            "t0_tasks"."estimate" > $1
            OR "t0_tasks"."estimate" IS NULL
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

    it("backward pagination without cursor inverts ORDER BY", () => {
      const qb = createTasksPagination();

      const { sql, meta } = qb.getSql({
        last: 10,
        orderBy: [{ field: "estimate", direction: "desc" }],
        select: ["id", "estimate"],
      });

      expect(meta.isForward).toBe(false);
      expect(meta.hasCursor).toBe(false);
      expect(meta.invertOrder).toBe(true);

      // Order is inverted: estimate ASC, id ASC (to get last N items)
      expect(toSqlString(sql)).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."estimate" AS "estimate",
          "t0_tasks"."id" AS "id"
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

    it("backward pagination (last + before) with ASC sort uses _lt operator", () => {
      const qb = createTasksPagination();
      const filtersHash = qb.getSql({ first: 1 }).meta.filtersHash;

      const cursor = encode({
        type: "task",
        filtersHash,
        seek: [
          { field: "handle", value: "metrics", direction: "asc" },
          { field: "id", value: "tsk-500", direction: "asc" },
        ],
      });

      const { sql, meta } = qb.getSql({
        last: 10,
        before: cursor,
        orderBy: [{ field: "handle", direction: "asc" }],
        select: ["id", "handle"],
      });

      expect(meta.isForward).toBe(false);
      expect(meta.hasCursor).toBe(true);

      // ASC + backward = _lt (seek before current position)
      expect(toSqlString(sql)).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."handle" AS "handle",
          "t0_tasks"."id" AS "id"
        FROM
          "tasks" AS "t0_tasks"
        WHERE
          (
            "t0_tasks"."handle" < $1
            OR (
              "t0_tasks"."handle" = $2
              AND "t0_tasks"."id" < $3
            )
          )
        ORDER BY
          "t0_tasks"."handle" DESC,
          "t0_tasks"."id" DESC
        LIMIT
          $4
        OFFSET
          $5
        -- Params: ["metrics","metrics","tsk-500",11,0]"
      `);
    });

    it("backward pagination (last + before) with mixed ASC/DESC sort", () => {
      const qb = createTasksPagination();
      const filtersHash = qb.getSql({ first: 1 }).meta.filtersHash;

      const cursor = encode({
        type: "task",
        filtersHash,
        seek: [
          { field: "handle", value: "ingest", direction: "asc" },
          { field: "estimate", value: 999, direction: "desc" },
          { field: "id", value: "tsk-777", direction: "desc" },
        ],
      });

      const { sql, meta } = qb.getSql({
        last: 10,
        before: cursor,
        orderBy: [
          { field: "handle", direction: "asc" },
          { field: "estimate", direction: "desc" },
        ],
        select: ["id", "handle", "estimate"],
      });

      expect(meta.isForward).toBe(false);
      expect(meta.hasCursor).toBe(true);

      // Mixed backward: handle ASC -> _lt, estimate DESC -> _gt, id DESC -> _gt
      expect(toSqlString(sql)).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."estimate" AS "estimate",
          "t0_tasks"."handle" AS "handle",
          "t0_tasks"."id" AS "id"
        FROM
          "tasks" AS "t0_tasks"
        WHERE
          (
            "t0_tasks"."handle" < $1
            OR (
              "t0_tasks"."handle" = $2
              AND "t0_tasks"."estimate" > $3
            )
            OR (
              "t0_tasks"."handle" = $4
              AND "t0_tasks"."estimate" IS NULL
            )
            OR (
              "t0_tasks"."handle" = $5
              AND "t0_tasks"."estimate" = $6
              AND "t0_tasks"."id" > $7
            )
          )
        ORDER BY
          "t0_tasks"."handle" DESC,
          "t0_tasks"."estimate" ASC,
          "t0_tasks"."id" ASC
        LIMIT
          $8
        OFFSET
          $9
        -- Params: ["ingest","ingest",999,"ingest","ingest",999,"tsk-777",11,0]"
      `);
    });

    it("backward pagination without cursor with ASC sort inverts to DESC", () => {
      const qb = createTasksPagination();

      const { sql, meta } = qb.getSql({
        last: 10,
        orderBy: [{ field: "handle", direction: "asc" }],
        select: ["id", "handle"],
      });

      expect(meta.isForward).toBe(false);
      expect(meta.invertOrder).toBe(true);

      // ASC inverted to DESC for last N without cursor
      expect(toSqlString(sql)).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."handle" AS "handle",
          "t0_tasks"."id" AS "id"
        FROM
          "tasks" AS "t0_tasks"
        ORDER BY
          "t0_tasks"."handle" DESC,
          "t0_tasks"."id" DESC
        LIMIT
          $1
        OFFSET
          $2
        -- Params: [11,0]"
      `);
    });

    it("backward pagination without cursor with mixed sort inverts all directions", () => {
      const qb = createTasksPagination();

      const { sql, meta } = qb.getSql({
        last: 10,
        orderBy: [
          { field: "handle", direction: "asc" },
          { field: "estimate", direction: "desc" },
        ],
        select: ["id", "handle", "estimate"],
      });

      expect(meta.invertOrder).toBe(true);

      // handle:asc -> desc, estimate:desc -> asc, id (follows estimate) desc -> asc
      expect(toSqlString(sql)).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."estimate" AS "estimate",
          "t0_tasks"."handle" AS "handle",
          "t0_tasks"."id" AS "id"
        FROM
          "tasks" AS "t0_tasks"
        ORDER BY
          "t0_tasks"."handle" DESC,
          "t0_tasks"."estimate" ASC,
          "t0_tasks"."id" ASC
        LIMIT
          $1
        OFFSET
          $2
        -- Params: [11,0]"
      `);
    });
  });

  // ============ Filters Hash Tests ============

  describe("filtersHash validation", () => {
    it("rejects cursor when filters change", () => {
      const qb = createTasksPagination();

      // Cursor created with different filters (status: active)
      // Default sort is id:desc, so cursor needs sort field + tie-breaker
      const cursor = encode({
        type: "task",
        filtersHash: qb.getSql({ first: 1, filters: { status: "active" } }).meta.filtersHash,
        seek: [
          { field: "id", value: "tsk-123", direction: "desc" },
          { field: "id", value: "tsk-123", direction: "desc" }, // tie-breaker
        ],
      });

      expect(() => qb.getSql({ first: 10, after: cursor, select: ["id"] })).toThrow(
        "Cursor does not belong to this connection",
      );
    });

    it("uses cursor when filters match", () => {
      const qb = createTasksPagination();
      const filters = { status: "active" };
      const filtersHash = qb.getSql({ first: 1, filters }).meta.filtersHash;

      // Default sort is id:desc, cursor needs sort + tie-breaker
      const cursor = encode({
        type: "task",
        filtersHash,
        seek: [
          { field: "id", value: "tsk-123", direction: "desc" },
          { field: "id", value: "tsk-123", direction: "desc" }, // tie-breaker
        ],
      });

      const { sql, meta } = qb.getSql({
        first: 10,
        after: cursor,
        filters,
        select: ["id"],
      });

      expect(meta.filtersChanged).toBe(false);
      expect(meta.hasCursor).toBe(true);

      // Cursor WHERE condition applied (simplified when sort field = tie-breaker)
      expect(toSqlString(sql)).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."id" AS "id"
        FROM
          "tasks" AS "t0_tasks"
        WHERE
          "t0_tasks"."id" < $1
        ORDER BY
          "t0_tasks"."id" DESC
        LIMIT
          $2
        OFFSET
          $3
        -- Params: ["tsk-123",11,0]"
      `);
    });
  });

  // ============ User Filter + Cursor Combined ============

  describe("user filters combined with cursor", () => {
    it("merges user WHERE with cursor seek condition", () => {
      const qb = createTasksPagination();
      const filtersHash = qb.getSql({ first: 1, where: { deletedAt: { _is: null } } }).meta
        .filtersHash;

      const cursor = encode({
        type: "task",
        filtersHash,
        seek: [
          { field: "estimate", value: 75, direction: "desc" },
          { field: "id", value: "tsk-500", direction: "desc" },
        ],
      });

      const { sql } = qb.getSql({
        first: 10,
        after: cursor,
        where: { deletedAt: { _is: null } },
        orderBy: [{ field: "estimate", direction: "desc" }],
        select: ["id", "estimate"],
      });

      // User filter AND cursor condition
      expect(toSqlString(sql)).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."estimate" AS "estimate",
          "t0_tasks"."id" AS "id"
        FROM
          "tasks" AS "t0_tasks"
        WHERE
          (
            "t0_tasks"."deleted_at" IS NULL
            AND (
              "t0_tasks"."estimate" < $1
              OR (
                "t0_tasks"."estimate" = $2
                AND "t0_tasks"."id" < $3
              )
            )
          )
        ORDER BY
          "t0_tasks"."estimate" DESC,
          "t0_tasks"."id" DESC
        LIMIT
          $4
        OFFSET
          $5
        -- Params: [75,75,"tsk-500",11,0]"
      `);
    });

    it("complex user filter with cursor", () => {
      const qb = createTasksPagination();
      const filtersHash = qb.getSql({
        first: 1,
        where: {
          _and: [
            { estimate: { _gte: 25, _lte: 200 } },
            {
              _or: [{ handle: { _containsi: "large" } }, { handle: { _containsi: "sync" } }],
            },
          ],
        },
      }).meta.filtersHash;

      const cursor = encode({
        type: "task",
        filtersHash,
        seek: [
          { field: "estimate", value: 100, direction: "desc" },
          { field: "id", value: "tsk-999", direction: "desc" },
        ],
      });

      const { sql } = qb.getSql({
        first: 10,
        after: cursor,
        where: {
          _and: [
            { estimate: { _gte: 25, _lte: 200 } },
            {
              _or: [{ handle: { _containsi: "large" } }, { handle: { _containsi: "sync" } }],
            },
          ],
        },
        orderBy: [{ field: "estimate", direction: "desc" }],
        select: ["id", "handle", "estimate"],
      });

      expect(toSqlString(sql)).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."estimate" AS "estimate",
          "t0_tasks"."handle" AS "handle",
          "t0_tasks"."id" AS "id"
        FROM
          "tasks" AS "t0_tasks"
        WHERE
          (
            "t0_tasks"."estimate" >= $1
            AND "t0_tasks"."estimate" <= $2
            AND (
              "t0_tasks"."handle" ILIKE $3
              OR "t0_tasks"."handle" ILIKE $4
            )
            AND (
              "t0_tasks"."estimate" < $5
              OR (
                "t0_tasks"."estimate" = $6
                AND "t0_tasks"."id" < $7
              )
            )
          )
        ORDER BY
          "t0_tasks"."estimate" DESC,
          "t0_tasks"."id" DESC
        LIMIT
          $8
        OFFSET
          $9
        -- Params: [25,200,"%large%","%sync%",100,100,"tsk-999",11,0]"
      `);
    });
  });

  // ============ Tie-Breaker Tests ============

  describe("tie-breaker handling", () => {
    it("adds tie-breaker to sort when not present", () => {
      const qb = createTasksPagination();

      const { sql, meta } = qb.getSql({
        first: 10,
        orderBy: [{ field: "estimate", direction: "desc" }],
        select: ["id", "estimate"],
      });

      // Tie-breaker (id) added automatically
      expect(meta.sortParams).toEqual([{ field: "estimate", direction: "desc" }]);

      expect(toSqlString(sql)).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."estimate" AS "estimate",
          "t0_tasks"."id" AS "id"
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

    it("tie-breaker direction follows last sort field direction", () => {
      const qb = createTasksPagination();

      const { sql } = qb.getSql({
        first: 10,
        orderBy: [
          { field: "handle", direction: "asc" },
          { field: "estimate", direction: "asc" },
        ],
        select: ["id", "handle", "estimate"],
      });

      // Tie-breaker follows estimate ASC -> id ASC
      expect(toSqlString(sql)).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."estimate" AS "estimate",
          "t0_tasks"."handle" AS "handle",
          "t0_tasks"."id" AS "id"
        FROM
          "tasks" AS "t0_tasks"
        ORDER BY
          "t0_tasks"."handle" ASC,
          "t0_tasks"."estimate" ASC,
          "t0_tasks"."id" ASC
        LIMIT
          $1
        OFFSET
          $2
        -- Params: [11,0]"
      `);
    });
  });

  // ============ First Page (No Cursor) Tests ============

  describe("first page without cursor", () => {
    it("forward pagination without cursor - no seek WHERE", () => {
      const qb = createTasksPagination();

      const { sql, meta } = qb.getSql({
        first: 10,
        orderBy: [{ field: "estimate", direction: "desc" }],
        select: ["id", "estimate"],
      });

      expect(meta.hasCursor).toBe(false);
      expect(meta.isForward).toBe(true);

      // estimate:desc + tie-breaker id:desc (follows last sort direction)
      expect(toSqlString(sql)).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."estimate" AS "estimate",
          "t0_tasks"."id" AS "id"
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

    it("uses default sort field when no order specified", () => {
      const qb = createTasksPagination();

      const { sql, meta } = qb.getSql({
        first: 10,
        select: ["id"],
      });

      // Default sort field is "id" DESC (from parseSort with defaultSortField)
      expect(meta.sortParams).toEqual([{ field: "id", direction: "desc" }]);

      // Order includes default sort + tie-breaker (both id:desc since default IS tie-breaker)
      expect(toSqlString(sql)).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."id" AS "id"
        FROM
          "tasks" AS "t0_tasks"
        ORDER BY
          "t0_tasks"."id" DESC
        LIMIT
          $1
        OFFSET
          $2
        -- Params: [11,0]"
      `);
    });
  });

  // ============ Limit +1 for hasMore Detection ============

  describe("limit calculation", () => {
    it("requests limit + 1 for hasNextPage detection", () => {
      const qb = createTasksPagination();

      const { sql, meta } = qb.getSql({
        first: 10,
        select: ["id"],
      });

      expect(meta.limit).toBe(10);
      // SQL LIMIT should be 11 (first + 1 for hasMore detection)
      expect(toSqlString(sql)).toContain("LIMIT");
      expect(toSqlString(sql)).toContain("Params: [11,0]");
    });

    it("last also requests limit + 1", () => {
      const qb = createTasksPagination();

      const { sql, meta } = qb.getSql({
        last: 5,
        select: ["id"],
      });

      expect(meta.limit).toBe(5);
      // SQL LIMIT should be 6 (last + 1 for hasMore detection)
      expect(toSqlString(sql)).toContain("Params: [6,0]");
    });
  });

  // ============ Cursor Order Mismatch ============

  describe("cursor order mismatch", () => {
    it("throws when cursor sort order differs from query order", () => {
      const qb = createTasksPagination();
      const filtersHash = qb.getSql({ first: 1 }).meta.filtersHash;

      // Cursor was created with estimate:desc
      const cursor = encode({
        type: "task",
        filtersHash,
        seek: [
          { field: "estimate", value: 100, direction: "desc" },
          { field: "id", value: "tsk-1", direction: "desc" },
        ],
      });

      // But now querying with handle:asc
      expect(() =>
        qb.getSql({
          first: 10,
          after: cursor,
          orderBy: [{ field: "handle", direction: "asc" }],
          select: ["id"],
        }),
      ).toThrow("field mismatch");
    });

    it("throws when cursor direction differs from query direction", () => {
      const qb = createTasksPagination();
      const filtersHash = qb.getSql({ first: 1 }).meta.filtersHash;

      // Cursor was created with estimate:desc
      const cursor = encode({
        type: "task",
        filtersHash,
        seek: [
          { field: "estimate", value: 100, direction: "desc" },
          { field: "id", value: "tsk-1", direction: "desc" },
        ],
      });

      // But now querying with estimate:asc
      expect(() =>
        qb.getSql({
          first: 10,
          after: cursor,
          orderBy: [{ field: "estimate", direction: "asc" }],
          select: ["id"],
        }),
      ).toThrow("direction mismatch");
    });

    it("throws when cursor has wrong number of seek values", () => {
      const qb = createTasksPagination();
      const filtersHash = qb.getSql({ first: 1 }).meta.filtersHash;

      // Cursor has 3 seek values (for two-field sort)
      const cursor = encode({
        type: "task",
        filtersHash,
        seek: [
          { field: "handle", value: "test", direction: "asc" },
          { field: "estimate", value: 100, direction: "desc" },
          { field: "id", value: "tsk-1", direction: "desc" },
        ],
      });

      // But querying with single field sort
      expect(() =>
        qb.getSql({
          first: 10,
          after: cursor,
          orderBy: [{ field: "estimate", direction: "desc" }],
          select: ["id"],
        }),
      ).toThrow("length mismatch");
    });
  });

  // ============ NULL Values in Cursor ============

  describe("null values in cursor", () => {
    it("handles null value in cursor seek field", () => {
      const qb = createTasksPagination();
      const filtersHash = qb.getSql({ first: 1 }).meta.filtersHash;

      const cursor = encode({
        type: "task",
        filtersHash,
        seek: [
          { field: "deletedAt", value: null, direction: "desc" },
          { field: "id", value: "tsk-123", direction: "desc" },
        ],
      });

      const { sql } = qb.getSql({
        first: 10,
        after: cursor,
        orderBy: [{ field: "deletedAt", direction: "desc" }],
        select: ["id", "deletedAt"],
      });

      // NULL comparisons should still generate valid SQL
      expect(toSqlString(sql)).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."deleted_at" AS "deletedAt",
          "t0_tasks"."id" AS "id"
        FROM
          "tasks" AS "t0_tasks"
        WHERE
          (
            "t0_tasks"."deleted_at" IS NOT NULL
            OR (
              "t0_tasks"."deleted_at" IS NULL
              AND "t0_tasks"."id" < $1
            )
          )
        ORDER BY
          "t0_tasks"."deleted_at" DESC,
          "t0_tasks"."id" DESC
        LIMIT
          $2
        OFFSET
          $3
        -- Params: ["tsk-123",11,0]"
      `);
    });

    it("rejects undefined seek values instead of silently dropping predicates", () => {
      expect(() =>
        encode({
          type: "task",
          filtersHash: "hash",
          seek: [{ field: "id", value: undefined, direction: "desc" }],
        }),
      ).toThrow("Invalid seek value");
    });
  });

  // ============ With Joins ============

  describe("cursor with joins", () => {
    const createJoinedPagination = () =>
      createRelayQuery(tasksWithTranslationsQuery, {
        name: "task",
        tieBreaker: "id",
      });

    it("cursor on joined field builds correct seek", () => {
      const qb = createJoinedPagination();
      const filtersHash = qb.getSql({ first: 1 }).meta.filtersHash;

      const cursor = encode({
        type: "task",
        filtersHash,
        seek: [
          { field: "translation.value", value: "Audit Ingest", direction: "asc" },
          { field: "id", value: "tsk-001", direction: "asc" },
        ],
      });

      const { sql } = qb.getSql({
        first: 10,
        after: cursor,
        orderBy: [{ field: "translation.value", direction: "asc" }],
        select: ["id", "translation.value"],
      });

      expect(toSqlString(sql)).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."id" AS "id",
          "t1_translations"."value" AS "translation.value"
        FROM
          "tasks" AS "t0_tasks"
          LEFT JOIN "translations" AS "t1_translations" ON "t0_tasks"."id" = "t1_translations"."entity_id"
        WHERE
          (
            "t1_translations"."value" > $1
            OR "t1_translations"."value" IS NULL
            OR (
              "t1_translations"."value" = $2
              AND "t0_tasks"."id" > $3
            )
          )
        ORDER BY
          "t1_translations"."value" ASC,
          "t0_tasks"."id" ASC
        LIMIT
          $4
        OFFSET
          $5
        -- Params: ["Audit Ingest","Audit Ingest","tsk-001",11,0]"
      `);
    });

    it("filter on joined field with cursor", () => {
      const qb = createJoinedPagination();
      const filtersHash = qb.getSql({
        first: 1,
        where: {
          translation: { searchValue: { _containsi: "layout" } },
        },
      }).meta.filtersHash;

      const cursor = encode({
        type: "task",
        filtersHash,
        seek: [
          { field: "estimate", value: 599, direction: "desc" },
          { field: "id", value: "tsk-100", direction: "desc" },
        ],
      });

      const { sql } = qb.getSql({
        first: 10,
        after: cursor,
        where: {
          translation: { searchValue: { _containsi: "layout" } },
        },
        orderBy: [{ field: "estimate", direction: "desc" }],
        select: ["id", "estimate", "translation.value"],
      });

      expect(toSqlString(sql)).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."estimate" AS "estimate",
          "t0_tasks"."id" AS "id",
          "t1_translations"."value" AS "translation.value"
        FROM
          "tasks" AS "t0_tasks"
          LEFT JOIN "translations" AS "t1_translations" ON "t0_tasks"."id" = "t1_translations"."entity_id"
        WHERE
          (
            "t1_translations"."search_value" ILIKE $1
            AND (
              "t0_tasks"."estimate" < $2
              OR (
                "t0_tasks"."estimate" = $3
                AND "t0_tasks"."id" < $4
              )
            )
          )
        ORDER BY
          "t0_tasks"."estimate" DESC,
          "t0_tasks"."id" DESC
        LIMIT
          $5
        OFFSET
          $6
        -- Params: ["%layout%",599,599,"tsk-100",11,0]"
      `);
    });
  });

  describe("advanced usage", () => {
    it("exposes the underlying FluentQueryBuilder through getQueryBuilder", () => {
      const qb = createTasksPagination();
      const queryBuilder = qb.getQueryBuilder();

      expect(queryBuilder).toBe(qb.getQueryBuilder());

      const sql = queryBuilder.getSql({
        select: ["id"],
        limit: 5,
        orderBy: [{ field: "id", direction: "asc" }],
      });

      const sqlString = toSqlString(sql);
      expect(sqlString).toContain("LIMIT\n  $1");
      expect(sqlString).toContain("-- Params: [5,0]");
    });

    it("returns configuration through getConfig", () => {
      const qb = createTasksPagination();
      const config = qb.getConfig();

      expect(config).toEqual({
        name: "task",
        tieBreaker: "id",
      });
    });
  });
});

// ============ Lower-Level createRelayBuilder Tests ============
// These tests use the lower-level API with ObjectSchema

describe("createRelayBuilder (legacy API)", () => {
  // For backward compatibility testing with ObjectSchema API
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

  const createTasksQb = () =>
    createRelayBuilder(tasksSchema, {
      cursorType: "task",
      tieBreaker: "id",
    });

  describe("mapResult transformation", () => {
    it("applies mapResult transformation before returning nodes", async () => {
      const mappedIds: string[] = [];
      const qb = createRelayBuilder(tasksSchema, {
        cursorType: "task",
        tieBreaker: "id",
        mapResult: (row) => {
          const typedRow = row as { id: string; handle?: string };
          mappedIds.push(typedRow.id);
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

      const result = await qb.query(fakeDb, {
        first: 1,
        select: ["id", "handle"],
      });

      expect(result.edges).toHaveLength(1);
      expect(result.edges[0].node).toEqual({ identifier: "ALPHA" });
      expect(mappedIds).toEqual(["tsk_1"]);
      expect(result.pageInfo.hasNextPage).toBe(true);
    });
  });

  describe("getQueryBuilder access", () => {
    it("exposes the underlying QueryBuilder through getQueryBuilder", () => {
      const qb = createTasksQb();
      const queryBuilder = qb.getQueryBuilder();

      expect(queryBuilder).toBe(qb.getQueryBuilder());

      const sql = queryBuilder.buildSelectSql({
        select: ["id"],
        limit: 5,
        orderBy: [{ field: "id", direction: "asc" }],
      } as never);

      const sqlString = toSqlString(sql);
      expect(sqlString).toContain("LIMIT\n  $1");
      expect(sqlString).toContain("-- Params: [5,0]");
    });
  });
});

// ============ Cursor Encode/Decode Tests ============

describe("cursor encode/decode", () => {
  it("encode creates valid base64url string", () => {
    const params = {
      type: "task",
      filtersHash: "abc123",
      seek: [{ field: "id", value: "tsk-1", direction: "desc" as const }],
    };

    const encoded = encode(params);
    expect(typeof encoded).toBe("string");
    expect(encoded).not.toContain("+");
    expect(encoded).not.toContain("/");
    expect(encoded).not.toContain("=");
  });

  it("decode restores original params", () => {
    const params = {
      type: "task",
      filtersHash: "abc123",
      seek: [
        { field: "estimate", value: 99.99, direction: "desc" as const },
        { field: "id", value: "tsk-1", direction: "desc" as const },
      ],
    };

    const encoded = encode(params);
    const decoded = decode(encoded);

    expect(decoded).toEqual(params);
  });

  it("decode throws on invalid cursor", () => {
    expect(() => decode("not-valid-base64!!!")).toThrow();
    expect(() => decode("")).toThrow("Cursor string is empty");
  });

  it("encode throws on empty seek", () => {
    expect(() =>
      encode({
        type: "task",
        filtersHash: "",
        seek: [],
      }),
    ).toThrow("Seek values cannot be empty");
  });

  it("encode throws on empty type", () => {
    expect(() =>
      encode({
        type: "",
        filtersHash: "",
        seek: [{ field: "id", value: "1", direction: "desc" }],
      }),
    ).toThrow("Cursor type cannot be empty");
  });
});
