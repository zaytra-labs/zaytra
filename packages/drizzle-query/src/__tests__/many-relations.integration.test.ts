import { beforeAll, beforeEach, describe, expect, expectTypeOf, it } from "vitest";
import { pgSchema, integer, text, PgDialect } from "drizzle-orm/pg-core";
import {
  createCursorQuery,
  createQuery,
  createRelayQuery,
  field,
  hasMany,
  type InferRelayInput,
} from "../index.js";
import { InvalidFilterError } from "../errors.js";
import { getClient, getDb } from "./test/setup.js";

const scope = pgSchema("many_relation_tests");
const sections = scope.table("sections", {
  id: integer("id").notNull(),
  projectId: text("project_id").notNull(),
  title: text("title").notNull(),
});
const tasks = scope.table("tasks", {
  id: integer("id").notNull(),
  projectId: text("project_id").notNull(),
  sectionId: integer("section_id"),
  title: text("title").notNull(),
});
const subtasks = scope.table("subtasks", {
  id: integer("id").notNull(),
  projectId: text("project_id").notNull(),
  taskId: integer("task_id").notNull(),
  durationMs: integer("duration_ms"),
  deleted: integer("deleted").notNull(),
});
const estimates = scope.table("estimates", {
  subtaskId: integer("subtask_id").notNull(),
  durationMs: integer("duration_ms").notNull(),
});

const estimateQuery = createQuery(estimates);
const subtaskQuery = createQuery(subtasks)
  .extend({ estimate: field(subtasks.id).leftJoin(estimateQuery, estimates.subtaskId) })
  .mapWhereFields({ id: (value) => Number(String(value).replace("subtask:", "")) });
const taskQuery = createQuery(tasks)
  .defaultOrder({ field: "id", direction: "asc" })
  .extend({
    subtasks: hasMany(() => subtaskQuery, {
      on: { taskId: "id", projectId: "projectId" },
      where: { deleted: { _eq: 0 } },
    }),
  });
const sectionQuery = createQuery(sections)
  .defaultOrder({ field: "id", direction: "asc" })
  .extend({
    tasks: hasMany(taskQuery, { on: { sectionId: "id", projectId: "projectId" } }),
  });
const taskRelay = createRelayQuery(taskQuery, { name: "task", tieBreaker: "id" });
const taskWithSection = taskQuery.extend({
  section: field(tasks.sectionId).leftJoin(sectionQuery, sections.id),
});

beforeAll(async () => {
  await getClient().exec(`
    CREATE SCHEMA many_relation_tests;
    CREATE TABLE many_relation_tests.sections (id int NOT NULL, project_id text NOT NULL, title text NOT NULL);
    CREATE TABLE many_relation_tests.tasks (id int NOT NULL, project_id text NOT NULL, section_id int, title text NOT NULL);
    CREATE TABLE many_relation_tests.subtasks (id int NOT NULL, project_id text NOT NULL, task_id int NOT NULL, duration_ms int, deleted int NOT NULL);
    CREATE TABLE many_relation_tests.estimates (subtask_id int NOT NULL, duration_ms int NOT NULL);
  `);
});

beforeEach(async () => {
  await getClient().exec(`
    TRUNCATE many_relation_tests.sections, many_relation_tests.tasks,
      many_relation_tests.subtasks, many_relation_tests.estimates;
    INSERT INTO many_relation_tests.sections VALUES
      (1, 'one', 'Archive'), (2, 'one', 'Search'), (3, 'two', 'Archive');
    INSERT INTO many_relation_tests.tasks VALUES
      (1, 'one', 1, 'schema'),
      (2, 'one', 1, 'hotfix'),
      (3, 'one', 2, 'bugfix'),
      (4, 'one', NULL, 'no subtasks'),
      (5, 'two', 3, 'foreign');
    INSERT INTO many_relation_tests.subtasks VALUES
      (10, 'one', 1, 50, 0),
      (11, 'one', 1, 150, 0),
      (20, 'one', 2, 200, 0),
      (21, 'one', 2, NULL, 0),
      (30, 'one', 3, 500, 1),
      (31, 'one', 3, 80, 0),
      (50, 'two', 5, 900, 0),
      (51, 'two', 1, 900, 0);
    INSERT INTO many_relation_tests.estimates VALUES (10, 50), (11, 150), (20, 200), (31, 80), (50, 900);
  `);
});

