import { describe, expect, it, vi } from "vitest";
import { PgDialect, integer, pgTable, text } from "drizzle-orm/pg-core";
import {
  MAX_IN_VALUES,
  MAX_LOGICAL_DEPTH,
  MAX_LOGICAL_NODES,
  MAX_SUBQUERY_DEPTH,
  MAX_WHERE_CONDITIONS,
  WHERE_LIMITS,
  checkWhereLimits,
  collectWhereStats,
  formatWhereLimitViolation,
} from "../limits/index.js";
import {
  createCursorQuery,
  createQuery,
  createRelayQuery,
  field,
  hasMany,
  WhereLimitExceededError,
  assertWhereLimits,
  trusted,
} from "../index.js";
import { InvalidFilterError, QueryBuilderError } from "../errors.js";

const sections = pgTable("sections", {
  id: integer("id").notNull(),
  parentId: integer("parent_id"),
  title: text("title"),
});
const tasks = pgTable("tasks", {
  id: integer("id").notNull(),
  sectionId: integer("section_id"),
  title: text("title"),
});

// oxlint-disable-next-line typescript/no-explicit-any
const nestedQuery: any = createQuery(sections).extend({
  children: hasMany(() => nestedQuery, { on: { parentId: "id" } }),
});
const sectionQuery = createQuery(sections);
const siblingQuery = createQuery(tasks);
const taskQuery = createQuery(tasks).extend({
  section: field(tasks.sectionId).leftJoin(sectionQuery, sections.id, {
    // A trusted service scope condition is not checked against user limits.
    where: { id: { _notIn: Array.from({ length: 150 }, (_, index) => index) } },
  }),
  siblings: hasMany(() => siblingQuery, {
    on: { sectionId: "sectionId" },
    where: { id: { _in: Array.from({ length: 150 }, (_, index) => index) } },
  }),
});

const conditions = (count: number) =>
  Object.fromEntries(Array.from({ length: count }, (_, index) => [`f${index}`, index]));
const values = (count: number) => Array.from({ length: count }, (_, index) => index);
/** An `_and` chain of the given depth. */
const nested = (depth: number): object =>
  depth === 0 ? { title: "x" } : { _and: [nested(depth - 1)] };

describe("limit constants", () => {
  it("match the plan", () => {
    expect(MAX_WHERE_CONDITIONS).toBe(100);
    expect(MAX_IN_VALUES).toBe(100);
    expect(MAX_LOGICAL_NODES).toBe(50);
    expect(MAX_LOGICAL_DEPTH).toBe(6);
    expect(MAX_SUBQUERY_DEPTH).toBe(5);
    expect(WHERE_LIMITS).toEqual({
      maxConditions: 100,
      maxInValues: 100,
      maxLogicalNodes: 50,
      maxLogicalDepth: 6,
    });
    expect(Object.isFrozen(WHERE_LIMITS)).toBe(true);
  });
});

describe("collectWhereStats", () => {
  it("counts each field operator and shorthand as a condition", () => {
    expect(
      collectWhereStats({
        title: "x",
        createdAt: new Date(),
        estimate: { durationMs: { _gt: 1, _lt: 10 } },
        id: { _in: [1, 2, 3] },
      }),
    ).toEqual({ conditions: 5, logicalNodes: 0, logicalDepth: 0, maxInValues: 3 });
  });

  it("skips nullish operands except _is / _isNot null", () => {
    expect(
      collectWhereStats({
        title: null,
        handle: undefined,
        id: { _eq: null, _in: undefined },
        deletedAt: { _is: null },
        section: { id: { _isNot: null } },
      }).conditions,
    ).toBe(2);
  });

  it("counts logical nodes and their maximal nesting depth", () => {
    expect(
      collectWhereStats({
        _and: [{ _or: [{ a: 1 }, { _not: { b: 2 } }] }, { c: 3 }],
        _not: { d: 4 },
      }),
    ).toEqual({ conditions: 4, logicalNodes: 4, logicalDepth: 3, maxInValues: 0 });
  });

  it("walks hasMany quantifiers without counting them as logical nodes", () => {
    expect(
      collectWhereStats({
        subtasks: {
          _some: {
            _or: [{ capacity: { _some: { available: { _gt: 0 } } } }, { title: "x" }],
          },
          _none: {},
          _every: { id: { _notIn: [1, 2] } },
        },
      }),
    ).toEqual({ conditions: 3, logicalNodes: 1, logicalDepth: 1, maxInValues: 2 });
  });

  it("counts empty existence quantifiers as zero conditions", () => {
    expect(collectWhereStats({ subtasks: { _some: {} }, tags: { _none: {} } })).toEqual({
      conditions: 0,
      logicalNodes: 0,
      logicalDepth: 0,
      maxInValues: 0,
    });
  });

  it("treats subquery descriptors as opaque", () => {
    const descriptor = sectionQuery.subquery({ where: conditions(200) as never });
    expect(
      collectWhereStats({ _exists: descriptor, _notExists: descriptor, id: { _in: descriptor } }),
    ).toEqual({ conditions: 1, logicalNodes: 0, logicalDepth: 0, maxInValues: 0 });
  });

  it("ignores non-object input", () => {
    for (const input of [null, undefined, 1, "x", [], new Date()]) {
      expect(collectWhereStats(input).conditions).toBe(0);
    }
  });

  it("does not loop on cyclic input", () => {
    const cyclic: Record<string, unknown> = { title: "x" };
    cyclic._and = [cyclic];
    expect(collectWhereStats(cyclic)).toEqual({
      conditions: 1,
      logicalNodes: 1,
      logicalDepth: 1,
      maxInValues: 0,
    });
  });
});

