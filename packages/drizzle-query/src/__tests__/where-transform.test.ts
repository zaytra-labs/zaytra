import { describe, expect, it, vi } from "vitest";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { createCursorQuery, createQuery, createRelayQuery, field } from "../index.js";
import { encode } from "../cursor/cursor.js";
import { transformWhereInput, type WhereFieldMapperScope } from "../where-transform.js";
import { sections, tasks, translations } from "./test/setup.js";

const dialect = new PgDialect();

function sqlParams(sqlObj: SQL): unknown[] {
  return dialect.sqlToQuery(sqlObj).params;
}

function mapperScope(scope: Partial<WhereFieldMapperScope>): WhereFieldMapperScope {
  return {
    mappers: {},
    relations: {},
    ...scope,
  };
}

describe("transformWhereInput", () => {
  it("maps shorthand field filter", () => {
    const where = { id: "gid" };
    const mapped = transformWhereInput(
      where,
      mapperScope({
        mappers: {
          id: (value) => `db:${String(value)}`,
        },
      }),
    );

    expect(mapped).toEqual({ id: "db:gid" });
  });

  it("maps default scalar and array operators", () => {
    const where = {
      id: {
        _eq: "eq",
        _neq: "neq",
        _in: ["in-1", "in-2"],
        _notIn: ["not-in"],
      },
    };

    const mapped = transformWhereInput(
      where,
      mapperScope({
        mappers: {
          id: (value) => `db:${String(value)}`,
        },
      }),
    );

    expect(mapped).toEqual({
      id: {
        _eq: "db:eq",
        _neq: "db:neq",
        _in: ["db:in-1", "db:in-2"],
        _notIn: ["db:not-in"],
      },
    });
  });

  it("maps nested _and, _or, and _not filters", () => {
    const where = {
      _or: [
        { id: { _eq: "a" } },
        {
          _and: [{ id: { _in: ["b"] } }, { _not: { id: { _neq: "c" } } }],
        },
      ],
    };

    const mapped = transformWhereInput(
      where,
      mapperScope({
        mappers: {
          id: (value) => `db:${String(value)}`,
        },
      }),
    );

    expect(mapped).toEqual({
      _or: [
        { id: { _eq: "db:a" } },
        {
          _and: [{ id: { _in: ["db:b"] } }, { _not: { id: { _neq: "db:c" } } }],
        },
      ],
    });
  });

  it("inherits mapper scope from joined relation builders", () => {
    const contexts: string[] = [];
    const sectionScope = mapperScope({
      mappers: {
        parentId: (value, context) => {
          contexts.push(`${context.path}:${context.operator}`);
          return `section:${String(value)}`;
        },
      },
    });
    const taskScope = mapperScope({
      mappers: {
        id: (value) => `task:${String(value)}`,
      },
      relations: {
        section: () => sectionScope,
      },
    });

    const mapped = transformWhereInput(
      {
        id: { _eq: "task-gid" },
        section: { parentId: { _eq: "section-gid" } },
      },
      taskScope,
    );

    expect(mapped).toEqual({
      id: { _eq: "task:task-gid" },
      section: { parentId: { _eq: "section:section-gid" } },
    });
    expect(contexts).toEqual(["section.parentId:_eq"]);
  });

  it("does not map the same leaf name in another joined scope without a mapper", () => {
    const sectionScope = mapperScope({
      mappers: {
        id: (value) => `section:${String(value)}`,
      },
    });
    const subtaskScope = mapperScope({});
    const taskScope = mapperScope({
      mappers: {
        id: (value) => `task:${String(value)}`,
      },
      relations: {
        section: () => sectionScope,
        subtask: () => subtaskScope,
      },
    });

    const mapped = transformWhereInput(
      {
        id: "task-gid",
        section: { id: "section-gid" },
        subtask: { id: "subtask-gid" },
      },
      taskScope,
    );

    expect(mapped).toEqual({
      id: "task:task-gid",
      section: { id: "section:section-gid" },
      subtask: { id: "subtask-gid" },
    });
  });

  it("rejects invalid scalar field objects before calling a mapper", () => {
    const mapper = vi.fn((value: unknown) => `db:${String(value)}`);
    const where = { id: { value: "gid" } };
    expect(() => transformWhereInput(where, mapperScope({ mappers: { id: mapper } }))).toThrow(
      "id.value",
    );
    expect(mapper).not.toHaveBeenCalled();
  });

  it("does not map _is or _isNot by default", () => {
    const mapper = vi.fn((value: unknown) => `db:${String(value)}`);
    const where = {
      id: {
        _eq: "gid",
        _is: null,
        _isNot: null,
      },
    };

    const mapped = transformWhereInput(
      where,
      mapperScope({
        mappers: { id: mapper },
      }),
    );

    expect(mapped).toEqual({
      id: {
        _eq: "db:gid",
        _is: null,
        _isNot: null,
      },
    });
    expect(mapper).toHaveBeenCalledTimes(1);
  });

  it("maps nullish operator values only when the operator is explicit", () => {
    const mapper = vi.fn((value: unknown) => (value === null ? "mapped-null" : value));
    const where = {
      id: {
        _eq: "gid",
        _is: null,
      },
    };

    const mapped = transformWhereInput(
      where,
      mapperScope({
        mappers: {
          id: {
            map: mapper,
            operators: ["_is"],
          },
        },
      }),
    );

    expect(mapped).toEqual({
      id: {
        _eq: "gid",
        _is: "mapped-null",
      },
    });
    expect(mapper).toHaveBeenCalledOnce();
  });

  it("preserves structural sharing for unchanged subtrees", () => {
    const unchangedBranch = [{ handle: { _eq: "schema" } }];
    const where = {
      id: { _eq: "gid" },
      _and: unchangedBranch,
    };

    const mapped = transformWhereInput(
      where,
      mapperScope({
        mappers: {
          id: (value) => `db:${String(value)}`,
        },
      }),
    ) as typeof where;

    expect(mapped).not.toBe(where);
    expect(mapped._and).toBe(unchangedBranch);

    const unchanged = transformWhereInput(
      where,
      mapperScope({
        mappers: {
          id: (value) => value,
        },
      }),
    );

    expect(unchanged).toBe(where);
  });
});