const ids = (rows: { id: number }[]) => rows.map((row) => row.id);
const project = (where: object) => ({ _and: [{ projectId: { _eq: "one" } }, where] });

describe("hasMany relation filters", () => {
  it("_some matches tasks with at least one matching row in the same tenant", async () => {
    const where = project({ subtasks: { _some: { durationMs: { _gt: 100 } } } });
    // Subtask 51 belongs to another project, subtask 30 is hidden by the relation condition.
    expect(ids(await taskQuery.execute(getDb(), { where }))).toEqual([1, 2]);
    expect(await taskQuery.count(getDb(), { where })).toBe(2);
  });

  it("_some with an empty condition checks existence of related rows", async () => {
    const where = project({ subtasks: { _some: {} } });
    expect(ids(await taskQuery.execute(getDb(), { where }))).toEqual([1, 2, 3]);
  });

  it("_none excludes tasks that have a matching row", async () => {
    const where = project({ subtasks: { _none: { durationMs: { _gt: 100 } } } });
    expect(ids(await taskQuery.execute(getDb(), { where }))).toEqual([3, 4]);
  });

  it("_every treats NULL as a violation and is vacuously true without rows", async () => {
    const where = project({ subtasks: { _every: { durationMs: { _gte: 50 } } } });
    // Task 2 has a subtask with NULL, the deleted subtask of task 3 is not counted,
    // task 4 has no subtasks.
    expect(ids(await taskQuery.execute(getDb(), { where }))).toEqual([1, 3, 4]);
    expect(
      ids(await taskQuery.execute(getDb(), { where: project({ subtasks: { _every: {} } }) })),
    ).toEqual([1, 2, 3, 4]);
  });

  it("combines quantifiers, logical operators and joins inside the relation", async () => {
    const where = project({
      _or: [
        { subtasks: { _some: { estimate: { durationMs: { _lt: 100 } } } } },
        { title: { _eq: "hotfix" } },
      ],
      subtasks: { _none: { durationMs: { _is: null } } },
    });
    expect(ids(await taskQuery.execute(getDb(), { where }))).toEqual([1, 3]);
  });

  it("applies target where mappers inside the quantifier", async () => {
    const where = project({ subtasks: { _some: { id: { _in: ["subtask:20"] } } } });
    expect(ids(await taskQuery.execute(getDb(), { where }))).toEqual([2]);
  });

  it("correlates against the JOIN scope and nests relations", async () => {
    const bySection = project({
      section: { tasks: { _some: { subtasks: { _some: { durationMs: { _gt: 100 } } } } } },
    });
    // Section 1 contains tasks 1 and 2 with subtasks whose estimate is greater than 100.
    expect(ids(await taskWithSection.execute(getDb(), { where: bySection }))).toEqual([1, 2]);

    const sectionsWhere = {
      projectId: "one",
      tasks: { _some: { subtasks: { _some: { durationMs: { _gt: 100 } } } } },
    };
    expect(ids(await sectionQuery.execute(getDb(), { where: sectionsWhere }))).toEqual([1]);
  });

  it("SC-16sn SC-oes6: nested conditions do not combine rows of different elements", async () => {
    const find = async (task: object) =>
      ids(await sectionQuery.execute(getDb(), { where: project({ tasks: { _some: task } }) }));
    const estimated = (durationMs: number) => ({
      subtasks: { _some: { durationMs: { _eq: durationMs } } },
    });
    // The subtask of 200 belongs to task "hotfix", another task of the same section is "schema".
    expect(await find({ title: { _eq: "hotfix" }, ...estimated(200) })).toEqual([1]);
    expect(await find({ title: { _eq: "schema" }, ...estimated(200) })).toEqual([]);
    // Task 1 has subtask 10 of 50 and subtask 11 of 150.
    const subtask = (id: number) => ({
      subtasks: { _some: { id: { _eq: id }, durationMs: { _gt: 100 } } },
    });
    expect(await find(subtask(11))).toEqual([1]);
    expect(await find(subtask(10))).toEqual([]);
  });

  it("supports relay pagination and distinguishes filters in the cursor hash", async () => {
    const relay = taskRelay;
    const where = project({ subtasks: { _some: { durationMs: { _gt: 100 } } } });
    const page = await relay.execute(getDb(), { first: 1, where });
    expect(page.edges.map((edge) => edge.node.id)).toEqual([1]);
    const next = await relay.execute(getDb(), { first: 1, after: page.pageInfo.endCursor!, where });
    expect(next.edges.map((edge) => edge.node.id)).toEqual([2]);

    const cursor = createCursorQuery(taskQuery, { tieBreaker: "id" });
    const hash = (value: object) =>
      cursor.getSql({ limit: 1, direction: "forward", where: value }).meta.filtersHash;
    expect(hash({ subtasks: { _some: { durationMs: { _gt: 1 } } } })).not.toBe(
      hash({ subtasks: { _every: { durationMs: { _gt: 1 } } } }),
    );
  });

  it("returns each owner once regardless of the number of matching rows", async () => {
    const where = project({ subtasks: { _some: { durationMs: { _gt: 0 } } } });
    // Task 1 has two matching subtasks; EXISTS does not multiply rows.
    expect(ids(await taskQuery.execute(getDb(), { where }))).toEqual([1, 2, 3]);
    expect(await taskQuery.count(getDb(), { where })).toBe(3);
  });

  it("SC-mqc7: 25 owners with three matching rows each fill two pages without repeats", async () => {
    await getClient().exec(`
      INSERT INTO many_relation_tests.tasks SELECT n, 'one', NULL, 'bulk' FROM generate_series(101, 125) n;
      INSERT INTO many_relation_tests.subtasks
        SELECT n * 10 + k, 'one', n, 100 + k, 0 FROM generate_series(101, 125) n, generate_series(1, 3) k;
    `);
    const where = project({
      title: { _eq: "bulk" },
      subtasks: { _some: { durationMs: { _gt: 100 } } },
    });
    const first = await taskRelay.execute(getDb(), { first: 20, where });
    const second = await taskRelay.execute(getDb(), {
      first: 20,
      after: first.pageInfo.endCursor!,
      where,
    });
    expect(first.edges).toHaveLength(20);
    expect(second.edges).toHaveLength(5);
    expect([...first.edges, ...second.edges].map(({ node }) => node.id)).toEqual(
      Array.from({ length: 25 }, (_, index) => 101 + index),
    );
    expect(await taskRelay.count(getDb(), { where })).toBe(25);
  });

  it("negates relation filters with _not and combines quantifiers with AND", async () => {
    expect(
      ids(
        await taskQuery.execute(getDb(), {
          where: project({ _not: { subtasks: { _some: { durationMs: { _gt: 100 } } } } }),
        }),
      ),
    ).toEqual([3, 4]);
    expect(
      ids(
        await taskQuery.execute(getDb(), {
          where: project({
            subtasks: {
              _some: { durationMs: { _gt: 100 } },
              _every: { durationMs: { _gte: 50 } },
            },
          }),
        }),
      ),
    ).toEqual([1]);
  });

  it("_every treats a missing LEFT JOIN row as a violation", async () => {
    const where = project({ subtasks: { _every: { estimate: { durationMs: { _gt: 0 } } } } });
    // Subtask 21 has no estimate, so task 2 does not pass.
    expect(ids(await taskQuery.execute(getDb(), { where }))).toEqual([1, 3, 4]);
  });

  it("SC-q6j0: does not see rows of another tenant or rows hidden by the relation scope", async () => {
    // Subtask 51 references task 1 but belongs to project two.
    expect(
      ids(
        await taskQuery.execute(getDb(), {
          where: project({ subtasks: { _some: { durationMs: { _eq: 900 } } } }),
        }),
      ),
    ).toEqual([]);
    // Subtask 30 is deleted and is not counted by any quantifier.
    expect(
      ids(
        await taskQuery.execute(getDb(), {
          where: project({ subtasks: { _some: { durationMs: { _eq: 500 } } } }),
        }),
      ),
    ).toEqual([]);
    // Neither of them violates "no such subtask".
    expect(
      ids(
        await taskQuery.execute(getDb(), {
          where: project({ subtasks: { _none: { durationMs: { _in: [500, 900] } } } }),
        }),
      ),
    ).toEqual([1, 2, 3, 4]);
    expect(
      ids(
        await taskQuery.execute(getDb(), {
          where: {
            projectId: "two",
            subtasks: { _some: { durationMs: { _eq: 900 } } },
          },
        }),
      ),
    ).toEqual([5]);
  });

  it("paginates with cursor queries and relay batches", async () => {
    const cursor = createCursorQuery(taskQuery, { tieBreaker: "id" });
    const where = project({ subtasks: { _some: { durationMs: { _gt: 0 } } } });
    const first = await cursor.execute(getDb(), { limit: 2, direction: "forward", where });
    expect(ids(first.items)).toEqual([1, 2]);
    expect(first.hasMore).toBe(true);
    const second = await cursor.execute(getDb(), {
      limit: 2,
      direction: "forward",
      cursor: first.endCursor!,
      where,
    });
    expect(ids(second.items)).toEqual([3]);
    const back = await cursor.execute(getDb(), {
      limit: 1,
      direction: "backward",
      cursor: second.startCursor!,
      where,
    });
    expect(ids(back.items)).toEqual([2]);
    expect(second.filtersChanged).toBe(false);
    // The cursor is bound to the filter: when the quantifier changes, pagination starts over.
    const changed = await cursor.execute(getDb(), {
      limit: 2,
      direction: "forward",
      cursor: first.endCursor!,
      where: project({ subtasks: { _none: { durationMs: { _gt: 0 } } } }),
    });
    expect(changed.filtersChanged).toBe(true);
    expect(ids(changed.items)).toEqual([4]);

    const pages = await taskRelay.executeBatch(getDb(), [
      { first: 5, where },
      { first: 5, where: project({ subtasks: { _none: {} } }) },
      { first: 5, where: project({ subtasks: { _every: { durationMs: { _gt: 100 } } } }) },
    ]);
    expect(
      pages.map((page) => {
        if (page instanceof Error) {
          throw page;
        }
        return page.edges.map((edge) => edge.node.id);
      }),
    ).toEqual([[1, 2, 3], [4], [4]]);
    expect(
      await taskRelay.countBatch(getDb(), [
        { where },
        { where: project({ subtasks: { _none: {} } }) },
      ]),
    ).toEqual([3, 1]);
  });

  it("keeps relations out of select fields and generated snapshots", () => {
    expect(taskQuery.getSnapshot().fields).not.toContain("subtasks");
    expect(taskQuery.getSchema().getField("subtasks")).toBeUndefined();

    type Input = InferRelayInput<typeof taskRelay>;
    expectTypeOf<NonNullable<Input["where"]>>().toHaveProperty("subtasks");
    expectTypeOf<NonNullable<Input["select"]>[number]>().not.toEqualTypeOf<"subtasks">();

    type Where = NonNullable<Input["where"]>;
    const typed: Where = {
      subtasks: { _some: { estimate: { durationMs: { _gt: 1 } } }, _none: null },
    };
    // @ts-expect-error the field does not exist on the relation target
    const unknownField: Where = { subtasks: { _some: { missing: 1 } } };
    // @ts-expect-error a relation is not a scalar field
    const scalar: Where = { subtasks: { _eq: 1 } };
    expect([typed, unknownField, scalar]).toHaveLength(3);
  });

  it("rejects malformed relation filters", () => {
    expect(() => taskQuery.getSql({ where: { subtasks: { _any: {} } as never } })).toThrow(
      InvalidFilterError,
    );
    expect(() => taskQuery.getSql({ where: { subtasks: { durationMs: 1 } as never } })).toThrow(
      InvalidFilterError,
    );
    expect(() => taskQuery.getSql({ where: { subtasks: 1 as never } })).toThrow(InvalidFilterError);
    expect(() => createQuery(tasks).extend({ id: field(tasks.id) })).toThrow(
      'Field "id" is already defined',
    );
  });

  it("renders a correlated EXISTS with the trusted scope", () => {
    const query = taskQuery.getSql({
      where: { subtasks: { _every: { durationMs: { _gt: 1 } } } },
    });
    const { sql: statement } = new PgDialect().sqlToQuery(query);
    expect(statement).toContain("not exists (");
    expect(statement).toContain('"sq1_t0_subtasks"."task_id" = "t0_tasks"."id"');
    expect(statement).toContain('"sq1_t0_subtasks"."project_id" = "t0_tasks"."project_id"');
    expect(statement).toContain("IS NOT TRUE");
  });
});
