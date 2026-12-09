import { describe, it, expect, vi } from "vitest";
import { type SQL } from "drizzle-orm";
import { PgDialect, pgSchema, text } from "drizzle-orm/pg-core";
import {
  createQuery,
  createRelayQuery,
  createCursorQuery,
  field,
  generateGraphQLTypes,
  generateGraphQLSchema,
} from "../index.js";
import type { InferExecuteOptions, SubqueryDescriptor } from "../index.js";
import { encode } from "../cursor/cursor.js";
import { tasks, translations, sections, tasksView, events } from "./test/setup.js";

const dialect = new PgDialect();
const render = (query: SQL) => dialect.sqlToQuery(query);
const taskQuery = createQuery(tasks);
const translationQuery = createQuery(translations);
const membership = (value = "collection-a") =>
  translationQuery.subquery({
    select: "entityId",
    where: { field: { _in: [value] } },
  });
const correlated = () =>
  translationQuery.subquery({
    correlate: { entityId: taskQuery.ref("id") },
    where: { field: "collection-a" },
  });
const cursorFor = (filtersHash: string) =>
  encode({
    type: "tasks",
    filtersHash,
    seek: [
      { field: "id", value: "old-id", direction: "desc" },
      { field: "id", value: "old-id", direction: "desc" },
    ],
  });