describe("where field mapper execution wiring", () => {
  const translationsQuery = createQuery(translations, {
    id: field(translations.id),
    entityId: field(translations.entityId),
    field: field(translations.field),
    value: field(translations.value),
  }).mapWhereField("entityId", (value) => `translation:${String(value)}`);

  const sectionsQuery = createQuery(sections, {
    id: field(sections.id),
    slug: field(sections.slug),
  });

  const tasksQuery = createQuery(tasks, {
    id: field(tasks.id),
    handle: field(tasks.handle),
    estimate: field(tasks.estimate),
    translation: field(tasks.id).leftJoin(translationsQuery, translations.entityId),
    section: field(tasks.id).leftJoin(sectionsQuery, sections.id),
  }).mapWhereField("id", (value) => `task:${String(value)}`);

  it("maps where in fluent getSql and count entrypoints", async () => {
    const query = createQuery(tasks, {
      id: field(tasks.id),
      handle: field(tasks.handle),
    }).mapWhereField("id", (value) => `task:${String(value)}`);
    const where = { id: { _eq: "sql-gid" } };

    expect(sqlParams(query.getSql({ select: ["id"], where }))).toContain("task:sql-gid");
    expect(sqlParams(query.getCountSql({ where }))).toContain("task:sql-gid");

    const executeSpy = vi.fn(async () => []);
    await query.execute({ execute: executeSpy }, { where: { id: "exec-gid" } });
    expect(sqlParams(executeSpy.mock.calls[0][0])).toContain("task:exec-gid");

    const countSpy = vi.fn(async () => [{ count: 1 }]);
    await query.count({ execute: countSpy }, { where: { id: { _eq: "count-gid" } } });
    expect(sqlParams(countSpy.mock.calls[0][0])).toContain("task:count-gid");
  });

  it("uses joined builder mapper scope for relation where", () => {
    const params = sqlParams(
      tasksQuery.getSql({
        select: ["id"],
        where: {
          translation: { entityId: { _eq: "translation-gid" } },
          section: { id: { _eq: "section-gid" } },
        },
      }),
    );

    expect(params).toContain("translation:translation-gid");
    expect(params).toContain("section-gid");
    expect(params).not.toContain("task:section-gid");
  });

  it("maps Relay and Cursor public where before cursor seek where is merged", () => {
    const mapper = vi.fn((value: unknown) => `task:${String(value)}`);
    const query = createQuery(tasks, {
      id: field(tasks.id),
      handle: field(tasks.handle),
    }).mapWhereField("id", mapper);

    const relayQuery = createRelayQuery(query, {
      name: "task",
      tieBreaker: "id",
    });
    const cursor = encode({
      type: "task",
      filtersHash: relayQuery.getSql({ first: 10, where: { id: { _eq: "relay-gid" } } }).meta
        .filtersHash,
      seek: [
        { field: "id", value: "cursor-id", direction: "desc" },
        { field: "id", value: "cursor-id", direction: "desc" },
      ],
    });

    mapper.mockClear();
    const relayParams = sqlParams(
      relayQuery.getSql({
        first: 10,
        after: cursor,
        select: ["id"],
        where: { id: { _eq: "relay-gid" } },
      }).sql as SQL,
    );

    expect(relayParams).toContain("task:relay-gid");
    expect(relayParams).toContain("cursor-id");
    expect(relayParams).not.toContain("task:cursor-id");
    expect(mapper).toHaveBeenCalledOnce();

    const cursorQuery = createCursorQuery(query, {
      name: "task",
      tieBreaker: "id",
    });
    const cursorParams = sqlParams(
      cursorQuery.getSql({
        limit: 10,
        direction: "forward",
        select: ["id"],
        where: { id: { _eq: "cursor-gid" } },
      }).sql as SQL,
    );

    expect(cursorParams).toContain("task:cursor-gid");
  });
});