describe("checkWhereLimits", () => {
  it("accepts values exactly at every limit", () => {
    expect(checkWhereLimits(conditions(MAX_WHERE_CONDITIONS))).toBeNull();
    expect(checkWhereLimits({ id: { _in: values(MAX_IN_VALUES) } })).toBeNull();
    expect(checkWhereLimits({ id: { _notIn: values(MAX_IN_VALUES) } })).toBeNull();
    expect(checkWhereLimits(nested(MAX_LOGICAL_DEPTH))).toBeNull();
    expect(
      checkWhereLimits({
        _and: Array.from({ length: MAX_LOGICAL_NODES - 1 }, () => ({ _not: {} })),
      }),
    ).toBeNull();
  });

  it("rejects too many conditions at the first excess", () => {
    expect(checkWhereLimits(conditions(MAX_WHERE_CONDITIONS + 1))).toEqual({
      limit: "conditions",
      max: 100,
      actual: 101,
      path: "where.f100",
    });
  });

  it("counts conditions across nested relations and logical nodes", () => {
    const where = {
      _or: [conditions(60), { subtasks: { _some: conditions(41) } }],
    };
    expect(checkWhereLimits(where)).toMatchObject({
      limit: "conditions",
      path: "where._or[1].subtasks._some.f40",
    });
  });

  it("rejects too many values in one _in or _notIn", () => {
    expect(checkWhereLimits({ subtasks: { _some: { id: { _in: values(101) } } } })).toEqual({
      limit: "inValues",
      max: 100,
      actual: 101,
      path: "where.subtasks._some.id._in",
    });
    expect(checkWhereLimits({ id: { _notIn: values(101) } })).toMatchObject({
      limit: "inValues",
      path: "where.id._notIn",
    });
  });

  it("limits each _in separately", () => {
    expect(checkWhereLimits({ a: { _in: values(100) }, b: { _in: values(100) } })).toBeNull();
  });

  it("does not apply the _in limit to other array operators", () => {
    expect(checkWhereLimits({ estimate: { _between: values(101) } })).toBeNull();
  });

  it("rejects too many logical nodes", () => {
    const where = { _and: Array.from({ length: MAX_LOGICAL_NODES }, () => ({ _not: {} })) };
    expect(checkWhereLimits(where)).toEqual({
      limit: "logicalNodes",
      max: 50,
      actual: 51,
      path: "where._and[49]._not",
    });
  });

  it("rejects too deep logical nesting, including through relations", () => {
    expect(checkWhereLimits(nested(MAX_LOGICAL_DEPTH + 1))).toEqual({
      limit: "logicalDepth",
      max: 6,
      actual: 7,
      path: "where._and[0]._and[0]._and[0]._and[0]._and[0]._and[0]._and",
    });
    const throughRelation = {
      _or: [{ subtasks: { _some: nested(MAX_LOGICAL_DEPTH) } }],
    };
    expect(checkWhereLimits(throughRelation)).toMatchObject({ limit: "logicalDepth", actual: 7 });
  });

  it("accepts custom limits", () => {
    expect(checkWhereLimits({ a: 1, b: 2 }, { maxConditions: 1 })).toMatchObject({
      limit: "conditions",
      max: 1,
    });
    expect(checkWhereLimits(conditions(150), { maxConditions: 200 })).toBeNull();
  });

  it("formats violations", () => {
    expect(
      formatWhereLimitViolation({ limit: "inValues", max: 100, actual: 101, path: "where.id._in" }),
    ).toBe("Too many values in _in: 101 > 100 at where.id._in");
  });
});