describe("runtime subqueries", () => {
  it("keeps declaration snapshots and descriptors independent of caller mutations", () => {
    const fields = { id: field(tasks.id) };
    const query = createQuery(tasks, fields);
    const descriptor = query.subquery({ select: "id" });
    fields.id.column = "changed";
    expect(render(taskQuery.getSql({ where: { id: { _in: descriptor } } })).sql).not.toContain(
      "changed",
    );
    const date = new Date("2026-01-01T00:00:00Z");
    const dated = createQuery(events).subquery({ where: { createdAt: { _gt: date } } });
    date.setUTCFullYear(2030);
    expect(render(taskQuery.getCountSql({ where: { _exists: dated } })).params).toEqual([
      "2026-01-01T00:00:00.000Z",
    ]);
  });

  it("skips nullish operands before invoking even explicitly configured mappers", () => {
    const mapper = vi.fn(() => "mapped");
    const query = taskQuery.mapWhereField("id", { map: mapper, operators: ["_eq", "_in"] });
    const statement = render(query.getSql({ where: { id: { _eq: null, _in: undefined } } }));
    expect(statement.sql).not.toContain("WHERE");
    expect(mapper).not.toHaveBeenCalled();
  });

  it.each(["_in", "_notIn"] as const)(
    "compiles %s with one selected column and bound parameters",
    (operator) => {
      const descriptor = membership("x'); DROP TABLE tasks; --");
      const where = { id: { [operator]: descriptor } };
      const select = render(taskQuery.getSql({ select: ["id"], where }));
      const count = render(taskQuery.getCountSql({ where }));
      expect(select.sql).toContain(operator === "_in" ? " in (SELECT " : " not in (SELECT ");
      expect(select.sql).toContain('"sq1_t0_translations"."entity_id" AS "entityId"');
      expect(select.params).toEqual(["x'); DROP TABLE tasks; --", 20, 0]);
      expect(select.sql).not.toContain("DROP TABLE");
      expect(count.params).toEqual(["x'); DROP TABLE tasks; --"]);
      expect(count.sql).not.toMatch(/LIMIT|OFFSET|ORDER BY/);
      expect(taskQuery.getSnapshot().fields).not.toContain("translation");
    },
  );

  it.each(["_exists", "_notExists"] as const)(
    "compiles %s as SELECT 1 with mandatory correlations",
    (operator) => {
      const descriptor = translationQuery.subquery({
        select: "id",
        correlate: { entityId: taskQuery.ref("id") },
        where: { _or: [{ field: "a" }, { field: "b" }] },
      });
      const query = render(taskQuery.getSql({ where: { [operator]: descriptor } }));
      expect(query.sql).toContain(
        operator === "_exists" ? "exists (SELECT 1" : "not exists (SELECT 1",
      );
      expect(query.sql).toContain('"sq1_t0_translations"."entity_id" = "t0_tasks"."id"');
      expect(query.sql).toMatch(/entity_id" = "t0_tasks"\."id" and \(/);
      expect(query.params).toEqual(["a", "b", 20, 0]);
    },
  );

  it("retains array and skipped-operand semantics", () => {
    expect(render(taskQuery.getSql({ where: { id: { _in: [] } } })).sql).toContain("WHERE FALSE");
    expect(render(taskQuery.getSql({ where: { id: { _notIn: [] } } })).sql).toContain("WHERE TRUE");
    expect(
      render(
        taskQuery.getSql({
          where: { _exists: null, _notExists: undefined, id: { _in: null, _notIn: undefined } },
        }),
      ).sql,
    ).not.toContain("WHERE");
  });

  it("shares compilation across execute, count and SQL entrypoints without executing the child", async () => {
    const db = { execute: vi.fn(async (_query: SQL) => ({ rows: [{ count: "3" }] })) };
    const childExecute = vi.spyOn(translationQuery, "execute");
    const where = { _exists: correlated() };
    await taskQuery.execute(db, { where });
    expect(await taskQuery.count(db, { where })).toBe(3);
    expect(db.execute).toHaveBeenCalledTimes(2);
    expect(render(db.execute.mock.calls[0][0])).toEqual(render(taskQuery.getSql({ where })));
    expect(render(db.execute.mock.calls[1][0])).toEqual(render(taskQuery.getCountSql({ where })));
    expect(childExecute).not.toHaveBeenCalled();
  });

  it("snapshots arrays, dates, where, correlations and defaults without applying child pagination", () => {
    const values = ["original"];
    const date = new Date("2026-01-01T00:00:00Z");
    const eventQuery = createQuery(events)
      .defaultSelect(["payload"])
      .include(["id"])
      .exclude(["userId"])
      .defaultOrder({ field: "createdAt", direction: "desc" })
      .defaultLimit(1)
      .maxLimit(1);
    const descriptor = eventQuery.subquery({
      select: "userId",
      where: { eventType: { _in: values }, createdAt: { _gt: date } },
    });
    values.push("mutated");
    date.setUTCFullYear(2030);
    const where = { id: { _in: descriptor } };
    const query = render(taskQuery.getSql({ where }));
    expect(query.params).toEqual(["original", "2026-01-01T00:00:00.000Z", 20, 0]);
    expect(query.sql.match(/LIMIT/g)).toHaveLength(1);
    expect(query.sql).not.toContain("ORDER BY");
    const override = eventQuery.subquery({ select: "userId", where: {} });
    expect(render(taskQuery.getSql({ where: { id: { _in: override } } })).params).toEqual([20, 0]);
    expect(Object.isFrozen(descriptor)).toBe(true);
  });

  it("isolates aliases for self references and repeated occurrences", () => {
    const descriptor = taskQuery.subquery({ correlate: { id: taskQuery.ref("id") } });
    const query = render(
      taskQuery.getSql({
        where: { _and: [{ _exists: descriptor }, { _not: { _notExists: descriptor } }] },
      }),
    );
    expect(query.sql).toContain('"sq1_t0_tasks"."id" = "t0_tasks"."id"');
    expect(query.sql).toContain('"sq2_t0_tasks"."id" = "t0_tasks"."id"');
    expect(query.sql).not.toContain('"sq1_t0_tasks"."id" = "sq1_t0_tasks"');
  });

  it("supports nested subqueries whose ref resolves to the immediate child source", () => {
    const nested = taskQuery.subquery({ correlate: { id: translationQuery.ref("entityId") } });
    const descriptor = translationQuery.subquery({
      correlate: { entityId: taskQuery.ref("id") },
      where: { _exists: nested },
    });
    const query = render(taskQuery.getSql({ where: { _exists: descriptor } }));
    expect(query.sql).toContain('"sq2_t0_tasks"."id" = "sq1_t0_translations"."entity_id"');
    expect(query.sql).toContain('"sq1_t0_translations"."entity_id" = "t0_tasks"."id"');
  });

  it("keeps child JOINs and view fields in their SELECT scope", () => {
    const view = createQuery(tasksView);
    const joined = createQuery(translations, {
      entityId: field(translations.entityId),
      task: field(translations.entityId).leftJoin(view, tasksView.id),
    });
    const descriptor = joined.subquery({
      select: "task.displayHandle",
      where: { task: { estimate: { _gt: 100 } } },
    });
    const query = render(taskQuery.getCountSql({ where: { handle: { _in: descriptor } } }));
    expect(query.sql).toContain('SELECT "sq1_t1_tasks_view"."display_handle"');
    expect(query.sql).toContain('LEFT JOIN "tasks_view" AS "sq1_t1_tasks_view"');
    expect(query.sql.split(" in (")[0]).not.toContain("JOIN");
    expect(query.params).toEqual([100]);
  });

  it.each(["left", "inner", "right", "full"] as const)(
    "opens %s JOIN where for object-only operators and preserves the root ref",
    (kind) => {
      const section = createQuery(sections);
      const join = field(tasks.id)[`${kind}Join`](section, sections.id);
      const root = createQuery(tasks, { id: field(tasks.id), section: join });
      const descriptor = translationQuery.subquery({ correlate: { entityId: root.ref("id") } });
      const query = render(root.getSql({ where: { section: { _or: [{ _exists: descriptor }] } } }));
      expect(query.sql).toContain(`${kind.toUpperCase()} JOIN`);
      expect(query.sql).toContain('"sq1_t0_translations"."entity_id" = "t0_tasks"."id"');
      expect(query.sql).not.toContain('"entity_id" = "t1_sections"');
      const foreign = translationQuery.subquery({ correlate: { entityId: section.ref("id") } });
      expect(() => root.getSql({ where: { section: { _exists: foreign } } })).toThrow(
        "where.section._exists.correlate.entityId",
      );
    },
  );

  it("supports membership and scalar filters on JOIN fields with the same parent rules", () => {
    const section = createQuery(sections);
    const root = createQuery(tasks, {
      id: field(tasks.id),
      section: field(tasks.id).leftJoin(section, sections.id),
    });
    const descriptor = translationQuery.subquery({
      select: "entityId",
      correlate: { entityId: root.ref("id") },
    });
    expect(render(root.getSql({ where: { section: { id: { _in: descriptor } } } })).sql).toContain(
      '"t1_sections"."id" in (SELECT',
    );
    const scalar = render(root.getSql({ where: { section: { _in: descriptor } } }));
    expect(scalar.sql).toContain('"t0_tasks"."id" in (SELECT');
    expect(scalar.sql).not.toContain("JOIN");
  });

  it("does not merge two joins to the same target inside a subquery", () => {
    const section = createQuery(sections);
    const joined = createQuery(tasks, {
      id: field(tasks.id),
      first: field(tasks.id).leftJoin(section, sections.id),
      second: field(tasks.id).innerJoin(section, sections.id),
    });
    const descriptor = joined.subquery({
      select: "second.id",
      where: { first: { slug: "a" }, second: { slug: "b" } },
    });
    const query = render(taskQuery.getSql({ where: { id: { _in: descriptor } } }));
    expect(query.sql).toContain('"sq1_t1_sections"."slug"');
    expect(query.sql).toContain('"sq1_t1_sections_j1"."slug"');
    expect(query.sql).toContain('SELECT "sq1_t1_sections_j1"."id"');
  });

  it("maps each query's values once per occurrence, independently of SQL hashing and concurrent calls", async () => {
    const outerMap = vi.fn((value: unknown) => `outer:${value}`);
    const innerMap = vi.fn((value: unknown) => `inner:${value}`);
    const child = translationQuery.mapWhereField("field", innerMap);
    const root = taskQuery.mapWhereField("id", outerMap);
    const descriptor = child.subquery({
      select: "entityId",
      correlate: { entityId: root.ref("id") },
      where: { field: { _in: ["raw"] } },
    });
    const where = { id: { _in: descriptor } };
    const pagination = createCursorQuery(root);
    pagination.getSql({ limit: 10, direction: "forward", where });
    expect(innerMap).toHaveBeenCalledTimes(1);
    expect(outerMap).not.toHaveBeenCalled();
    const db = { execute: vi.fn(async (_query: SQL) => []) };
    await Promise.all([root.execute(db, { where }), root.count(db, { where })]);
    root.getSql({ where });
    expect(innerMap).toHaveBeenCalledTimes(4);
    expect(innerMap.mock.calls.every(([value]) => value === "raw")).toBe(true);
    expect(outerMap).not.toHaveBeenCalled();
    expect(render(db.execute.mock.calls[0][0]).params).toEqual(["inner:raw", 20, 0]);
  });

  it("routes logical-only JOIN filters to the target mapper scope", () => {
    const joinedMap = vi.fn((value: unknown) => `joined:${value}`);
    const innerMap = vi.fn((value: unknown) => `inner:${value}`);
    const section = createQuery(sections).mapWhereField("slug", joinedMap);
    const root = createQuery(tasks, {
      id: field(tasks.id),
      section: field(tasks.id).leftJoin(section, sections.id),
    });
    const descriptor = translationQuery
      .mapWhereField("field", innerMap)
      .subquery({ where: { field: "a" } });
    const result = createRelayQuery(root).getSql({
      first: 3,
      where: { section: { _or: [{ slug: "b" }, { _exists: descriptor }] } },
    });
    expect(render(result.sql as SQL).params).toEqual(["joined:b", "inner:a", 4, 0]);
    expect(joinedMap).toHaveBeenCalledOnce();
    expect(innerMap).toHaveBeenCalledOnce();
  });

  it("preserves declaration identity across fluent settings but rejects another declaration", () => {
    const descriptor = translationQuery.subquery({
      correlate: { entityId: taskQuery.ref("id") },
    });
    expect(() =>
      taskQuery
        .defaultLimit(3)
        .mapWhereField("id", String)
        .getSql({ where: { _exists: descriptor } }),
    ).not.toThrow();
    expect(() => createQuery(tasks).getSql({ where: { _exists: descriptor } })).toThrow(
      "immediate parent",
    );
    const grandchild = taskQuery.subquery({ correlate: { id: taskQuery.ref("id") } });
    const child = translationQuery.subquery({ where: { _exists: grandchild } });
    expect(() => taskQuery.getSql({ where: { _exists: child } })).toThrow(
      "where._exists.where._exists.correlate.id",
    );
  });

  it("enforces subquery depth independently of logical nesting", () => {
    let descriptor: SubqueryDescriptor<unknown> = translationQuery.subquery();
    for (let i = 1; i < 5; i++) {
      descriptor = translationQuery.subquery({
        where: { _not: { _or: [{ _exists: descriptor }] } },
      });
    }
    expect(() => taskQuery.getSql({ where: { _and: [{ _exists: descriptor }] } })).not.toThrow();
    const tooDeep = translationQuery.subquery({ where: { _exists: descriptor } });
    expect(() => taskQuery.getSql({ where: { _exists: tooDeep } })).toThrow(
      "Maximum subquery depth 5",
    );
    expect(() =>
      taskQuery.maxSubqueryDepth(6).getSql({ where: { _exists: tooDeep } }),
    ).not.toThrow();
    expect(() =>
      createRelayQuery(taskQuery.maxSubqueryDepth(0)).getSql({
        first: 1,
        where: { _exists: descriptor },
      }),
    ).toThrow("Maximum subquery depth 0");
  });

  it.each([
    { where: { _exists: {} }, path: "where._exists" },
    { where: { id: membership() }, path: "where.id" },
    { where: { _unknown: {} }, path: "where._unknown" },
    { where: { id: { _exists: membership() } }, path: "where.id._exists" },
    { where: { id: { _in: {} } }, path: "where.id._in" },
    { where: { id: { _in: [membership()] } }, path: "where.id._in[0]" },
    { where: { id: { _in: translationQuery.subquery() } }, path: "where.id._in.select" },
    { where: { _or: {} }, path: "where._or" },
  ])(
    "rejects invalid runtime input at $path before database execution",
    async ({ where, path }) => {
      const db = { execute: vi.fn(async () => []) };
      const options = { where } as unknown as InferExecuteOptions<typeof taskQuery>;
      expect(() => taskQuery.getSql(options)).toThrow(path);
      expect(() => taskQuery.getCountSql(options)).toThrow(path);
      await expect(taskQuery.execute(db, options)).rejects.toThrow(path);
      await expect(taskQuery.count(db, options)).rejects.toThrow(path);
      expect(db.execute).not.toHaveBeenCalled();
    },
  );

  it("rejects mixed JOIN context, forged refs, unsupported options, paths and cyclic values", () => {
    const section = createQuery(sections);
    const root = createQuery(tasks, {
      id: field(tasks.id),
      section: field(tasks.id).leftJoin(section, sections.id),
    });
    const invalid = {
      section: { _eq: "x", _exists: membership() },
    } as unknown as InferExecuteOptions<typeof root>["where"];
    expect(() => root.getSql({ where: invalid })).toThrow("where.section._exists");
    for (const select of ["missing", "section", "id.missing", ["id", "handle"]]) {
      expect(() => root.subquery({ select } as never)).toThrow("subquery.select");
    }
    expect(() => root.ref("section.id" as never)).toThrow("ref");
    expect(() => root.subquery({ limit: 1 } as never)).toThrow("subquery.limit");
    expect(() => root.subquery({ correlate: { id: {} } } as never)).toThrow(
      "subquery.correlate.id",
    );
    const cycle: Record<string, unknown> = {};
    cycle._not = cycle;
    expect(() => root.getSql({ where: cycle } as never)).toThrow("where._not");
    expect(() => root.subquery({ where: cycle } as never)).toThrow("subquery.where._not");
    expect(() => root.subquery(Promise.resolve({}) as never)).toThrow("subquery");
  });

  it("does not publish runtime operands or object operators through GraphQL generators", () => {
    const generated = generateGraphQLTypes(taskQuery, "Task");
    const text = JSON.stringify(generated);
    expect(text).toContain("_in: [");
    expect(text).not.toMatch(/_exists|_notExists|SubqueryDescriptor|OuterFieldRef/);
    const schema = generateGraphQLSchema({
      queries: { Task: taskQuery, TaskConnection: createRelayQuery(taskQuery) },
    });
    expect(schema).toContain("_in: [ID!]");
    expect(schema).not.toMatch(/_exists|_notExists|SubqueryDescriptor|OuterFieldRef/);
  });
});

describe("subquery cursor identity", () => {
  it("distinguishes equally named JOIN targets from different database schemas", () => {
    const first = pgSchema("join_first").table("items", { id: text("id").notNull() });
    const second = pgSchema("join_second").table("items", { id: text("id").notNull() });
    const make = (table: typeof first | typeof second) => {
      const target = createQuery(table);
      const joined = createQuery(tasks, {
        id: field(tasks.id),
        item: field(tasks.id).leftJoin(target, table.id),
      });
      return createCursorQuery(joined).getSql({
        limit: 1,
        direction: "forward",
        where: { item: { id: "x" } },
      });
    };
    const a = make(first);
    const b = make(second);
    expect(a.meta.filtersHash).not.toBe(b.meta.filtersHash);
    expect(render(a.sql as SQL).sql).toContain('"join_first"."items"');
    expect(render(b.sql as SQL).sql).toContain('"join_second"."items"');
  });

  it.each(["forward", "backward"] as const)(
    "ignores a stale %s cursor when an interior ID changes with the same extra filters",
    (direction) => {
      const cursor = createCursorQuery(taskQuery);
      const relay = createRelayQuery(taskQuery);
      const filters = { stable: "same" };
      const where = (id: string) => ({ id: { _in: membership(id) } });
      const previous = cursor.getSql({ limit: 2, direction, filters, where: where("middle-a") })
        .meta.filtersHash;
      const current = cursor.getSql({
        limit: 2,
        direction,
        cursor: cursorFor(previous),
        filters,
        where: where("middle-b"),
      });
      expect(current.meta.filtersHash).toMatch(/^[0-9a-f]{64}$/);
      expect(current.meta.filtersChanged).toBe(true);
      expect(current.meta.hasCursor).toBe(false);
      expect(render(current.sql as SQL).params).not.toContain("old-id");
      expect(() =>
        relay.getSql({
          ...(direction === "forward"
            ? { first: 2, after: cursorFor(previous) }
            : { last: 2, before: cursorFor(previous) }),
          filters,
          where: where("middle-b"),
        }),
      ).toThrow("Cursor does not belong to this connection");
    },
  );

  it("hashes equivalent declarations and reordered keys identically without hashing aliases", () => {
    const build = (reverse: boolean) => {
      const child = createQuery(
        translations,
        reverse
          ? { field: field(translations.field), entityId: field(translations.entityId) }
          : { entityId: field(translations.entityId), field: field(translations.field) },
      );
      const root = createQuery(tasks);
      const descriptor = child.subquery({
        select: "entityId",
        where: reverse ? { field: "a", entityId: "b" } : { entityId: "b", field: "a" },
      });
      return createCursorQuery(root).getSql({
        limit: 2,
        direction: "forward",
        where: reverse
          ? { handle: "x", id: { _in: descriptor } }
          : { id: { _in: descriptor }, handle: "x" },
      }).meta.filtersHash;
    };
    expect(build(true)).toBe(build(false));
    const cursor = createCursorQuery(taskQuery);
    const a = cursor.getSql({ limit: 1, direction: "forward", where: { _exists: correlated() } })
      .meta.filtersHash;
    const b = cursor.getSql({ limit: 1, direction: "forward", where: { _notExists: correlated() } })
      .meta.filtersHash;
    expect(a).not.toBe(b);
  });

  it("distinguishes database schemas and includes skipped/null semantics", () => {
    const first = pgSchema("first").table("items", { id: text("id").notNull() });
    const second = pgSchema("second").table("items", { id: text("id").notNull() });
    const hash = (descriptor: SubqueryDescriptor<string>) =>
      createCursorQuery(taskQuery).getSql({
        limit: 1,
        direction: "forward",
        where: { id: { _in: descriptor } },
      }).meta.filtersHash;
    expect(hash(createQuery(first).subquery({ select: "id" }))).not.toBe(
      hash(createQuery(second).subquery({ select: "id" })),
    );
    const cursor = createCursorQuery(taskQuery);
    const empty = cursor.getSql({ limit: 1, direction: "forward" }).meta.filtersHash;
    expect(
      cursor.getSql({
        limit: 1,
        direction: "forward",
        where: { _exists: null, handle: { _eq: null }, _or: [null as never, {}] },
      }).meta.filtersHash,
    ).toBe(empty);
    expect(
      cursor.getSql({ limit: 1, direction: "forward", where: { deletedAt: { _is: null } } }).meta
        .filtersHash,
    ).not.toBe(empty);
  });

  it.each(["forward", "backward"] as const)(
    "rejects a stale %s Relay cursor before accessing the database",
    async (direction) => {
      const relay = createRelayQuery(taskQuery);
      const hash = relay.getSql({ first: 1, where: { _exists: membership("old") } }).meta
        .filtersHash;
      const execute = vi.fn();
      await expect(
        relay.execute(
          { execute },
          {
            ...(direction === "forward"
              ? { first: 1, after: cursorFor(hash) }
              : { last: 1, before: cursorFor(hash) }),
            where: { _exists: membership("new") },
          },
        ),
      ).rejects.toThrow("Cursor does not belong to this connection");
      expect(execute).not.toHaveBeenCalled();
    },
  );
});
