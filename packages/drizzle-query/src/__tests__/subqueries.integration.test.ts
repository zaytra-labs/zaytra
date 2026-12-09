import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { pgSchema, integer, text, PgDialect } from "drizzle-orm/pg-core";
import { createQuery, createCursorQuery, createRelayQuery, field } from "../index.js";
import { getClient, getDb } from "./test/setup.js";

const scope = pgSchema("subquery_tests");
const tasks = scope.table("tasks", {
  id: integer("id").notNull(),
  projectId: text("project_id").notNull(),
  title: text("title").notNull(),
});
const items = scope.table("items", {
  taskId: integer("task_id"),
  projectId: text("project_id").notNull(),
  collectionId: text("collection_id").notNull(),
});
const view = scope
  .view("task_view")
  .as((qb) =>
    qb
      .select({ id: tasks.id, display: sql<string>`upper(${tasks.title})`.as("display") })
      .from(tasks),
  );
const root = createQuery(tasks).defaultOrder({ field: "id", direction: "asc" });
const child = createQuery(items);
const descriptor = (collectionId = "a") =>
  child.subquery({
    correlate: { taskId: root.ref("id"), projectId: root.ref("projectId") },
    where: { collectionId },
  });

beforeAll(async () => {
  await getClient().exec(`
    CREATE SCHEMA subquery_tests;
    CREATE TABLE subquery_tests.tasks (id int, project_id text NOT NULL, title text NOT NULL);
    CREATE TABLE subquery_tests.items (task_id int, project_id text NOT NULL, collection_id text NOT NULL);
    CREATE VIEW subquery_tests.task_view AS SELECT id, upper(title) AS display FROM subquery_tests.tasks;
  `);
});
beforeEach(async () => {
  await getClient().exec(`
    TRUNCATE subquery_tests.tasks, subquery_tests.items;
    INSERT INTO subquery_tests.tasks VALUES
      (1, 'one', 'first'), (2, 'one', 'second'), (3, 'one', 'third'), (4, 'one', 'fourth'), (1, 'two', 'other');
    INSERT INTO subquery_tests.items VALUES
      (1, 'one', 'a'), (1, 'one', 'a'), (2, 'one', 'a'), (3, 'one', 'b'), (4, 'two', 'a'), (NULL, 'one', 'nullable');
  `);
});
const ids = (rows: { id: number }[]) => rows.map((row) => row.id);