describe("server enforcement", () => {
  const tooMany = { id: { _in: values(MAX_IN_VALUES + 1) } };

  it("rejects the where before building SQL", () => {
    const error = (() => {
      try {
        taskQuery.getSql({ where: tooMany });
      } catch (caught) {
        return caught;
      }
    })();
    expect(error).toBeInstanceOf(WhereLimitExceededError);
    expect(error).toBeInstanceOf(QueryBuilderError);
    expect(error).toMatchObject({
      code: "WHERE_LIMIT_EXCEEDED",
      limit: "inValues",
      max: 100,
      actual: 101,
      path: "where.id._in",
    });
  });

  it("SC-goiw: rejects before execution in every entrypoint", async () => {
    const db = { execute: vi.fn(async () => []) };
    await expect(taskQuery.execute(db, { where: tooMany })).rejects.toThrow(
      WhereLimitExceededError,
    );
    await expect(taskQuery.count(db, { where: tooMany })).rejects.toThrow(WhereLimitExceededError);
    expect(() => taskQuery.getCountSql({ where: tooMany })).toThrow(WhereLimitExceededError);

    const relay = createRelayQuery(taskQuery, { name: "limits", tieBreaker: "id" });
    await expect(relay.execute(db, { first: 1, where: tooMany })).rejects.toThrow(
      WhereLimitExceededError,
    );
    await expect(relay.count(db, { where: tooMany })).rejects.toThrow(WhereLimitExceededError);
    expect(await relay.executeBatch(db, [{ first: 1, where: tooMany }])).toEqual([
      expect.any(WhereLimitExceededError),
    ]);
    expect(await relay.countBatch(db, [{ where: tooMany }])).toEqual([
      expect.any(WhereLimitExceededError),
    ]);

    const cursor = createCursorQuery(taskQuery, { name: "limits", tieBreaker: "id" });
    await expect(
      cursor.execute(db, { limit: 1, direction: "forward", where: tooMany }),
    ).rejects.toThrow(WhereLimitExceededError);

    expect(db.execute).not.toHaveBeenCalled();
  });

  it("SC-d09r SC-noii: checks every limit kind on the server", () => {
    expect(() => taskQuery.getSql({ where: conditions(101) as never })).toThrow(
      /Too many field conditions: 101 > 100/,
    );
    expect(() =>
      taskQuery.getSql({
        where: { _and: Array.from({ length: 50 }, () => ({ _not: { title: "x" } })) },
      }),
    ).toThrow(/Too many logical operators: 51 > 50/);
    expect(() => taskQuery.getSql({ where: nested(7) as never })).toThrow(
      /nested too deeply: 7 > 6/,
    );
  });

  it("does not count trusted relation and join scopes", () => {
    expect(() =>
      taskQuery.getSql({
        where: {
          section: { title: "x" },
          siblings: { _some: { title: "y" } },
          id: { _in: values(100) },
        },
      }),
    ).not.toThrow();
  });

  it("does not count server-built cursor conditions", async () => {
    const relay = createRelayQuery(taskQuery, { name: "limits", tieBreaker: "id" });
    const orderBy = [
      { field: "title", direction: "asc" },
      { field: "sectionId", direction: "desc" },
    ] as never;
    const where = nested(MAX_LOGICAL_DEPTH) as never;
    const db = { execute: vi.fn(async () => [{ id: 1, title: "a", sectionId: 2 }]) };
    const page = await relay.execute(db, { first: 1, orderBy, where });
    expect(page.pageInfo.endCursor).toBeTruthy();
    // The cursor condition adds its own _or / _and on top of the user depth of 6.
    expect(() =>
      relay.getSql({ first: 1, after: page.pageInfo.endCursor!, orderBy, where }),
    ).not.toThrow();
  });
});

