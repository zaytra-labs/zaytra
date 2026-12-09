import { describe, expect, it, vi } from "vitest";
import type { SQL } from "drizzle-orm";
import { integer, pgTable, text } from "drizzle-orm/pg-core";
import { format } from "sql-formatter";
import { PgDialect } from "drizzle-orm/pg-core";
import {
  createCursorQuery,
  createQuery,
  createRelayQuery,
  field,
  generateGraphQLTypes,
  generateOrderByInputType,
  generateWhereInputType,
  hasMany,
} from "../index.js";
import { InvalidFilterError } from "../errors.js";
import { transformWhereInput, type WhereFieldMapperScope } from "../where-transform.js";

const dialect = new PgDialect();

function toSql(statement: SQL): string {
  const query = dialect.sqlToQuery(statement);
  return `${format(query.sql, { language: "postgresql", tabWidth: 2, keywordCase: "upper" })}\n-- Params: ${JSON.stringify(query.params)}`;
}

const sections = pgTable("sections", {
  id: integer("id").notNull(),
  projectId: text("project_id").notNull(),
  title: text("title").notNull(),
});
const tasks = pgTable("tasks", {
  id: integer("id").notNull(),
  projectId: text("project_id").notNull(),
  sectionId: integer("section_id"),
  title: text("title").notNull(),
});
const subtasks = pgTable("subtasks", {
  id: integer("id").notNull(),
  projectId: text("project_id").notNull(),
  taskId: integer("task_id").notNull(),
  durationMs: integer("duration_ms"),
  deleted: integer("deleted").notNull(),
});
const estimates = pgTable("estimates", {
  subtaskId: integer("subtask_id").notNull(),
  durationMs: integer("duration_ms").notNull(),
});

const estimateQuery = createQuery(estimates);
const subtaskQuery = createQuery(subtasks)
  .extend({ estimate: field(subtasks.id).leftJoin(estimateQuery, estimates.subtaskId) })
  .mapWhereFields({ id: (value) => Number(String(value).replace("subtask:", "")) });
const taskQuery = createQuery(tasks)
  .maxLimit(50)
  .defaultLimit(10)
  .defaultOrder({ field: "id", direction: "asc" })
  .extend({
    subtasks: hasMany(() => subtaskQuery, {
      on: { taskId: "id", projectId: "projectId" },
      where: { deleted: { _eq: 0 } },
    }),
  });
const sectionQuery = createQuery(sections).extend({
  tasks: hasMany(taskQuery, { on: { sectionId: "id", projectId: "projectId" } }),
});
const taskWithSection = taskQuery.extend({
  section: field(tasks.sectionId).leftJoin(sectionQuery, sections.id),
});

const select = ["id"] as const;
const sqlOf = (where: unknown) =>
  toSql(taskQuery.getSql({ select: [...select], where: where as never }));

describe("hasMany()", () => {
  it("accepts a builder or a lazy target and keeps only defined correlation pairs", () => {
    const lazy = hasMany(() => subtaskQuery, {
      on: { taskId: "id", projectId: undefined },
    });
    const direct = hasMany(subtaskQuery, { on: { taskId: "id" } });
    expect(lazy.many.target()).toBe(subtaskQuery);
    expect(direct.many.target()).toBe(subtaskQuery);
    expect(lazy.many.on).toEqual({ taskId: "id" });
    expect(Object.isFrozen(lazy.many.on)).toBe(true);
    expect("where" in lazy.many).toBe(false);
  });

  it("requires at least one correlation pair", () => {
    expect(() => hasMany(subtaskQuery, { on: {} })).toThrow(
      "hasMany requires at least one correlation pair",
    );
  });
});

