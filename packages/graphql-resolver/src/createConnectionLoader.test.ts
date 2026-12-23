import { describe, expect, it, vi } from "vitest";
import { createConnectionLoader } from "./createConnectionLoader.js";

describe("createConnectionLoader", () => {
  it("batches complete keys, deduplicates equal pages and keeps distinct aliases separate", async () => {
    const batch = vi.fn(async (keys: readonly { parentId: string; first: number }[]) =>
      keys.map((key) => `${key.parentId}:${key.first}`),
    );
    const make = () =>
      createConnectionLoader({ batch, cacheKey: (key) => `${key.parentId}:${key.first}` });
    const loader = make();
    expect(
      await Promise.all([
        loader.load({ parentId: "a", first: 1 }),
        loader.load({ parentId: "b", first: 1 }),
        loader.load({ parentId: "a", first: 2 }),
        loader.load({ parentId: "a", first: 1 }),
      ]),
    ).toEqual(["a:1", "b:1", "a:2", "a:1"]);
    expect(batch).toHaveBeenCalledTimes(1);
    expect(batch.mock.calls[0][0]).toHaveLength(3);
    await loader.load({ parentId: "a", first: 1 });
    expect(batch).toHaveBeenCalledTimes(1);
    await make().load({ parentId: "a", first: 1 });
    expect(batch).toHaveBeenCalledTimes(2);
  });

  it("SC-e5a3: keeps the key order, answers a missing entity with null and forgets the request", async () => {
    const batch = vi.fn(async (keys: readonly string[]) =>
      keys.map((key) => (key === "missing" ? null : key.toUpperCase())),
    );
    const request = () => createConnectionLoader({ batch, cacheKey: (key: string) => key });
    const loader = request();
    expect(await Promise.all(["b", "missing", "a", "b"].map((key) => loader.load(key)))).toEqual([
      "B",
      null,
      "A",
      "B",
    ]);
    expect(batch.mock.calls).toEqual([[["b", "missing", "a"]]]);
    await request().load("a");
    expect(batch).toHaveBeenCalledTimes(2);
  });

  it("SC-e5a3: isolates per-key errors and bounds dispatch size", async () => {
    const bad = new Error("invalid cursor");
    const batch = vi.fn(async (keys: readonly string[]) =>
      keys.map((key) => (key === "bad" ? bad : key)),
    );
    const loader = createConnectionLoader({ batch, cacheKey: (key) => key, maxBatchSize: 2 });
    expect(await loader.loadMany(["a", "bad", "b", "c", "d"])).toEqual(["a", bad, "b", "c", "d"]);
    expect(batch.mock.calls.map(([keys]) => keys.length)).toEqual([2, 2, 1]);
  });
});
