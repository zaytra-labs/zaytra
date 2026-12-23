import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { integer, pgSchema, text } from "drizzle-orm/pg-core";
import { createQuery, createRelayQuery, field, hasMany } from "../index.js";
import { getClient, getDb } from "./test/setup.js";

const scope = pgSchema("join_scope_tests");
const sections = scope.table("sections", {
  id: integer("id").notNull(),
  projectId: text("project_id").notNull(),
  title: text("title").notNull(),
  deletedAt: integer("deleted_at"),
});
const tasks = scope.table("tasks", {
  id: integer("id").notNull(),
  projectId: text("project_id").notNull(),
  primarySectionId: integer("primary_section_id"),
  title: text("title").notNull(),
  subtitle: text("subtitle"),
});
const subtasks = scope.table("subtasks", {
  id: integer("id").notNull(),
  projectId: text("project_id").notNull(),
  taskId: integer("task_id").notNull(),
  title: text("title"),
  deletedAt: integer("deleted_at"),
});
const estimates = scope.table("estimates", {
  subtaskId: integer("subtask_id").notNull(),
  projectId: text("project_id").notNull(),
  durationMs: integer("duration_ms").notNull(),
});
const taskTags = scope.table("task_tags", {
  taskId: integer("task_id").notNull(),
  projectId: text("project_id").notNull(),
  tagId: integer("tag_id").notNull(),
});

const notDeleted = { deletedAt: { _is: null } };
const sectionQuery = createQuery(sections);
const estimateQuery = createQuery(estimates);
const subtaskQuery = createQuery(subtasks).extend({
  estimate: field(subtasks.id).leftJoin(estimateQuery, estimates.subtaskId, {
    on: { projectId: "projectId" },
  }),
});
const tagQuery = createQuery(taskTags);
const taskQuery = createQuery(tasks)
  .defaultOrder({ field: "id", direction: "asc" })
  .extend({
    primarySection: field(tasks.primarySectionId).leftJoin(sectionQuery, sections.id, {
      on: { projectId: "projectId" },
      where: notDeleted,
    }),
    subtasks: hasMany(() => subtaskQuery, {
      on: { taskId: "id", projectId: "projectId" },
      where: notDeleted,
    }),
    tags: hasMany(() => tagQuery, { on: { taskId: "id", projectId: "projectId" } }),
  });
/** The same relation without a scope: shows the defect that the scope in ON fixes. */
const unscopedTaskQuery = createQuery(tasks)
  .defaultOrder({ field: "id", direction: "asc" })
  .extend({
    primarySection: field(tasks.primarySectionId).leftJoin(sectionQuery, sections.id),
  });

beforeAll(async () => {
  await getClient().exec(`
    CREATE SCHEMA join_scope_tests;
    CREATE TABLE join_scope_tests.sections (id int NOT NULL, project_id text NOT NULL, title text NOT NULL, deleted_at int);
    CREATE TABLE join_scope_tests.tasks (id int NOT NULL, project_id text NOT NULL, primary_section_id int, title text NOT NULL, subtitle text);
    CREATE TABLE join_scope_tests.subtasks (id int NOT NULL, project_id text NOT NULL, task_id int NOT NULL, title text, deleted_at int);
    CREATE TABLE join_scope_tests.estimates (subtask_id int NOT NULL, project_id text NOT NULL, duration_ms int NOT NULL);
    CREATE TABLE join_scope_tests.task_tags (task_id int NOT NULL, project_id text NOT NULL, tag_id int NOT NULL);
  `);
});

