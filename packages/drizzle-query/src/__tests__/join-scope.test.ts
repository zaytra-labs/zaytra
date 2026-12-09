import { describe, expect, it, vi } from "vitest";
import type { SQL } from "drizzle-orm";
import { integer, pgTable, text, timestamp, PgDialect } from "drizzle-orm/pg-core";
import { format } from "sql-formatter";
import { createQuery, createRelayQuery, field, hasMany } from "../index.js";
import { InvalidFilterError, UnknownFieldError } from "../errors.js";
import { sourceProjection } from "../builder/where-projection.js";

const dialect = new PgDialect();

/** Lower-case SQL: Drizzle mixes the case of keywords. */
function render(statement: SQL): { sql: string; params: unknown[] } {
  const query = dialect.sqlToQuery(statement);
  return { sql: query.sql.toLowerCase(), params: query.params };
}

function pretty(statement: SQL): string {
  const query = dialect.sqlToQuery(statement);
  return `${format(query.sql, { language: "postgresql", tabWidth: 2, keywordCase: "upper" })}\n-- Params: ${JSON.stringify(query.params)}`;
}

/** Fragment from `LEFT JOIN` to `WHERE` / `ORDER BY` / `LIMIT`. */
function joinClause(statement: SQL): string {
  const { sql } = render(statement);
  const start = sql.indexOf(" left join ");
  expect(start).toBeGreaterThan(-1);
  const rest = sql.slice(start);
  const end = rest.search(/ (where|order by|limit) /);
  return end === -1 ? rest : rest.slice(0, end);
}

const sections = pgTable("sections", {
  id: integer("id").notNull(),
  projectId: text("project_id").notNull(),
  parentId: integer("parent_id"),
  title: text("title").notNull(),
  deletedAt: timestamp("deleted_at"),
});
const tasks = pgTable("tasks", {
  id: integer("id").notNull(),
  projectId: text("project_id").notNull(),
  primarySectionId: integer("primary_section_id"),
  title: text("title").notNull(),
  subtitle: text("subtitle"),
});
const tags = pgTable("section_tags", {
  sectionId: integer("section_id").notNull(),
  projectId: text("project_id").notNull(),
  label: text("label").notNull(),
});

const tagQuery = createQuery(tags);
const sectionQuery = createQuery(sections)
  .extend({
    tags: hasMany(() => tagQuery, { on: { sectionId: "id", projectId: "projectId" } }),
  })
  .mapWhereField("title", (value) => String(value).toUpperCase());
const scoped = { on: { projectId: "projectId" }, where: { deletedAt: { _is: null } } } as const;
const taskQuery = createQuery(tasks).extend({
  primarySection: field(tasks.primarySectionId).leftJoin(sectionQuery, sections.id, scoped),
});
const plainTaskQuery = createQuery(tasks).extend({
  primarySection: field(tasks.primarySectionId).leftJoin(sectionQuery, sections.id),
});