describe("FluentQueryBuilder.extend()", () => {
  it("adds fields without mutating the source builder and keeps configuration", async () => {
    const base = createQuery(tasks).maxLimit(5).defaultLimit(2);
    const extended = base.extend({
      subtasks: hasMany(subtaskQuery, { on: { taskId: "id" } }),
    });
    expect(base.getWhereMapperScope().many).toEqual({});
    expect(Object.keys(extended.getWhereMapperScope().many ?? {})).toEqual(["subtasks"]);
    expect(extended.getSnapshot().config).toMatchObject({ maxLimit: 5, defaultLimit: 2 });
    await expect(extended.execute({ execute: vi.fn() }, { limit: 6 })).rejects.toThrow(
      "exceeds maximum allowed limit 5",
    );
  });

  it("rejects redefinition of an existing field", () => {
    expect(() => taskQuery.extend({ title: field(tasks.title) })).toThrow(
      'Field "title" is already defined',
    );
    expect(() =>
      taskQuery.extend({ subtasks: hasMany(subtaskQuery, { on: { taskId: "id" } }) }),
    ).toThrow('Field "subtasks" is already defined');
  });

  it("keeps relations out of snapshots, schemas and default selects", () => {
    expect(taskQuery.getSnapshot().fields).toEqual(["id", "projectId", "sectionId", "title"]);
    expect(taskQuery.getSchema().getField("subtasks")).toBeUndefined();
    expect(toSql(taskQuery.getSql())).not.toContain("subtasks");
  });

  it("exposes the target source in the mapper scope lazily", () => {
    const target = vi.fn(() => subtaskQuery);
    const query = createQuery(tasks).extend({
      subtasks: hasMany(target, { on: { taskId: "id" }, where: { deleted: 0 } }),
    });
    const scope = query.getWhereMapperScope();
    expect(target).not.toHaveBeenCalled();
    const relation = scope.many!.subtasks();
    expect(relation.source.schema).toBe(subtaskQuery.getSchema());
    expect(relation.on).toEqual({ taskId: "id" });
    expect(relation.where).toEqual({ deleted: 0 });
  });
});

describe("transformWhereInput with relations", () => {
  const scope: WhereFieldMapperScope = taskQuery.getWhereMapperScope();

  it("maps values inside every quantifier with the target mappers", () => {
    expect(
      transformWhereInput(
        {
          subtasks: {
            _some: { id: "subtask:1" },
            _every: { id: { _in: ["subtask:2"] } },
            _none: { _or: [{ id: { _eq: "subtask:3" } }] },
          },
        },
        scope,
      ),
    ).toEqual({
      subtasks: {
        _some: { id: 1 },
        _every: { id: { _in: [2] } },
        _none: { _or: [{ id: { _eq: 3 } }] },
      },
    });
  });

  it("preserves identity when nothing is mapped and ignores unknown keys", () => {
    const where = { subtasks: { _some: { durationMs: 1 }, _none: null, _other: { id: "x" } } };
    expect(transformWhereInput(where, scope)).toBe(where);
  });

  it("maps relations nested in logical operators and joins", () => {
    const joined = taskWithSection.getWhereMapperScope();
    expect(
      transformWhereInput(
        {
          _and: [{ section: { tasks: { _some: { subtasks: { _some: { id: "subtask:7" } } } } } }],
        },
        joined,
      ),
    ).toEqual({
      _and: [{ section: { tasks: { _some: { subtasks: { _some: { id: 7 } } } } } }],
    });
  });
});