describe("trusted service conditions", () => {
  const userWhere = nested(MAX_LOGICAL_DEPTH) as never;
  const projectScope = { _and: [{ sectionId: { _eq: 1 } }, { title: { _neq: "hidden" } }] };

  it("does not count scope and keeps user where at the limit", async () => {
    const db = { execute: vi.fn(async () => [{ count: 0 }]) };
    expect(() => taskQuery.getSql({ where: userWhere, scope: projectScope })).not.toThrow();
    await expect(taskQuery.count(db, { where: userWhere, scope: projectScope })).resolves.toBe(0);

    const relay = createRelayQuery(taskQuery, { name: "limits", tieBreaker: "id" });
    expect(() => relay.getSql({ first: 1, where: userWhere, scope: projectScope })).not.toThrow();
    expect(() => relay.getCountSql({ where: userWhere, scope: projectScope })).not.toThrow();

    const cursor = createCursorQuery(taskQuery, { name: "limits", tieBreaker: "id" });
    expect(() =>
      cursor.getSql({ limit: 1, direction: "forward", where: userWhere, scope: projectScope }),
    ).not.toThrow();
  });

  it("still checks user where next to scope", () => {
    expect(() =>
      taskQuery.getSql({ where: nested(MAX_LOGICAL_DEPTH + 1) as never, scope: projectScope }),
    ).toThrow(WhereLimitExceededError);
  });

  it("combines scope with where through AND", () => {
    const { sql } = new PgDialect().sqlToQuery(
      taskQuery.getSql({ where: { title: "user" }, scope: { sectionId: { _eq: 7 } } }),
    );
    expect(sql).toMatch(/"section_id" = \$\d+ and .*"title" = \$\d+/i);
  });

  it("uses scope alone when where is absent", () => {
    const { params } = new PgDialect().sqlToQuery(
      taskQuery.getCountSql({ scope: { sectionId: { _eq: 7 } } }),
    );
    expect(params).toContain(7);
  });

  it("includes scope in the cursor filter hash", async () => {
    const relay = createRelayQuery(taskQuery, { name: "limits", tieBreaker: "id" });
    const db = { execute: vi.fn(async () => [{ id: 1 }, { id: 2 }]) };
    const page = await relay.execute(db, { first: 1, scope: { sectionId: { _eq: 1 } } });
    // A cursor of another scope belongs to another set of rows.
    await expect(
      relay.execute(db, {
        first: 1,
        after: page.pageInfo.endCursor,
        scope: { sectionId: { _eq: 2 } },
      }),
    ).rejects.toThrow(/does not belong/);
    await expect(
      relay.execute(db, {
        first: 1,
        after: page.pageInfo.endCursor,
        scope: { sectionId: { _eq: 1 } },
      }),
    ).resolves.toBeTruthy();
  });

  it("skips nodes marked with trusted()", () => {
    const ids = trusted({ id: { _in: values(MAX_IN_VALUES + 50) } });
    expect(checkWhereLimits(ids)).toBeNull();
    expect(checkWhereLimits({ _not: ids, title: "x" })).toBeNull();
    expect(() => taskQuery.getSql({ where: ids })).not.toThrow();
    // A copy does not inherit the mark.
    expect(checkWhereLimits({ ...ids })).toMatchObject({ limit: "inValues" });
  });

  it("assertWhereLimits throws the server error", () => {
    expect(() => assertWhereLimits({ id: { _in: values(MAX_IN_VALUES + 1) } })).toThrow(
      WhereLimitExceededError,
    );
    expect(() => assertWhereLimits({ id: { _in: values(MAX_IN_VALUES) } })).not.toThrow();
  });
});

describe("subquery depth", () => {
  const chain = (depth: number): object =>
    depth === 0 ? { title: "x" } : { children: { _some: chain(depth - 1) } };

  it("defaults maxSubqueryDepth to MAX_SUBQUERY_DEPTH", () => {
    expect(() => nestedQuery.getSql({ where: chain(MAX_SUBQUERY_DEPTH) as never })).not.toThrow();
    expect(() => nestedQuery.getSql({ where: chain(MAX_SUBQUERY_DEPTH + 1) as never })).toThrow(
      InvalidFilterError,
    );
    expect(() => nestedQuery.getSql({ where: chain(MAX_SUBQUERY_DEPTH + 1) as never })).toThrow(
      `Maximum subquery depth ${MAX_SUBQUERY_DEPTH} exceeded`,
    );
  });

  it("is applied to relay and cursor builders too", () => {
    const relay = createRelayQuery(nestedQuery, { name: "depth", tieBreaker: "id" });
    expect(() => relay.getSql({ first: 1, where: chain(MAX_SUBQUERY_DEPTH + 1) as never })).toThrow(
      "Maximum subquery depth",
    );
  });
});

describe("limits entrypoint", () => {
  it("has no runtime imports, so Admin can load it without Drizzle", async () => {
    const { readFile } = await import("node:fs/promises");
    const source = await readFile(new URL("../limits/index.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/^\s*import\s/m);
    expect(source).not.toMatch(/\brequire\(/);
  });

  it("is exported as @zaytra/drizzle-query/limits", async () => {
    const { readFile } = await import("node:fs/promises");
    const manifest = JSON.parse(
      await readFile(new URL("../../package.json", import.meta.url), "utf8"),
    ) as { exports: Record<string, { types: string; import: string }> };
    expect(manifest.exports["./limits"]).toEqual({
      types: "./dist/limits/index.d.ts",
      import: "./dist/limits/index.js",
    });
  });
});