beforeEach(async () => {
  await getClient().exec(`
    TRUNCATE join_scope_tests.sections, join_scope_tests.tasks, join_scope_tests.subtasks,
      join_scope_tests.estimates, join_scope_tests.task_tags;
    INSERT INTO join_scope_tests.sections VALUES
      (1, 'one', 'Search', NULL),
      (2, 'one', 'Backlog', NULL),
      (3, 'one', 'Deleted', 1),
      (4, 'two', 'Foreign', NULL);
    INSERT INTO join_scope_tests.tasks VALUES
      (1, 'one', 1, 'with section', 'red'),
      (2, 'one', 2, 'other section', NULL),
      (3, 'one', NULL, 'no section', 'blue'),
      (4, 'one', 3, 'deleted section', 'green'),
      (5, 'one', 4, 'foreign section', 'dark red'),
      (6, 'two', 4, 'other project', 'red');
    INSERT INTO join_scope_tests.subtasks VALUES
      (10, 'one', 1, 'Red', NULL),
      (11, 'one', 1, NULL, NULL),
      (20, 'one', 2, 'Deleted', 1),
      (30, 'one', 3, 'Blue', NULL),
      (40, 'two', 4, 'Foreign', NULL),
      (60, 'two', 6, 'Other project', NULL);
    INSERT INTO join_scope_tests.estimates VALUES
      (10, 'one', 15000),
      (11, 'two', 90000),
      (30, 'one', 5000),
      (60, 'two', 20000);
    INSERT INTO join_scope_tests.task_tags VALUES
      (1, 'one', 100), (1, 'one', 200),
      (2, 'one', 100),
      (3, 'one', 300),
      (4, 'two', 100);
  `);
});

const ids = (rows: { id: number }[]) => rows.map((row) => row.id);
/** The mandatory project restriction is set by the repository, not by the user where. */
const project = (where: object) => ({ _and: [{ projectId: { _eq: "one" } }, where] });
const find = async (where: object, query = taskQuery) =>
  ids(await query.execute(getDb(), { where: project(where), limit: 50 }));
const count = (where: object) => taskQuery.count(getDb(), { where: project(where) });

describe("single relation operators over a scoped LEFT JOIN", () => {
  // Task 3 has no reference, task 4 has a deleted section, task 5 has a section of another project.
  it("SC-307e: «one of» requires an existing related row in the same project", async () => {
    const where = { primarySection: { id: { _in: [1, 3, 4] } } };
    expect(await find(where)).toEqual([1]);
    expect(await count(where)).toBe(1);
  });

  it("SC-307e: «not one of» passes missing, deleted and foreign relations", async () => {
    expect(await find({ _not: { primarySection: { id: { _in: [1] } } } })).toEqual([2, 3, 4, 5]);
    expect(await find({ _not: { primarySection: { id: { _in: [3, 4] } } } })).toEqual([
      1, 2, 3, 4, 5,
    ]);
    expect(await count({ _not: { primarySection: { id: { _in: [1] } } } })).toBe(4);
  });

  it("SC-307e: «has» and «has not» classify deleted and foreign rows as missing", async () => {
    expect(await find({ primarySection: { id: { _isNot: null } } })).toEqual([1, 2]);
    expect(await find({ primarySection: { id: { _is: null } } })).toEqual([3, 4, 5]);
  });

  it("each task passes exactly one of «one of» / «not one of» and «has» / «has not»", async () => {
    const all = await find({});
    const oneOf = await find({ primarySection: { id: { _in: [1, 2] } } });
    const notOneOf = await find({ _not: { primarySection: { id: { _in: [1, 2] } } } });
    expect([...oneOf, ...notOneOf].sort()).toEqual(all);
    const has = await find({ primarySection: { id: { _isNot: null } } });
    const hasNot = await find({ primarySection: { id: { _is: null } } });
    expect([...has, ...hasNot].sort()).toEqual(all);
  });

  it("SC-livl: a condition on the relation does not keep another _or branch from matching", async () => {
    const where = {
      _or: [
        { primarySection: { title: { _containsi: "search" } } },
        { title: { _containsi: "no section" } },
      ],
    };
    // Task 3 has no section and matches by its own title.
    expect(await find(where)).toEqual([1, 3]);
    expect(await count(where)).toBe(2);
  });

  it("without the scope deleted and foreign rows leak into the predicates", async () => {
    expect(await find({ primarySection: { id: { _isNot: null } } }, unscopedTaskQuery)).toEqual([
      1, 2, 4, 5,
    ]);
    expect(await find({ primarySection: { id: { _is: null } } }, unscopedTaskQuery)).toEqual([3]);
    expect(
      await find({ _not: { primarySection: { id: { _in: [1] } } } }, unscopedTaskQuery),
    ).toEqual([2, 3, 4, 5]);
  });

  it("the scope does not turn the LEFT JOIN into an inner join", async () => {
    const rows = await taskQuery.execute(getDb(), {
      where: project({}),
      select: ["id", "primarySection.title"],
      limit: 50,
    });
    expect(rows).toEqual([
      { id: 1, "primarySection.title": "Search" },
      { id: 2, "primarySection.title": "Backlog" },
      { id: 3, "primarySection.title": null },
      { id: 4, "primarySection.title": null },
      { id: 5, "primarySection.title": null },
    ]);
    expect(await count({ primarySection: { title: { _containsi: "" } } })).toBe(2);
    expect(await count({})).toBe(5);
  });

  it("ordering by the related field keeps rows without a visible relation", async () => {
    const rows = await taskQuery.execute(getDb(), {
      where: project({}),
      order: [
        { field: "primarySection.title", direction: "asc", nulls: "last" },
        { field: "id", direction: "asc" },
      ],
      limit: 50,
    });
    expect(ids(rows)).toEqual([2, 1, 3, 4, 5]);
  });

  it("user where cannot reach rows excluded by the scope", async () => {
    expect(await find({ primarySection: { deletedAt: { _isNot: null } } })).toEqual([]);
    expect(await find({ primarySection: { projectId: { _eq: "two" } } })).toEqual([]);
    expect(
      await find({
        _or: [
          { primarySection: { title: { _eq: "Deleted" } } },
          { primarySection: { title: { _eq: "Foreign" } } },
        ],
      }),
    ).toEqual([]);
    expect(await find({ subtasks: { _some: { deletedAt: { _isNot: null } } } })).toEqual([]);
    expect(await find({ subtasks: { _some: { projectId: { _eq: "two" } } } })).toEqual([]);
  });
});

