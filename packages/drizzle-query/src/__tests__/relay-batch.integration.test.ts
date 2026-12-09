import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { integer, pgSchema, text, timestamp, numeric } from "drizzle-orm/pg-core";
import { createQuery, field, createRelayQuery, type InferRelayInput } from "../index.js";
import { decode, encode } from "../cursor/cursor.js";
import { getClient, getDb } from "./test/setup.js";

const schema = pgSchema("relay_batch");
const subtasks = schema.table("subtasks", {
  id: integer("id").primaryKey(),
  taskId: text("task_id").notNull(),
  projectId: text("project_id").notNull(),
  rank: integer("rank"),
  title: text("title").notNull(),
  createdAt: timestamp("created_at").notNull(),
  estimate: numeric("estimate", { precision: 30, scale: 10 }),
});
const query = createQuery(subtasks).maxLimit(10).defaultOrder({ field: "id", direction: "asc" });
const relay = createRelayQuery(query, { name: "batch-subtasks", tieBreaker: "id" });
type Input = InferRelayInput<typeof relay>;
const scope = (taskId: string, projectId = "one"): Input["where"] => ({ taskId, projectId });
const ids = (page: Awaited<ReturnType<typeof relay.execute>>) =>
  page.edges.map(({ node }) => node.id);
function ok<T>(value: T | Error): T {
  if (value instanceof Error) {
    throw value;
  }
  return value;
}
const executor = () => ({
  execute: vi.fn((statement: Parameters<ReturnType<typeof getDb>["execute"]>[0]) =>
    getDb().execute(statement),
  ),
});

beforeAll(async () => {
  await getClient().exec(`CREATE SCHEMA relay_batch;
    CREATE TABLE relay_batch.subtasks (id int PRIMARY KEY, task_id text NOT NULL, project_id text NOT NULL, rank int, title text NOT NULL, created_at timestamp NOT NULL DEFAULT '2026-01-01', estimate numeric(30,10) DEFAULT 12345678901234567890.1234567890);`);
});
beforeEach(async () => {
  await getClient().exec(`TRUNCATE relay_batch.subtasks;
    INSERT INTO relay_batch.subtasks (id, task_id, project_id, rank, title) VALUES
    (1,'a','one',1,'one'), (2,'a','one',1,'two'), (3,'a','one',2,'three'),
    (4,'a','one',NULL,'four'), (5,'b','one',2,'five'), (6,'b','one',1,'six'),
    (7,'a','two',1,'seven');`);
});

