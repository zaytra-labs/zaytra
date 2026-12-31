import { it } from "node:test";
import assert from "node:assert/strict";
import { UpstashValueStore, resolveCacheOptions } from "../src/index.js";
import { prepareEntry } from "../src/codec.js";

it("reuses the encoded payload, counts raw bytes and isolates L2 failures", async (t) => {
  const config = resolveCacheOptions({
    request_timeout_ms: 2000,
    breaker: { failure_threshold: 1, open_ms: 3000 },
  });
  const values = new UpstashValueStore("https://example.invalid", "test", config);
  const entry = {
    v: { amount: 4n, date: new Date(0) },
    d: [],
    complete: true,
    u: Date.now() + 10000,
  };
  const { fields, bytes } = prepareEntry(entry, config.max_entry_bytes);
  assert.ok(fields);
  let payload: string[] = [];
  let offline = false;
  t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
    if (offline) {
      throw new Error("offline");
    }
    const commands = JSON.parse(String(init.body)) as string[][];
    return Response.json(
      commands.map((command) => {
        if (command[0]!.toLowerCase() === "eval") {
          payload = command.slice(-3);
          return { result: 1 };
        }
        return { result: payload.map((v) => Buffer.from(v).toString("base64")) };
      }),
    );
  });
  await values.write("key", { ...entry, v: { amount: 9n, date: new Date(1) } }, fields);
  assert.deepEqual(payload, [fields.v, fields.d, fields.u]);
  assert.deepEqual(await values.read("key"), { ...entry, bytes });
  offline = true;
  await assert.rejects(values.read("key"));
  assert.equal(values.isAvailable(), false);
  t.mock.method(Date, "now", () => Number.MAX_SAFE_INTEGER);
  assert.equal(values.isAvailable(), false);
});