describe("relation filter SQL", () => {
  it("renders _some as a correlated EXISTS with the trusted scope", () => {
    expect(sqlOf({ subtasks: { _some: { durationMs: { _gt: 100 } } } })).toMatchInlineSnapshot(`
      "SELECT
        "t0_tasks"."id" AS "id"
      FROM
        "tasks" AS "t0_tasks"
      WHERE
        EXISTS (
          SELECT
            1
          FROM
            "subtasks" AS "sq1_t0_subtasks"
          WHERE
            (
              "sq1_t0_subtasks"."project_id" = "t0_tasks"."project_id"
              AND "sq1_t0_subtasks"."task_id" = "t0_tasks"."id"
              AND "sq1_t0_subtasks"."deleted" = $1
              AND "sq1_t0_subtasks"."duration_ms" > $2
            )
        )
      ORDER BY
        "t0_tasks"."id" ASC
      LIMIT
        $3
      OFFSET
        $4
      -- Params: [0,100,10,0]"
    `);
  });

  it("renders _none as NOT EXISTS", () => {
    expect(sqlOf({ subtasks: { _none: { durationMs: { _gt: 100 } } } })).toMatchInlineSnapshot(`
      "SELECT
        "t0_tasks"."id" AS "id"
      FROM
        "tasks" AS "t0_tasks"
      WHERE
        NOT EXISTS (
          SELECT
            1
          FROM
            "subtasks" AS "sq1_t0_subtasks"
          WHERE
            (
              "sq1_t0_subtasks"."project_id" = "t0_tasks"."project_id"
              AND "sq1_t0_subtasks"."task_id" = "t0_tasks"."id"
              AND "sq1_t0_subtasks"."deleted" = $1
              AND "sq1_t0_subtasks"."duration_ms" > $2
            )
        )
      ORDER BY
        "t0_tasks"."id" ASC
      LIMIT
        $3
      OFFSET
        $4
      -- Params: [0,100,10,0]"
    `);
  });

  it("renders _every as NOT EXISTS over rows whose condition is not TRUE", () => {
    expect(sqlOf({ subtasks: { _every: { durationMs: { _gt: 100 } } } })).toMatchInlineSnapshot(`
      "SELECT
        "t0_tasks"."id" AS "id"
      FROM
        "tasks" AS "t0_tasks"
      WHERE
        NOT EXISTS (
          SELECT
            1
          FROM
            "subtasks" AS "sq1_t0_subtasks"
          WHERE
            (
              "sq1_t0_subtasks"."project_id" = "t0_tasks"."project_id"
              AND "sq1_t0_subtasks"."task_id" = "t0_tasks"."id"
              AND "sq1_t0_subtasks"."deleted" = $1
              AND ("sq1_t0_subtasks"."duration_ms" > $2) IS NOT TRUE
            )
        )
      ORDER BY
        "t0_tasks"."id" ASC
      LIMIT
        $3
      OFFSET
        $4
      -- Params: [0,100,10,0]"
    `);
  });

  it("combines several quantifiers with AND and skips empty ones", () => {
    const statement = sqlOf({
      subtasks: { _some: {}, _every: {}, _none: null },
    });
    expect(statement).toMatchInlineSnapshot(`
      "SELECT
        "t0_tasks"."id" AS "id"
      FROM
        "tasks" AS "t0_tasks"
      WHERE
        EXISTS (
          SELECT
            1
          FROM
            "subtasks" AS "sq1_t0_subtasks"
          WHERE
            (
              "sq1_t0_subtasks"."project_id" = "t0_tasks"."project_id"
              AND "sq1_t0_subtasks"."task_id" = "t0_tasks"."id"
              AND "sq1_t0_subtasks"."deleted" = $1
            )
        )
      ORDER BY
        "t0_tasks"."id" ASC
      LIMIT
        $2
      OFFSET
        $3
      -- Params: [0,10,0]"
    `);
    expect(sqlOf({ subtasks: { _every: {} } })).toBe(sqlOf({}));
    expect(sqlOf({ subtasks: null })).toBe(sqlOf({}));
  });

  it("renders joins inside the relation subquery", () => {
    expect(sqlOf({ subtasks: { _some: { estimate: { durationMs: { _lt: 10 } } } } }))
      .toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."id" AS "id"
        FROM
          "tasks" AS "t0_tasks"
        WHERE
          EXISTS (
            SELECT
              1
            FROM
              "subtasks" AS "sq1_t0_subtasks"
              LEFT JOIN "estimates" AS "sq1_t1_estimates" ON "sq1_t0_subtasks"."id" = "sq1_t1_estimates"."subtask_id"
            WHERE
              (
                "sq1_t0_subtasks"."project_id" = "t0_tasks"."project_id"
                AND "sq1_t0_subtasks"."task_id" = "t0_tasks"."id"
                AND "sq1_t0_subtasks"."deleted" = $1
                AND "sq1_t1_estimates"."duration_ms" < $2
              )
          )
        ORDER BY
          "t0_tasks"."id" ASC
        LIMIT
          $3
        OFFSET
          $4
        -- Params: [0,10,10,0]"
      `);
  });

  it("correlates with the JOIN alias and allocates unique scopes for nested relations", () => {
    expect(
      toSql(
        taskWithSection.getSql({
          select: ["id"],
          where: {
            section: { tasks: { _some: { subtasks: { _some: { durationMs: 1 } } } } },
            subtasks: { _none: { durationMs: 2 } },
          },
        }),
      ),
    ).toMatchInlineSnapshot(`
      "SELECT
        "t0_tasks"."id" AS "id"
      FROM
        "tasks" AS "t0_tasks"
        LEFT JOIN "sections" AS "t1_sections" ON "t0_tasks"."section_id" = "t1_sections"."id"
      WHERE
        (
          EXISTS (
            SELECT
              1
            FROM
              "tasks" AS "sq1_t0_tasks"
            WHERE
              (
                "sq1_t0_tasks"."project_id" = "t1_sections"."project_id"
                AND "sq1_t0_tasks"."section_id" = "t1_sections"."id"
                AND EXISTS (
                  SELECT
                    1
                  FROM
                    "subtasks" AS "sq2_t0_subtasks"
                  WHERE
                    (
                      "sq2_t0_subtasks"."project_id" = "sq1_t0_tasks"."project_id"
                      AND "sq2_t0_subtasks"."task_id" = "sq1_t0_tasks"."id"
                      AND "sq2_t0_subtasks"."deleted" = $1
                      AND "sq2_t0_subtasks"."duration_ms" = $2
                    )
                )
              )
          )
          AND NOT EXISTS (
            SELECT
              1
            FROM
              "subtasks" AS "sq3_t0_subtasks"
            WHERE
              (
                "sq3_t0_subtasks"."project_id" = "t0_tasks"."project_id"
                AND "sq3_t0_subtasks"."task_id" = "t0_tasks"."id"
                AND "sq3_t0_subtasks"."deleted" = $3
                AND "sq3_t0_subtasks"."duration_ms" = $4
              )
          )
        )
      ORDER BY
        "t0_tasks"."id" ASC
      LIMIT
        $5
      OFFSET
        $6
      -- Params: [0,1,0,2,10,0]"
    `);
  });

  it("works under _not and _or", () => {
    expect(
      sqlOf({
        _or: [{ title: "x" }, { _not: { subtasks: { _some: { durationMs: 1 } } } }],
      }),
    ).toMatchInlineSnapshot(`
      "SELECT
        "t0_tasks"."id" AS "id"
      FROM
        "tasks" AS "t0_tasks"
      WHERE
        (
          "t0_tasks"."title" = $1
          OR (
            EXISTS (
              SELECT
                1
              FROM
                "subtasks" AS "sq1_t0_subtasks"
              WHERE
                (
                  "sq1_t0_subtasks"."project_id" = "t0_tasks"."project_id"
                  AND "sq1_t0_subtasks"."task_id" = "t0_tasks"."id"
                  AND "sq1_t0_subtasks"."deleted" = $2
                  AND "sq1_t0_subtasks"."duration_ms" = $3
                )
            )
          ) IS NOT TRUE
        )
      ORDER BY
        "t0_tasks"."id" ASC
      LIMIT
        $4
      OFFSET
        $5
      -- Params: ["x",0,1,10,0]"
    `);
  });

  it("is applied to COUNT", () => {
    expect(
      toSql(taskQuery.getCountSql({ where: { subtasks: { _some: { durationMs: { _gt: 1 } } } } })),
    ).toMatchInlineSnapshot(`
      "SELECT
        COUNT(*) AS count
      FROM
        "tasks" AS "t0_tasks"
      WHERE
        EXISTS (
          SELECT
            1
          FROM
            "subtasks" AS "sq1_t0_subtasks"
          WHERE
            (
              "sq1_t0_subtasks"."project_id" = "t0_tasks"."project_id"
              AND "sq1_t0_subtasks"."task_id" = "t0_tasks"."id"
              AND "sq1_t0_subtasks"."deleted" = $1
              AND "sq1_t0_subtasks"."duration_ms" > $2
            )
        )
      -- Params: [0,1]"
    `);
  });

  it("resolves relations of a runtime subquery source", () => {
    const outer = createQuery(sections);
    expect(
      toSql(
        outer.getSql({
          select: ["id"],
          where: {
            _exists: taskQuery.subquery({
              correlate: { sectionId: outer.ref("id") },
              where: { subtasks: { _some: { durationMs: 3 } } },
            }),
          },
        }),
      ),
    ).toMatchInlineSnapshot(`
      "SELECT
        "t0_sections"."id" AS "id"
      FROM
        "sections" AS "t0_sections"
      WHERE
        EXISTS (
          SELECT
            1
          FROM
            "tasks" AS "sq1_t0_tasks"
          WHERE
            (
              "sq1_t0_tasks"."section_id" = "t0_sections"."id"
              AND EXISTS (
                SELECT
                  1
                FROM
                  "subtasks" AS "sq2_t0_subtasks"
                WHERE
                  (
                    "sq2_t0_subtasks"."project_id" = "sq1_t0_tasks"."project_id"
                    AND "sq2_t0_subtasks"."task_id" = "sq1_t0_tasks"."id"
                    AND "sq2_t0_subtasks"."deleted" = $1
                    AND "sq2_t0_subtasks"."duration_ms" = $2
                  )
              )
            )
        )
      LIMIT
        $3
      OFFSET
        $4
      -- Params: [0,3,20,0]"
    `);
  });
});

describe("relation filter validation", () => {
  it.each([
    [{ subtasks: 1 }, "where.subtasks"],
    [{ subtasks: [] }, "where.subtasks"],
    [{ subtasks: { durationMs: 1 } }, "where.subtasks.durationMs"],
    [{ subtasks: { _any: {} } }, "where.subtasks._any"],
    [{ subtasks: { _some: { missing: 1 } } }, "where.subtasks._some.missing"],
    [{ subtasks: { _some: { durationMs: { _bad: 1 } } } }, "where.subtasks._some.durationMs._bad"],
    [{ _and: [{ subtasks: { _some: 1 } }] }, "where._and[0].subtasks._some"],
  ])("rejects %j", (where, path) => {
    let error: unknown;
    try {
      taskQuery.getSql({ where: where as never });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(Error);
    expect(String((error as Error).message)).toContain(path);
  });

  it("rejects descriptors in place of a relation filter", () => {
    expect(() =>
      taskQuery.getSql({ where: { subtasks: subtaskQuery.subquery() as never } }),
    ).toThrow(InvalidFilterError);
  });

  it("validates correlation fields when the relation is used", () => {
    const badTarget = createQuery(tasks).extend({
      subtasks: hasMany(subtaskQuery, { on: { missing: "id" } as never }),
    });
    const badOwner = createQuery(tasks).extend({
      subtasks: hasMany(subtaskQuery, { on: { taskId: "missing" } }),
    });
    const joinedOwner = taskWithSection.extend({
      other: hasMany(subtaskQuery, { on: { taskId: "section.id" } }),
    });
    expect(() => badTarget.getSql()).not.toThrow();
    const cases = [
      [badTarget, "subtasks"],
      [badOwner, "subtasks"],
      [joinedOwner, "other"],
    ] as const;
    for (const [query, key] of cases) {
      expect(() =>
        (query as typeof badTarget).getSql({ where: { [key]: { _some: {} } } as never }),
      ).toThrow(`where.${key}.on.`);
    }
  });

  it("counts relations towards the subquery depth limit", () => {
    const base = createQuery(tasks);
    const recursive = base.extend({
      children: hasMany((): typeof base => recursive as never, { on: { sectionId: "id" } }),
    });
    const nest = (depth: number): Record<string, unknown> =>
      depth === 0 ? {} : { children: { _some: nest(depth - 1) } };
    expect(() => recursive.getSql({ where: nest(5) as never })).not.toThrow();
    expect(() => recursive.getSql({ where: nest(6) as never })).toThrow("Maximum subquery depth 5");
    expect(() => recursive.maxSubqueryDepth(6).getSql({ where: nest(6) as never })).not.toThrow();
    expect(() =>
      createRelayQuery(taskQuery.maxSubqueryDepth(0)).getSql({
        first: 1,
        where: { subtasks: { _some: {} } },
      }),
    ).toThrow("Maximum subquery depth 0");
  });
});

describe("cursor identity", () => {
  const cursor = createCursorQuery(taskQuery, { tieBreaker: "id" });
  const hash = (where: unknown) =>
    cursor.getSql({ limit: 1, direction: "forward", where: where as never }).meta.filtersHash;

  it("distinguishes quantifiers, conditions and relations", () => {
    const hashes = [
      hash({ subtasks: { _some: { durationMs: 1 } } }),
      hash({ subtasks: { _none: { durationMs: 1 } } }),
      hash({ subtasks: { _every: { durationMs: 1 } } }),
      hash({ subtasks: { _some: { durationMs: 2 } } }),
      hash({ subtasks: { _some: {} } }),
      hash({}),
    ];
    expect(new Set(hashes).size).toBe(hashes.length);
  });

  it("is stable for equivalent inputs after mapping", () => {
    expect(hash({ subtasks: { _some: { id: "subtask:1" } } })).toBe(
      hash({ subtasks: { _some: { id: 1 } } }),
    );
  });
});

describe("GraphQL generation for relations", () => {
  it("emits nested where inputs and quantifier filters for named relations", () => {
    expect(
      generateWhereInputType(taskWithSection, "Task", {
        includeDescriptions: false,
        excludeFields: ["projectId"],
        relationTypes: { section: "Section", subtasks: "TaskSubtask" },
      }),
    ).toMatchInlineSnapshot(`
      "input TaskWhereInput {
        _and: [TaskWhereInput!]
        _or: [TaskWhereInput!]
        _not: TaskWhereInput
        id: IntFilter
        sectionId: IntFilter
        title: StringFilter
        subtasks: TaskSubtasksRelationFilter
        section: SectionWhereInput
      }

      input TaskSubtasksRelationFilter {
        _some: TaskSubtaskWhereInput
        _every: TaskSubtaskWhereInput
        _none: TaskSubtaskWhereInput
      }"
    `);
  });

  it("omits unnamed or excluded relations and never sorts by relations", () => {
    const where = generateWhereInputType(taskWithSection, "Task", {
      includeDescriptions: false,
      excludeFields: ["subtasks"],
      relationTypes: { subtasks: "TaskSubtask" },
    });
    expect(where).not.toContain("section:");
    expect(where).not.toContain("subtasks:");
    expect(where).toContain("sectionId: IntFilter");
    expect(where).not.toContain("RelationFilter");

    const order = generateOrderByInputType(taskWithSection, "Task", {
      includeDescriptions: false,
      relationTypes: { section: "Section", subtasks: "TaskSubtask" },
    });
    expect(order).not.toMatch(/\b(section|subtasks)\b/);
    expect(order).toContain("sectionId");
  });

  it("includes relations in the combined type definitions and relay builders", () => {
    const relay = createRelayQuery(taskWithSection, { tieBreaker: "id" });
    const types = generateGraphQLTypes(relay, "Task", {
      includeBaseTypes: false,
      includeDescriptions: false,
      relationTypes: { section: "Section", subtasks: "TaskSubtask" },
    });
    expect(types.fields).toEqual(["id", "projectId", "sectionId", "title"]);
    expect(types.whereInput).toContain("section: SectionWhereInput");
    expect(types.whereInput).toContain("subtasks: TaskSubtasksRelationFilter");
    expect(types.typeDefs).toContain("input TaskSubtasksRelationFilter {");
  });
});