describe("_not as IS NOT TRUE", () => {
  it("SC-r388: scalar negation includes NULL values", async () => {
    // The subtitle of task 2 is NULL.
    expect(await find({ _not: { subtitle: { _containsi: "red" } } })).toEqual([2, 3, 4]);
    // The SQL operator keeps the previous semantics without NULL.
    expect(await find({ subtitle: { _notContainsi: "red" } })).toEqual([3, 4]);
  });

  it("negation of a conjunction passes rows where any part is false or NULL", async () => {
    const where = { _not: { subtitle: { _eq: "red" }, primarySection: { id: { _eq: 1 } } } };
    expect(await find(where)).toEqual([2, 3, 4, 5]);
  });

  it("double negation equals the positive predicate", async () => {
    expect(await find({ _not: { _not: { primarySection: { id: { _in: [1] } } } } })).toEqual([1]);
    expect(await find({ _not: { _not: { subtitle: { _containsi: "red" } } } })).toEqual([1, 5]);
  });

  it("SC-fmav: scalar negation inside a list applies to the element, not to the relation", async () => {
    // Subtask 11 without a title passes "title does not contain red".
    expect(await find({ subtasks: { _some: { _not: { title: { _containsi: "red" } } } } })).toEqual(
      [1, 3],
    );
    expect(await find({ subtasks: { _some: { title: { _notContainsi: "red" } } } })).toEqual([3]);
  });
});