describe("single join scope", () => {
  it("writes correlation pairs and scope where into ON, not WHERE", () => {
    expect(
      pretty(
        taskQuery.getSql({
          select: ["id"],
          where: { primarySection: { id: { _in: [1, 2] } } },
        }),
      ),
    ).toMatchInlineSnapshot(`
      "SELECT
        "t0_tasks"."id" AS "id"
      FROM
        "tasks" AS "t0_tasks"
        LEFT JOIN "sections" AS "t1_sections" ON (
          "t0_tasks"."primary_section_id" = "t1_sections"."id"
          AND "t0_tasks"."project_id" = "t1_sections"."project_id"
          AND "t1_sections"."deleted_at" IS NULL
        )
      WHERE
        "t1_sections"."id" IN ($1, $2)
      LIMIT
        $3
      OFFSET
        $4
      -- Params: [1,2,20,0]"
    `);
  });

  it("keeps the plain join correlated only by the join column", () => {
    const clause = joinClause(
      plainTaskQuery.getSql({ where: { primarySection: { id: { _in: [1] } } } }),
    );
    expect(clause).toBe(
      ' left join "sections" as "t1_sections" on "t0_tasks"."primary_section_id" = "t1_sections"."id"',
    );
  });

  it("renders the same ON for where, order, select and count paths", () => {
    const fromWhere = joinClause(
      taskQuery.getSql({ where: { primarySection: { title: { _eq: "x" } } } }),
    );
    const fromOrder = joinClause(
      taskQuery.getSql({ order: [{ field: "primarySection.title", direction: "asc" }] }),
    );
    const fromSelect = joinClause(taskQuery.getSql({ select: ["id", "primarySection.title"] }));
    const fromCount = joinClause(
      taskQuery.getCountSql({ where: { primarySection: { id: { _isNot: null } } } }),
    );
    for (const clause of [fromWhere, fromOrder, fromSelect, fromCount]) {
      expect(clause).toContain('"t0_tasks"."project_id" = "t1_sections"."project_id"');
      expect(clause).toContain('"t1_sections"."deleted_at" is null');
    }
    expect(new Set([fromWhere, fromOrder, fromSelect, fromCount]).size).toBe(1);
  });

  it("registers the scoped join once when several paths use it", () => {
    const { sql } = render(
      taskQuery.getSql({
        select: ["id", "primarySection.title"],
        order: [{ field: "primarySection.title", direction: "desc" }],
        where: { primarySection: { id: { _in: [1] } } },
      }),
    );
    expect(sql.match(/left join/g)).toHaveLength(1);
    expect(sql.match(/"t1_sections"\."deleted_at" is null/g)).toHaveLength(1);
  });

  it("compiles _is / _isNot null on the related id against the scoped join", () => {
    const has = render(taskQuery.getSql({ where: { primarySection: { id: { _isNot: null } } } }));
    const hasNot = render(taskQuery.getSql({ where: { primarySection: { id: { _is: null } } } }));
    expect(has.sql).toContain('where "t1_sections"."id" is not null');
    expect(hasNot.sql).toContain('where "t1_sections"."id" is null');
    expect(has.sql).toContain('"t1_sections"."deleted_at" is null');
  });

  it("compiles «not one of» as _not over the positive predicate with IS NOT TRUE", () => {
    const { sql } = render(
      taskQuery.getSql({ where: { _not: { primarySection: { id: { _in: [1] } } } } }),
    );
    expect(sql).toContain('where ("t1_sections"."id" in ($1)) is not true');
    expect(sql).not.toContain("not in");
  });

  it("applies the target where mappers to the scope where", () => {
    const query = createQuery(tasks).extend({
      primarySection: field(tasks.primarySectionId).leftJoin(sectionQuery, sections.id, {
        where: { title: { _eq: "search" } },
      }),
    });
    const { sql, params } = render(query.getSql({ select: ["id", "primarySection.title"] }));
    expect(sql).toContain('and "t1_sections"."title" = $1');
    expect(params[0]).toBe("SEARCH");
  });

  it("supports logical operators and hasMany relations inside the scope", () => {
    const query = createQuery(tasks).extend({
      primarySection: field(tasks.primarySectionId).leftJoin(sectionQuery, sections.id, {
        on: { projectId: "projectId" },
        where: {
          _or: [{ deletedAt: { _is: null } }, { parentId: { _gt: 0 } }],
          tags: { _some: { label: { _eq: "visible" } } },
        },
      }),
    });
    expect(pretty(query.getSql({ select: ["id", "primarySection.title"] }))).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."id" AS "id",
          "t1_sections"."title" AS "primarySection.title"
        FROM
          "tasks" AS "t0_tasks"
          LEFT JOIN "sections" AS "t1_sections" ON (
            "t0_tasks"."primary_section_id" = "t1_sections"."id"
            AND "t0_tasks"."project_id" = "t1_sections"."project_id"
            AND (
              (
                "t1_sections"."deleted_at" IS NULL
                OR "t1_sections"."parent_id" > $1
              )
              AND EXISTS (
                SELECT
                  1
                FROM
                  "section_tags" AS "sq1_t0_section_tags"
                WHERE
                  (
                    "sq1_t0_section_tags"."project_id" = "t1_sections"."project_id"
                    AND "sq1_t0_section_tags"."section_id" = "t1_sections"."id"
                    AND "sq1_t0_section_tags"."label" = $2
                  )
              )
            )
          )
        LIMIT
          $3
        OFFSET
          $4
        -- Params: [0,"visible",20,0]"
      `);
  });

  it("allocates distinct subquery aliases for scope and user relations", () => {
    const query = createQuery(tasks).extend({
      primarySection: field(tasks.primarySectionId).leftJoin(sectionQuery, sections.id, {
        where: { tags: { _some: {} } },
      }),
    });
    const { sql } = render(
      query.getSql({ where: { primarySection: { tags: { _none: { label: { _eq: "x" } } } } } }),
    );
    expect(sql).toContain('"sq1_t0_section_tags"');
    expect(sql).toContain('"sq2_t0_section_tags"');
  });

  it("puts the scope into ON for inner, right and full joins too", () => {
    for (const kind of ["innerJoin", "rightJoin", "fullJoin"] as const) {
      const query = createQuery(tasks).extend({
        primarySection: field(tasks.primarySectionId)[kind](sectionQuery, sections.id, scoped),
      });
      const { sql } = render(query.getSql({ select: ["id", "primarySection.title"] }));
      expect(sql).toMatch(
        /join "sections" as "t1_sections" on \("t0_tasks"\."primary_section_id" = "t1_sections"\."id" and "t0_tasks"\."project_id" = "t1_sections"\."project_id" and "t1_sections"\."deleted_at" is null\)/,
      );
      expect(sql).not.toContain("where");
    }
  });

  it("applies the scope to joins inside hasMany subqueries", () => {
    const owners = createQuery(sections).extend({
      tasks: hasMany(() => taskQuery, { on: { primarySectionId: "id" } }),
    });
    const { sql } = render(
      owners.getSql({
        where: { tasks: { _some: { primarySection: { title: { _eq: "a" } } } } },
      }),
    );
    expect(sql).toContain(
      'left join "sections" as "sq1_t1_sections" on ("sq1_t0_tasks"."primary_section_id" = "sq1_t1_sections"."id" and "sq1_t0_tasks"."project_id" = "sq1_t1_sections"."project_id" and "sq1_t1_sections"."deleted_at" is null)',
    );
  });

  it("does not share a cached schema between joins with different scopes", () => {
    const first = createQuery(tasks).extend({
      primarySection: field(tasks.primarySectionId).leftJoin(sectionQuery, sections.id, {
        where: { title: { _eq: "a" } },
      }),
    });
    const second = createQuery(tasks).extend({
      primarySection: field(tasks.primarySectionId).leftJoin(sectionQuery, sections.id, {
        where: { title: { _eq: "b" } },
      }),
    });
    const third = createQuery(tasks).extend({
      primarySection: field(tasks.primarySectionId).leftJoin(sectionQuery, sections.id, {
        on: { projectId: "projectId" },
      }),
    });
    const select = ["id", "primarySection.title"] as const;
    expect(render(first.getSql({ select: [...select] })).params[0]).toBe("A");
    expect(render(second.getSql({ select: [...select] })).params[0]).toBe("B");
    expect(joinClause(third.getSql({ select: [...select] }))).not.toContain("title");
    expect(first.getSchema()).not.toBe(second.getSchema());
    expect(first.getSchema()).not.toBe(third.getSchema());
    expect(plainTaskQuery.getSchema()).not.toBe(third.getSchema());
  });

  it("snapshots the scope where at declaration time", () => {
    const where = { title: { _in: ["a"] } };
    const query = createQuery(tasks).extend({
      primarySection: field(tasks.primarySectionId).leftJoin(sectionQuery, sections.id, {
        where,
      }),
    });
    where.title._in.push("b");
    (where as { title: unknown }).title = { _eq: "c" };
    expect(render(query.getSql({ select: ["id", "primarySection.title"] })).params).toEqual([
      "A",
      20,
      0,
    ]);
  });

  it("ignores undefined pairs and null scope where", () => {
    const query = createQuery(tasks).extend({
      primarySection: field(tasks.primarySectionId).leftJoin(sectionQuery, sections.id, {
        on: { projectId: undefined },
        where: null as never,
      }),
    });
    expect(joinClause(query.getSql({ select: ["id", "primarySection.title"] }))).toBe(
      ' left join "sections" as "t1_sections" on "t0_tasks"."primary_section_id" = "t1_sections"."id"',
    );
  });

  it("drops an empty scope where from ON", () => {
    const query = createQuery(tasks).extend({
      primarySection: field(tasks.primarySectionId).leftJoin(sectionQuery, sections.id, {
        on: { projectId: "projectId" },
        where: { title: undefined, _and: [] },
      }),
    });
    expect(joinClause(query.getSql({ select: ["id", "primarySection.title"] }))).toBe(
      ' left join "sections" as "t1_sections" on ("t0_tasks"."primary_section_id" = "t1_sections"."id" and "t0_tasks"."project_id" = "t1_sections"."project_id")',
    );
  });

  describe("validation", () => {
    const build = (options: object) =>
      createQuery(tasks)
        .extend({
          primarySection: field(tasks.primarySectionId).leftJoin(
            sectionQuery,
            sections.id,
            options as never,
          ),
        })
        .getSql({ select: ["id", "primarySection.title"] });

    it("rejects unknown target fields in on", () => {
      expect(() => build({ on: { missing: "projectId" } })).toThrow(InvalidFilterError);
      expect(() => build({ on: { missing: "projectId" } })).toThrow(
        "primarySection.join.on.missing",
      );
    });

    it("rejects unknown owner fields in on", () => {
      expect(() => build({ on: { projectId: "missing" } })).toThrow(
        'Unavailable scalar field "missing"',
      );
    });

    it("rejects relation fields used as correlation pairs", () => {
      expect(() => build({ on: { projectId: "primarySection" } })).toThrow(InvalidFilterError);
    });

    it("rejects unknown fields in the scope where", () => {
      expect(() => build({ where: { missing: 1 } })).toThrow(UnknownFieldError);
    });

    it("rejects nested single relations in the scope where", () => {
      const nested = createQuery(sections).extend({
        parent: field(sections.parentId).leftJoin(createQuery(sections), sections.id),
      });
      expect(() =>
        createQuery(tasks)
          .extend({
            primarySection: field(tasks.primarySectionId).leftJoin(nested, sections.id, {
              where: { parent: { id: { _eq: 1 } } },
            }),
          })
          .getSql({ select: ["id", "primarySection.title"] }),
      ).toThrow("Join scope cannot reference nested single relations");
    });

    it("rejects subquery descriptors in the scope where", () => {
      expect(() => build({ where: { _exists: tagQuery.subquery() } })).toThrow(
        "Join scope cannot contain subquery descriptors",
      );
      expect(() =>
        build({ where: { id: { _in: tagQuery.subquery({ select: "sectionId" }) } } }),
      ).toThrow("Join scope cannot contain subquery descriptors");
      expect(() => build({ where: { _not: { _exists: tagQuery.subquery() } } })).toThrow(
        "Join scope cannot contain subquery descriptors",
      );
    });

    it("validates lazily, so declarations with circular targets stay possible", () => {
      expect(() =>
        createQuery(tasks).extend({
          primarySection: field(tasks.primarySectionId).leftJoin(sectionQuery, sections.id, {
            on: { missing: "projectId" } as never,
          }),
        }),
      ).not.toThrow();
    });
  });

  it("resolves the scope once per join declaration", () => {
    const mapper = vi.fn((value: unknown) => value);
    const target = createQuery(sections).mapWhereField("title", mapper);
    const query = createQuery(tasks).extend({
      primarySection: field(tasks.primarySectionId).leftJoin(target, sections.id, {
        where: { title: { _eq: "a" } },
      }),
    });
    query.getSql({ select: ["id", "primarySection.title"] });
    query.getSql({ where: { primarySection: { id: { _eq: 1 } } } });
    query.getCountSql({ where: { primarySection: { id: { _eq: 1 } } } });
    expect(mapper).toHaveBeenCalledOnce();
  });

  it("includes the scope in the cursor source projection", () => {
    const projection = (query: { getSchema(): unknown }) =>
      JSON.stringify(sourceProjection(query.getSchema() as never));
    expect(projection(taskQuery)).toContain('"deletedAt"');
    expect(projection(taskQuery)).not.toBe(projection(plainTaskQuery));

    const relay = createRelayQuery(taskQuery, { name: "p", tieBreaker: "id" });
    const plainRelay = createRelayQuery(plainTaskQuery, { name: "p", tieBreaker: "id" });
    expect(() => relay.getSql({ first: 1 })).not.toThrow();
    expect(() => plainRelay.getSql({ first: 1 })).not.toThrow();
  });
});

describe("_not compiles to IS NOT TRUE", () => {
  it("wraps a single condition", () => {
    expect(
      pretty(
        taskQuery.getSql({
          select: ["id"],
          where: { _not: { subtitle: { _containsi: "red" } } },
        }),
      ),
    ).toMatchInlineSnapshot(`
        "SELECT
          "t0_tasks"."id" AS "id"
        FROM
          "tasks" AS "t0_tasks"
        WHERE
          ("t0_tasks"."subtitle" ILIKE $1) IS NOT TRUE
        LIMIT
          $2
        OFFSET
          $3
        -- Params: ["%red%",20,0]"
      `);
  });

  it("wraps the conjunction of several conditions", () => {
    const { sql } = render(
      taskQuery.getSql({ where: { _not: { title: { _eq: "a" }, subtitle: { _eq: "b" } } } }),
    );
    expect(sql).toContain(
      'where (("t0_tasks"."title" = $1 and "t0_tasks"."subtitle" = $2)) is not true',
    );
  });

  it("nests with _or, _and and itself", () => {
    const { sql } = render(
      taskQuery.getSql({
        where: {
          _or: [{ _not: { _not: { title: { _eq: "a" } } } }, { _and: [{ _not: { id: 1 } }] }],
        },
      }),
    );
    expect(sql).toContain(
      'where ((("t0_tasks"."title" = $1) is not true) is not true or ("t0_tasks"."id" = $2) is not true)',
    );
  });

  it("skips an empty _not", () => {
    const { sql } = render(taskQuery.getSql({ where: { _not: {} } }));
    expect(sql).not.toContain("where");
  });

  it("negates hasMany quantifiers inside the element condition", () => {
    const owners = createQuery(sections).extend({
      tasks: hasMany(() => taskQuery, { on: { primarySectionId: "id" } }),
    });
    const { sql } = render(
      owners.getSql({ where: { tasks: { _some: { _not: { title: { _containsi: "x" } } } } } }),
    );
    expect(sql).toContain('and ("sq1_t0_tasks"."title" ilike $1) is not true');
  });
});

describe("join scope projection cycles", () => {
  it("stops at ancestors when the scope relation leads back to the owner", () => {
    // oxlint-disable-next-line typescript/no-explicit-any
    let ownerQuery: any;
    const target = createQuery(sections).extend({
      tasks: hasMany(() => ownerQuery, { on: { primarySectionId: "id" } }),
    });
    ownerQuery = createQuery(tasks).extend({
      primarySection: field(tasks.primarySectionId).leftJoin(target, sections.id, {
        where: { tasks: { _some: { title: { _eq: "a" } } } },
      }),
    });
    expect(() => sourceProjection(ownerQuery.getSchema())).not.toThrow();
    const relay = createRelayQuery(ownerQuery, { name: "cycle", tieBreaker: "id" });
    expect(() => relay.getSql({ first: 1 })).not.toThrow();
  });
});
