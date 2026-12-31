import assert from "node:assert/strict";
import { it } from "node:test";
import { Cache, defineCachedQuery, MemoryCacheStore } from "../src/index.js";

it("rejects incompatible hits at every level and replaces them only after a successful reload", async () => {
  const store = new MemoryCacheStore();
  const definition = defineCachedQuery<string>({
    service: "example",
    name: "test.compatibility",
    version: 1,
    scope: "global",
    vary: [],
    versionLease: false,
    tags: () => ["example:item:one"],
    compatibleHit: (key, value, coverage) =>
      key === "one" && coverage.complete && value === "current",
  });
  const reader = new Cache(store, { mode: "on" });
  let count = 0;
  let value = "old";
  const load = async () => {
    count++;
    return value;
  };
  await reader.sessions.run(async () => {
    assert.equal(await reader.get(definition, "one", load), "old");
    value = "current";
    await assert.rejects(
      reader.get(definition, "one", async () => {
        throw new Error("offline");
      }),
      /offline/,
    );
    assert.equal(await reader.get(definition, "one", load), "current");
    assert.equal(await reader.get(definition, "one", load), "current");
  });
  const other = new Cache(store, { mode: "on" });
  assert.equal(await other.get(definition, "one", load), "current");
  assert.equal(count, 2);
  store.bump(["example:item:one"]);
  await other.get(definition, "one", load);
  assert.equal(count, 3);
  reader.close();
  other.close();
});