describe("hasMany existence regression", () => {
  it("SC-t4zk: _some: {} and _none: {} check existence of visible rows", async () => {
    // The subtask of task 2 is deleted, subtask 40 of task 4 belongs to another project.
    expect(await find({ subtasks: { _some: {} } })).toEqual([1, 3]);
    expect(await find({ subtasks: { _none: {} } })).toEqual([2, 4, 5]);
    expect(await count({ subtasks: { _some: {} } })).toBe(2);
    expect(await count({ subtasks: { _none: {} } })).toBe(3);
  });

  it("_some: {} and _none: {} partition tasks", async () => {
    const some = await find({ subtasks: { _some: {} } });
    const none = await find({ subtasks: { _none: {} } });
    expect([...some, ...none].sort()).toEqual(await find({}));
  });

  it("_some: {} combined with element conditions inside one element", async () => {
    expect(
      await find({
        subtasks: { _some: { title: { _eq: "Red" }, estimate: { durationMs: { _gt: 10000 } } } },
      }),
    ).toEqual([1]);
  });
});

describe("scoped join inside hasMany", () => {
  it("estimate from another project is treated as missing", async () => {
    // The estimate of subtask 11 belongs to project two.
    expect(
      await find({ subtasks: { _some: { estimate: { durationMs: { _gt: 10000 } } } } }),
    ).toEqual([1]);
    expect(
      ids(
        await subtaskQuery.execute(getDb(), {
          where: { projectId: { _eq: "one" }, estimate: { durationMs: { _is: null } } },
          order: [{ field: "id", direction: "asc" }],
        }),
      ),
    ).toEqual([11, 20]);
  });

  it("SC-cbw1: conditions of one element are evaluated on the same subtask", async () => {
    // Estimate > 100 for subtask 10 (Red); the untitled subtask 11 has no estimate in the project.
    expect(
      await find({
        subtasks: {
          _some: { estimate: { durationMs: { _gt: 10000 } }, title: { _is: null } },
        },
      }),
    ).toEqual([]);
    expect(
      await find({
        _and: [
          { subtasks: { _some: { estimate: { durationMs: { _gt: 10000 } } } } },
          { subtasks: { _some: { title: { _is: null } } } },
        ],
      }),
    ).toEqual([1]);
  });
});

describe("membership relations", () => {
  it("independent _some tokens find tasks with both tags", async () => {
    const where = {
      _and: [
        { tags: { _some: { tagId: { _in: [100] } } } },
        { tags: { _some: { tagId: { _in: [200] } } } },
      ],
    };
    expect(await find(where)).toEqual([1]);
    // A single condition on one element yields an empty result.
    expect(
      await find({ tags: { _some: { _and: [{ tagId: { _eq: 100 } }, { tagId: { _eq: 200 } }] } } }),
    ).toEqual([]);
  });

  it("independent negations are not merged into one _none", async () => {
    const where = {
      _and: [
        { tags: { _none: { tagId: { _in: [100] } } } },
        { tags: { _none: { tagId: { _in: [300] } } } },
      ],
    };
    expect(await find(where)).toEqual([4, 5]);
  });
});

describe("no duplicates, totalCount and pagination", () => {
  const relay = createRelayQuery(taskQuery, { name: "scoped-task", tieBreaker: "id" });

  it("relation filters and selected join columns never duplicate rows", async () => {
    const where = project({
      _or: [
        { subtasks: { _some: {} } },
        { tags: { _some: {} } },
        { primarySection: { id: { _isNot: null } } },
      ],
    });
    const rows = await taskQuery.execute(getDb(), {
      where,
      select: ["id", "primarySection.title"],
      limit: 50,
    });
    expect(ids(rows)).toEqual([1, 2, 3]);
    expect(await taskQuery.count(getDb(), { where })).toBe(rows.length);
  });

  it("totalCount and pages match the filtered set", async () => {
    const where = project({ _not: { primarySection: { id: { _in: [1] } } } });
    expect(await relay.count(getDb(), { where })).toBe(4);
    const first = await relay.execute(getDb(), { first: 3, where });
    expect(first.edges.map(({ node }) => node.id)).toEqual([2, 3, 4]);
    expect(first.pageInfo.hasNextPage).toBe(true);
    const second = await relay.execute(getDb(), {
      first: 3,
      after: first.pageInfo.endCursor,
      where,
    });
    expect(second.edges.map(({ node }) => node.id)).toEqual([5]);
    expect(second.pageInfo.hasNextPage).toBe(false);
  });
});