describe("subquery PostgreSQL semantics", () => {
  it.each([{}, { title: null }, { title: { _eq: null } }])(
    "preserves INNER JOIN for an empty effective filter: %j",
    async (taskWhere) => {
      const joined = createQuery(items, {
        taskId: field(items.taskId),
        task: field(items.taskId).innerJoin(root, tasks.id),
      });
      const where = { task: taskWhere };
      // Two items rows with task_id=1 match two tasks; NULL does not match.
      expect(await joined.execute(getDb(), { where })).toHaveLength(7);
      expect(await joined.count(getDb(), { where })).toBe(7);
      expect(await joined.count(getDb())).toBe(6);
      const cursor = createCursorQuery(joined, { tieBreaker: "taskId" });
      const emptyHash = cursor.getSql({ limit: 1, direction: "forward" }).meta.filtersHash;
      expect(cursor.getSql({ limit: 1, direction: "forward", where }).meta.filtersHash).not.toBe(
        emptyHash,
      );
    },
  );

  it("keeps tenant correlation mandatory under OR and does not multiply rows or count", async () => {
    const where = {
      projectId: "one",
      _exists: child.subquery({
        correlate: { taskId: root.ref("id"), projectId: root.ref("projectId") },
        where: { _or: [{ collectionId: "a" }, { collectionId: "b" }] },
      }),
    };
    expect(ids(await root.execute(getDb(), { where }))).toEqual([1, 2, 3]);
    expect(await root.count(getDb(), { where })).toBe(3);
    expect(
      ids(await root.execute(getDb(), { where: { projectId: "one", _notExists: descriptor() } })),
    ).toEqual([3, 4]);
    expect(
      await root.count(getDb(), { where: { projectId: "one", _notExists: descriptor() } }),
    ).toBe(2);
  });

  it("implements all membership forms, empty results, duplicates and SQL NULL logic", async () => {
    const selected = (collectionId: string) =>
      child.subquery({ select: "taskId", where: { projectId: "one", collectionId } });
    for (const [operand, included, excluded] of [
      [selected("a"), [1, 2], [3, 4]],
      [selected("missing"), [], [1, 2, 3, 4]],
      [selected("nullable"), [], []],
    ] as const) {
      expect(
        ids(await root.execute(getDb(), { where: { projectId: "one", id: { _in: operand } } })),
      ).toEqual(included);
      expect(
        ids(await root.execute(getDb(), { where: { projectId: "one", id: { _notIn: operand } } })),
      ).toEqual(excluded);
      expect(await root.count(getDb(), { where: { projectId: "one", id: { _in: operand } } })).toBe(
        included.length,
      );
    }
    const withNull = child.subquery({
      select: "taskId",
      where: { projectId: "one", collectionId: { _in: ["a", "nullable"] } },
    });
    expect(
      ids(await root.execute(getDb(), { where: { projectId: "one", id: { _in: withNull } } })),
    ).toEqual([1, 2]);
    expect(
      await root.count(getDb(), { where: { projectId: "one", id: { _notIn: withNull } } }),
    ).toBe(0);
  });

  it("supports uncorrelated EXISTS, NOT and OR", async () => {
    const filtered = child.defaultLimit(1);
    const missing = filtered.subquery({ where: { collectionId: "missing" } });
    expect(await root.count(getDb(), { where: { _exists: missing } })).toBe(0);
    expect(await root.count(getDb(), { where: { _exists: filtered.subquery() } })).toBe(5);
    expect(await root.count(getDb(), { where: { _notExists: missing } })).toBe(5);
    expect(
      ids(
        await root.execute(getDb(), {
          where: { projectId: "one", _not: { _exists: descriptor() } },
        }),
      ),
    ).toEqual([3, 4]);
    expect(
      ids(
        await root.execute(getDb(), {
          where: { projectId: "one", _or: [{ _exists: descriptor() }, { id: 4 }] },
        }),
      ),
    ).toEqual([1, 2, 4]);
  });

  it("executes nested and self-correlated SELECTs", async () => {
    const self = root.subquery({
      correlate: { id: root.ref("id"), projectId: root.ref("projectId") },
      where: { id: { _in: [1, 3] } },
    });
    expect(
      ids(await root.execute(getDb(), { where: { projectId: "one", _exists: self } })),
    ).toEqual([1, 3]);
    const nested = root.subquery({
      correlate: { id: child.ref("taskId"), projectId: child.ref("projectId") },
      where: { id: 2 },
    });
    const outer = child.subquery({ select: "taskId", where: { _exists: nested } });
    expect(
      ids(await root.execute(getDb(), { where: { projectId: "one", id: { _in: outer } } })),
    ).toEqual([2]);
  });

  it("executes view projections and JOIN predicates inside subqueries", async () => {
    const joined = createQuery(items, {
      collectionId: field(items.collectionId),
      task: field(items.taskId).leftJoin(createQuery(view), view.id),
    });
    const selected = joined.subquery({ select: "task.display", where: { collectionId: "b" } });
    const display = createQuery(view);
    expect(await display.execute(getDb(), { where: { display: { _in: selected } } })).toEqual([
      { id: 3, display: "THIRD" },
    ]);
    const sectionRoot = createQuery(tasks, {
      id: field(tasks.id),
      projectId: field(tasks.projectId),
      task: field(tasks.id).innerJoin(createQuery(view), view.id),
    });
    const related = child.subquery({
      correlate: { taskId: sectionRoot.ref("id"), projectId: sectionRoot.ref("projectId") },
      where: { collectionId: "b" },
    });
    expect(
      await sectionRoot.count(getDb(), {
        where: { projectId: "one", task: { _exists: related } },
      }),
    ).toBe(1);
  });

  it("paginates forward/backward and counts the same membership without a seek predicate", async () => {
    const where = { projectId: "one", _exists: descriptor() };
    const cursor = createCursorQuery(root);
    const page1 = await cursor.execute(getDb(), { limit: 1, direction: "forward", where });
    const page2 = await cursor.execute(getDb(), {
      limit: 1,
      direction: "forward",
      where,
      cursor: page1.endCursor!,
    });
    const previous = await cursor.execute(getDb(), {
      limit: 1,
      direction: "backward",
      where,
      cursor: page2.startCursor!,
    });
    expect(ids(page1.items)).toEqual([1]);
    expect(ids(page2.items)).toEqual([2]);
    expect(ids(previous.items)).toEqual([1]);
    expect(page1.hasMore).toBe(true);
    expect(page2.hasMore).toBe(false);
    expect(await cursor.count(getDb(), { where })).toBe(2);
    const relay = createRelayQuery(root);
    const first = await relay.execute(getDb(), { first: 1, where });
    const second = await relay.execute(getDb(), {
      first: 1,
      where,
      after: first.pageInfo.endCursor,
    });
    const back = await relay.execute(getDb(), {
      last: 1,
      where,
      before: second.pageInfo.startCursor,
    });
    expect(ids(first.edges.map((edge) => edge.node))).toEqual([1]);
    expect(ids(second.edges.map((edge) => edge.node))).toEqual([2]);
    expect(ids(back.edges.map((edge) => edge.node))).toEqual([1]);
    expect(second.pageInfo.hasPreviousPage).toBe(true);
    expect(back.pageInfo.hasNextPage).toBe(true);
    expect(await relay.count(getDb(), { where })).toBe(2);
  });

  it("rejects both pagination directions when the inner where changes", async () => {
    const relay = createRelayQuery(root);
    const initial = await relay.execute(getDb(), {
      first: 1,
      filters: { fixed: true },
      where: { projectId: "one", _exists: descriptor("a") },
    });
    for (const paging of [
      { first: 1, after: initial.pageInfo.endCursor },
      { last: 1, before: initial.pageInfo.endCursor },
    ]) {
      await expect(
        relay.execute(getDb(), {
          ...paging,
          filters: { fixed: true },
          where: { projectId: "one", _exists: descriptor("b") },
        }),
      ).rejects.toThrow("Cursor does not belong to this connection");
    }
  });

  it("handles 70000 memberships with one SELECT and a constant parameter count", async () => {
    await getClient().exec(
      `INSERT INTO subquery_tests.items SELECT 1, 'one', 'large' FROM generate_series(1, 70000)`,
    );
    const execute = vi.fn((query: SQL) => getDb().execute(query));
    const where = { projectId: "one", _exists: descriptor("large") };
    expect(ids(await root.execute({ execute }, { where }))).toEqual([1]);
    expect(execute).toHaveBeenCalledOnce();
    const statement = new PgDialect().sqlToQuery(execute.mock.calls[0][0]);
    expect(statement.params).toEqual(["one", "large", 20, 0]);
    expect(await root.count(getDb(), { where })).toBe(1);
  });
});