describe("Relay batch execution", () => {
  it("allows set-based page compilation without changing invalid-key positions, chunking, probes or counts", async () => {
    const first = await relay.execute(getDb(), { first: 1, where: scope("a") });
    const inputs: Input[] = [
      { first: 0, where: scope("a") },
      { first: 2, after: first.pageInfo.endCursor, where: scope("a") },
      { first: 1, where: scope("b") },
      { first: 2, where: scope("a") },
    ];
    const calls: number[][] = [];
    const pages = await relay.executeBatch(getDb(), inputs, {
      maxBatchSize: 2,
      compilePages: ({ requests, requestColumn, positionColumn }) => {
        calls.push(requests.map(({ inputIndex }) => inputIndex));
        if (requests.length === 1) {
          return undefined;
        }
        return sql`${sql.join(
          requests.map(
            ({ index, plan }) => sql`(
          SELECT ${index}::integer AS ${sql.identifier(requestColumn)},
            row_number() OVER () AS ${sql.identifier(positionColumn)}, page.*
          FROM (${plan.sql}) page)`,
          ),
          sql` UNION ALL `,
        )}
          ORDER BY ${sql.identifier(requestColumn)}, ${sql.identifier(positionColumn)}`;
      },
    });
    expect(pages[0]).toBeInstanceOf(Error);
    for (let i = 1; i < inputs.length; i++) {
      expect(pages[i]).toEqual(await relay.execute(getDb(), inputs[i]));
    }
    expect(calls).toEqual([[1, 2], [3]]);
    const compilePages = vi.fn(() => {
      throw new Error("pages only");
    });
    expect(await relay.countBatch(getDb(), inputs, { compilePages })).toEqual([4, 4, 2, 4]);
    expect(compilePages).not.toHaveBeenCalled();
  });

  it("uses one SQL statement per page/count batch, preserving keys, duplicates, independent limits and empty parents", async () => {
    const db = executor();
    const inputs: Input[] = [
      { first: 1, where: scope("b") },
      { first: 2, where: scope("a") },
      { first: 2, where: scope("missing") },
      { first: 1, where: scope("b") },
      { first: 3, where: scope("a", "two") },
    ];
    const pages = (await relay.executeBatch(db, inputs)).map(ok);
    expect(pages.map(ids)).toEqual([[5], [1, 2], [], [5], [7]]);
    expect(db.execute).toHaveBeenCalledTimes(1);
    expect(pages[0].pageInfo).toMatchObject({ hasNextPage: true, hasPreviousPage: false });
    expect(pages[2].pageInfo).toEqual({
      hasNextPage: false,
      hasPreviousPage: false,
      startCursor: null,
      endCursor: null,
    });
    expect(await relay.countBatch(db, inputs)).toEqual([2, 4, 0, 2, 1]);
    expect(db.execute).toHaveBeenCalledTimes(2);
  });

  it("matches individual execution for heterogeneous filters, sorting, select and forward/backward cursors", async () => {
    const first = await relay.execute(getDb(), { first: 2, where: scope("a") });
    const last = await relay.execute(getDb(), { last: 1, where: scope("b") });
    const inputs: Input[] = [
      { first: 1, after: first.pageInfo.endCursor, where: scope("a") },
      { last: 1, before: last.pageInfo.startCursor, where: scope("b") },
      {
        last: 2,
        where: scope("a"),
        orderBy: [{ field: "rank", direction: "asc" }],
        select: ["title"],
      },
      {
        first: 2,
        where: { _and: [scope("a")!, { id: { _gt: 1 } }] },
        orderBy: [{ field: "id", direction: "desc" }],
      },
    ];
    const batch = (await relay.executeBatch(getDb(), inputs)).map(ok);
    for (const [index, input] of inputs.entries()) {
      expect(batch[index]).toEqual(await relay.execute(getDb(), input));
    }
    expect(ids(batch[0])).toEqual([3]);
    expect(batch[0].pageInfo).toMatchObject({ hasNextPage: true, hasPreviousPage: true });
    expect(ids(batch[1])).toEqual([5]);
    expect(batch[1].pageInfo).toMatchObject({ hasNextPage: true, hasPreviousPage: false });
    expect(batch[2].edges.map(({ node }) => node)).toEqual([{ title: "three" }, { title: "four" }]);
  });

  it.each(["asc", "desc"] as const)(
    "traverses nullable duplicate sort values in both directions (%s)",
    async (direction) => {
      const input: Input = { where: scope("a"), orderBy: [{ field: "rank", direction }] };
      const expected = direction === "asc" ? [1, 2, 3, 4] : [4, 3, 2, 1];
      const forward: number[] = [];
      let after: string | null = null;
      for (let i = 0; i < 4; i++) {
        const [page] = (await relay.executeBatch(getDb(), [{ ...input, first: 1, after }])).map(ok);
        forward.push(...ids(page));
        expect(page.pageInfo.hasPreviousPage).toBe(i > 0);
        expect(page.pageInfo.hasNextPage).toBe(i < 3);
        after = page.pageInfo.endCursor;
      }
      expect(forward).toEqual(expected);
      const backward: number[] = [];
      let before: string | null = null;
      for (let i = 0; i < 4; i++) {
        const [page] = (await relay.executeBatch(getDb(), [{ ...input, last: 1, before }])).map(ok);
        backward.unshift(...ids(page));
        expect(page.pageInfo.hasNextPage).toBe(i > 0);
        expect(page.pageInfo.hasPreviousPage).toBe(i < 3);
        before = page.pageInfo.startCursor;
      }
      expect(backward).toEqual(expected);
    },
  );

  it("batches opposite-side probes instead of assuming that an applied cursor implies another page", async () => {
    const all = await relay.execute(getDb(), { first: 10, where: scope("a") });
    const db = executor();
    const inputs: Input[] = [
      { first: 2, after: all.pageInfo.endCursor, where: scope("a") },
      { last: 2, before: all.pageInfo.startCursor, where: scope("a") },
    ];
    const pages = (await relay.executeBatch(db, inputs)).map(ok);
    expect(db.execute).toHaveBeenCalledTimes(2);
    expect(pages.map(ids)).toEqual([[], []]);
    expect(pages[0].pageInfo).toEqual({
      hasNextPage: false,
      hasPreviousPage: true,
      startCursor: null,
      endCursor: null,
    });
    expect(pages[1].pageInfo).toEqual({
      hasNextPage: true,
      hasPreviousPage: false,
      startCursor: null,
      endCursor: null,
    });
    expect(await relay.countBatch(db, inputs)).toEqual([4, 4]);
    await getDb().execute(
      sql`DELETE FROM ${subtasks} WHERE ${subtasks.taskId} = 'a' AND ${subtasks.projectId} = 'one'`,
    );
    const empty = (await relay.executeBatch(db, inputs)).map(ok);
    for (const page of empty) {
      expect(page.pageInfo).toEqual({
        hasNextPage: false,
        hasPreviousPage: false,
        startCursor: null,
        endCursor: null,
      });
    }
  });

  it("handles deleted cursor anchors without phantom previous/next pages", async () => {
    const all = await relay.execute(getDb(), { first: 10, where: scope("a") });
    await getDb().execute(sql`DELETE FROM ${subtasks} WHERE ${subtasks.id} IN (1, 4)`);
    const pages = (
      await relay.executeBatch(getDb(), [
        { first: 10, after: all.pageInfo.startCursor, where: scope("a") },
        { last: 10, before: all.pageInfo.endCursor, where: scope("a") },
      ])
    ).map(ok);
    for (const page of pages) {
      expect(ids(page)).toEqual([2, 3]);
      expect(page.pageInfo).toMatchObject({ hasNextPage: false, hasPreviousPage: false });
    }
  });

  it("isolates malformed, wrong-parent, tenant, filter, type and sort cursors from valid keys", async () => {
    const page = await relay.execute(getDb(), { first: 1, where: scope("a") });
    const after = page.pageInfo.endCursor!;
    const wrongType = encode({ ...decode(after), type: "another-connection" });
    const inputs: Input[] = [
      { first: 1, after: "broken" },
      { first: 1, after, where: scope("b") },
      { first: 1, after, where: scope("a", "two") },
      { first: 1, after, where: { ...scope("a"), title: "one" } },
      { first: 1, after: wrongType, where: scope("a") },
      { first: 1, after, where: scope("a"), orderBy: [{ field: "id", direction: "desc" }] },
      { first: 1, where: scope("b") },
    ];
    const db = executor();
    const results = await relay.executeBatch(db, inputs);
    for (const result of results.slice(0, -1)) {
      expect(result).toBeInstanceOf(Error);
    }
    expect(ids(ok(results.at(-1)!))).toEqual([5]);
    expect(db.execute).toHaveBeenCalledTimes(1);
  });

  it.each<Input>([
    {},
    { first: 1, last: 1 },
    { first: 0 },
    { last: -1 },
    { first: 11 },
    { first: 1.5 },
    { last: NaN },
    { first: Infinity },
    { first: 1, before: "cursor" },
    { last: 1, after: "cursor" },
  ])("rejects invalid arguments without SQL: %j", async (input) => {
    const db = executor();
    expect((await relay.executeBatch(db, [input]))[0]).toBeInstanceOf(Error);
    expect(db.execute).not.toHaveBeenCalled();
    await expect(relay.execute(db, input)).rejects.toBeInstanceOf(Error);
  });

  it("rejects empty cursors and a mismatched tie-breaker direction", async () => {
    const page = await relay.execute(getDb(), { first: 1, where: scope("a") });
    const params = decode(page.pageInfo.endCursor!);
    params.seek[params.seek.length - 1].direction = "desc";
    const results = await relay.executeBatch(getDb(), [
      { first: 1, after: "", where: scope("a") },
      { first: 1, after: encode(params), where: scope("a") },
    ]);
    expect(results[0]).toBeInstanceOf(Error);
    expect(results[1]).toBeInstanceOf(Error);
  });

  it("supports mapped filters, subqueries and joined sort/select fields", async () => {
    const parent = createQuery(subtasks);
    const child = createQuery(subtasks);
    const joined = createRelayQuery(
      createQuery(subtasks, {
        id: field(subtasks.id),
        taskId: field(subtasks.taskId),
        projectId: field(subtasks.projectId),
        other: field(subtasks.id).leftJoin(child, subtasks.id),
      })
        .mapWhereField("id", {
          map: (value) => Number(String(value).replace("gid:", "")),
          operators: ["_eq"],
        })
        .maxLimit(10),
    );
    const membership = child.subquery({
      select: "id",
      where: { taskId: "a", projectId: "one" },
    });
    const inputs: InferRelayInput<typeof joined>[] = [
      {
        first: 2,
        where: { id: { _in: membership } },
        orderBy: [{ field: "other.title", direction: "asc" }],
        select: ["id", "other.title"],
      },
      { first: 1, where: { id: { _eq: "gid:5" as never } } },
    ];
    const pages = (await joined.executeBatch(getDb(), inputs)).map(ok);
    expect(pages[0].edges.map((edge) => edge.node)).toEqual([
      { id: 4, "other.title": "four" },
      { id: 1, "other.title": "one" },
    ]);
    expect(ids(pages[1] as never)).toEqual([5]);
    expect(await joined.countBatch(getDb(), inputs)).toEqual([4, 1]);
    const [next] = (
      await joined.executeBatch(getDb(), [{ ...inputs[0], after: pages[0].pageInfo.endCursor }])
    ).map(ok);
    expect(next.edges.map((edge) => edge.node.id)).toEqual([3, 2]);
    const changed = await joined.executeBatch(getDb(), [
      {
        ...inputs[0],
        after: pages[0].pageInfo.endCursor,
        where: { id: { _in: parent.subquery({ select: "id", where: { taskId: "b" } }) } },
      },
    ]);
    expect(changed[0]).toBeInstanceOf(Error);
  });

  it("isolates invalid count filters and uses a constant number of SQL calls for many keys", async () => {
    const db = executor();
    const results = await relay.countBatch(db, [
      { where: { id: { _in: "invalid" as never } } },
      { where: scope("a") },
    ]);
    expect(results[0]).toBeInstanceOf(Error);
    expect(results[1]).toBe(4);
    expect(db.execute).toHaveBeenCalledTimes(1);
    db.execute.mockClear();
    const pages = await relay.executeBatch(
      db,
      Array.from({ length: 30 }, (_, i) => ({ first: 1, where: scope(i % 2 ? "a" : "b") })),
    );
    expect(pages).toHaveLength(30);
    expect(db.execute).toHaveBeenCalledTimes(1);
  });

  it("rejects a cursor with a missing seek value before SQL", async () => {
    const page = await relay.execute(getDb(), { first: 1, where: scope("a") });
    const malformed = JSON.parse(Buffer.from(page.pageInfo.endCursor!, "base64url").toString());
    delete malformed.seek[0].value;
    const after = Buffer.from(JSON.stringify(malformed)).toString("base64url");
    const db = executor();
    expect(
      (await relay.executeBatch(db, [{ first: 1, after, where: scope("a") }]))[0],
    ).toBeInstanceOf(Error);
    expect(db.execute).not.toHaveBeenCalled();
  });

  it("bounds batches and skips SQL for empty inputs", async () => {
    const db = executor();
    expect(await relay.executeBatch(db, [])).toEqual([]);
    expect(await relay.countBatch(db, [])).toEqual([]);
    expect(db.execute).not.toHaveBeenCalled();
    const inputs = Array.from({ length: 5 }, () => ({ first: 1, where: scope("a") }));
    expect((await relay.executeBatch(db, inputs, { maxBatchSize: 2 })).map(ok).map(ids)).toEqual([
      [1],
      [1],
      [1],
      [1],
      [1],
    ]);
    expect(db.execute).toHaveBeenCalledTimes(3);
    expect(await relay.countBatch(db, inputs, { maxBatchSize: 2 })).toEqual([4, 4, 4, 4, 4]);
    expect(db.execute).toHaveBeenCalledTimes(6);
    for (const maxBatchSize of [0, -1, 1.2, Infinity, 501]) {
      await expect(relay.executeBatch(db, [], { maxBatchSize })).rejects.toThrow("maxBatchSize");
      await expect(relay.countBatch(db, [], { maxBatchSize })).rejects.toThrow("maxBatchSize");
    }
  });

  it("preserves driver timestamps and precise numeric values without JSON serialization", async () => {
    const input: Input = { first: 1, where: scope("a") };
    const [page] = (await relay.executeBatch(getDb(), [input])).map(ok);
    expect(page).toEqual(await relay.execute(getDb(), input));
    expect(page.edges[0].node.estimate).toBe("12345678901234567890.1234567890");
  });

  it("supports array-returning executors and rejects infrastructure failures", async () => {
    const db = {
      execute: async (statement: Parameters<ReturnType<typeof getDb>["execute"]>[0]) =>
        (await getDb().execute(statement)).rows,
    };
    expect(
      (await relay.executeBatch(db, [{ first: 1, where: scope("a") }])).map(ok).map(ids),
    ).toEqual([[1]]);
    expect(await relay.countBatch(db, [{ where: scope("b") }])).toEqual([2]);
    const broken = {
      execute: async () => {
        throw new Error("offline");
      },
    };
    await expect(relay.executeBatch(broken, [{ first: 1 }])).rejects.toThrow("offline");
    await expect(relay.countBatch(broken, [{}])).rejects.toThrow("offline");
  });

  it("applies defaults, include/exclude and seek transforms in both execution modes", async () => {
    const transformed = createRelayQuery(
      query.defaultSelect(["title", "estimate"]).include(["id"]).exclude(["estimate"]),
      {
        name: "transformed",
        seekTransforms: {
          id: { encode: (id) => `id:${id}`, decode: (id) => Number(String(id).slice(3)) },
        },
      },
    );
    const where = { projectId: "one" };
    const [page] = (await transformed.executeBatch(getDb(), [{ first: 2, where }])).map(ok);
    expect(page.edges.map(({ node }) => node)).toEqual([
      { id: 1, title: "one" },
      { id: 2, title: "two" },
    ]);
    const [next] = (
      await transformed.executeBatch(getDb(), [{ first: 1, after: page.pageInfo.endCursor, where }])
    ).map(ok);
    expect(ids(next)).toEqual([3]);
    expect(await transformed.countBatch(getDb(), [{ where }])).toEqual([6]);
  });
});
