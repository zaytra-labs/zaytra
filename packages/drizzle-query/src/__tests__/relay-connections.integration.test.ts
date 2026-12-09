import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { integer, pgSchema, text } from "drizzle-orm/pg-core";
import { createQuery, createRelayQuery, type InferRelayInput } from "../index.js";
import { getClient, getDb } from "./test/setup.js";

const schema = pgSchema("relay_connections");
const items = schema.table("items", {
  id: integer("id").primaryKey(),
  ownerId: text("owner_id").notNull(),
});
const relay = createRelayQuery(createQuery(items).maxLimit(10), {
  name: "connection-items",
  tieBreaker: "id",
});
type Input = InferRelayInput<typeof relay>;
const page = (ownerId: string, rest: Partial<Input> = { first: 1 }): Input => ({
  ...rest,
  where: { ownerId: { _eq: ownerId } },
  orderBy: [{ field: "id", direction: "asc" }],
});
const executor = () => ({
  execute: vi.fn((statement: Parameters<ReturnType<typeof getDb>["execute"]>[0]) =>
    getDb().execute(statement),
  ),
});

beforeAll(async () => {
  await getClient().exec(`CREATE SCHEMA relay_connections;
    CREATE TABLE relay_connections.items (id int PRIMARY KEY, owner_id text NOT NULL);`);
});
beforeEach(async () => {
  await getClient().exec(`TRUNCATE relay_connections.items;
    INSERT INTO relay_connections.items (id, owner_id) VALUES (1,'a'), (2,'a'), (3,'b'), (4,'c');`);
});

describe("executeConnections", () => {
  it("runs one page statement and one count statement for any number of keys", async () => {
    const db = executor();
    const results = await relay.executeConnections(db, [
      { input: page("a"), withCount: true },
      { input: page("b"), withCount: true },
      { input: page("c"), withCount: true },
    ]);
    expect(db.execute).toHaveBeenCalledTimes(2);
    expect(results).toEqual([
      expect.objectContaining({ totalCount: 2 }),
      expect.objectContaining({ totalCount: 1 }),
      expect.objectContaining({ totalCount: 1 }),
    ]);
  });

  it("does not read count with withCount: false", async () => {
    const db = executor();
    const results = await relay.executeConnections(db, [
      { input: page("a"), withCount: false },
      { input: page("b"), withCount: false },
    ]);
    expect(db.execute).toHaveBeenCalledTimes(1);
    expect(results).toEqual([
      expect.objectContaining({ totalCount: null }),
      expect.objectContaining({ totalCount: null }),
    ]);
  });

  it("counts only keys with withCount and keeps their positions", async () => {
    const results = await relay.executeConnections(executor(), [
      { input: page("a"), withCount: false },
      { input: page("a"), withCount: true },
    ]);
    expect(results).toEqual([
      expect.objectContaining({ totalCount: null }),
      expect.objectContaining({ totalCount: 2 }),
    ]);
  });

  it("an error of one key stays at its position and does not read its count", async () => {
    const db = executor();
    const results = await relay.executeConnections(db, [
      { input: page("a", { first: 100 }), withCount: true },
      { input: page("b"), withCount: true },
      { input: page("c", {}), withCount: true },
    ]);
    expect(results[0]).toBeInstanceOf(Error);
    expect(results[1]).toMatchObject({ totalCount: 1 });
    expect(results[2]).toBeInstanceOf(Error);
    expect(db.execute).toHaveBeenCalledTimes(2);
  });

  it("empty input does not run SQL", async () => {
    const db = executor();
    await expect(relay.executeConnections(db, [])).resolves.toEqual([]);
    expect(db.execute).not.toHaveBeenCalled();
  });
});
