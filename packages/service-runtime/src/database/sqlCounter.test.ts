import { describe, expect, it } from "@jest/globals";
import {
  createSqlCounterServerExtension,
  currentSqlCounter,
  graphqlOperationName,
  instrumentPgPool,
  instrumentSqlClient,
  isSqlCountHeaderEnabled,
  isSqlCounterEnabled,
  sqlSourceLabel,
  withSqlCounter,
  type SqlCounterSnapshot,
} from "./sqlCounter.js";

function fakeClient() {
  return {
    async query(text: string | { text: string }) {
      return { rows: [{ text: typeof text === "string" ? text : text.text }] };
    },
    async exec(_text: string) {
      return [{ rows: [] }];
    },
    async transaction<T>(fn: (tx: { query(text: string): Promise<unknown> }) => Promise<T>) {
      const tx = { query: async (_text: string) => ({ rows: [{ id: 1 }, { id: 2 }] }) };
      return fn(tx);
    },
  };
}

describe("sqlSourceLabel", () => {
  it("uses a leading SQL comment as the source", () => {
    expect(sqlSourceLabel("/* apps:installations */ SELECT 1")).toBe("apps:installations");
  });

  it("falls back to the verb and the first table", () => {
    expect(sqlSourceLabel('select "id" from "apps"."installations" where "id" = $1')).toBe(
      'select "apps"."installations"',
    );
    expect(sqlSourceLabel("BEGIN")).toBe("begin");
  });
});

describe("isSqlCounterEnabled", () => {
  it("is off unless the variable is set to a truthy value", () => {
    expect(isSqlCounterEnabled({})).toBe(false);
    expect(isSqlCounterEnabled({ ZAYTRA_SQL_COUNTER: "0" })).toBe(false);
    expect(isSqlCounterEnabled({ ZAYTRA_SQL_COUNTER: "false" })).toBe(false);
    expect(isSqlCounterEnabled({ ZAYTRA_SQL_COUNTER: "1" })).toBe(true);
  });

  it("never sends the header from a production process", () => {
    expect(isSqlCountHeaderEnabled({ ZAYTRA_SQL_COUNTER: "1" })).toBe(true);
    expect(isSqlCountHeaderEnabled({ ZAYTRA_SQL_COUNTER: "1", NODE_ENV: "production" })).toBe(
      false,
    );
    expect(isSqlCountHeaderEnabled({})).toBe(false);
  });
});

describe("instrumentSqlClient", () => {
  it("counts statements of the caller's operation only", async () => {
    const client = instrumentSqlClient(fakeClient());
    await client.query("select 1 from outside");

    const { counter } = await withSqlCounter("op", async () => {
      await client.query("/* a */ select 1");
      await Promise.all([client.query("/* a */ select 2"), client.query({ text: "/* b */ x" })]);
      await client.exec("/* c */ select 3");
      await client.transaction((tx) => tx.query("/* tx */ select 4"));
    });

    expect(counter.count).toBe(5);
    expect(counter.countBySourcePrefix("a")).toBe(2);
    expect(counter.snapshot().sources[0]).toMatchObject({ source: "a", count: 2 });
    expect(counter.rows).toBe(5);
    expect(counter.bytes).toBeGreaterThan(0);
  });

  it("keeps concurrent operations apart", async () => {
    const client = instrumentSqlClient(fakeClient());
    const [first, second] = await Promise.all([
      withSqlCounter("first", async () => {
        await client.query("select 1");
        await client.query("select 2");
      }),
      withSqlCounter("second", () => client.query("select 3")),
    ]);
    expect(first.counter.count).toBe(2);
    expect(second.counter.count).toBe(1);
    expect(currentSqlCounter()).toBeUndefined();
  });

  it("measures statement time, separating parallel from elapsed time", async () => {
    const client = instrumentSqlClient({
      query: (text: string) =>
        new Promise((resolve) => setTimeout(() => resolve({ rows: [{ text }] }), 30)),
    });
    const { counter } = await withSqlCounter("op", async () => {
      await Promise.all([client.query("/* a */ select 1"), client.query("/* a */ select 2")]);
    });
    const snapshot = counter.snapshot();
    expect(snapshot.durationMs).toBeGreaterThanOrEqual(50);
    expect(snapshot.activeMs).toBeGreaterThanOrEqual(25);
    expect(snapshot.activeMs).toBeLessThan(snapshot.durationMs);
    expect(snapshot.maxMs).toBeLessThanOrEqual(snapshot.durationMs);
    expect(snapshot.sources[0]).toMatchObject({ source: "a", durationMs: snapshot.durationMs });
  });

  it("measures failed statements", async () => {
    const client = instrumentSqlClient({
      query: (_text: string) => Promise.reject(new Error("failed")),
    });
    const { counter } = await withSqlCounter("op", () => client.query("select 1").catch(() => 0));
    await Promise.resolve();
    expect(counter.count).toBe(1);
    expect(counter.snapshot().activeMs).toBeGreaterThanOrEqual(0);
    expect((counter as unknown as { inFlight: number }).inFlight).toBe(0);
  });

  it("is idempotent", async () => {
    const client = instrumentSqlClient(instrumentSqlClient(fakeClient()));
    const { counter } = await withSqlCounter("op", () => client.query("select 1"));
    expect(counter.count).toBe(1);
  });
});

describe("instrumentPgPool", () => {
  function fakePool() {
    const physical = {
      async query(text: string) {
        return { rows: [{ text }] };
      },
    };
    const pool = {
      async query(text: string) {
        // Mirrors pg-pool: pool.query checks out a client through the callback form.
        return new Promise((resolve) => {
          pool.connect((_error: unknown, client: typeof physical) => {
            resolve(client.query(text));
          });
        });
      },
      connect(callback?: (error: unknown, client: typeof physical) => void): any {
        const client = Object.assign(physical, { release: () => undefined });
        if (callback) {
          callback(null, client);
          return undefined;
        }
        return Promise.resolve(client);
      },
    };
    return pool;
  }

  it("counts pool.query once and checked out clients until release", async () => {
    const pool = instrumentPgPool(fakePool());
    const { counter } = await withSqlCounter("op", async () => {
      await pool.query("select 1");
      const client = await pool.connect();
      await client.query("BEGIN");
      await client.query("select 2");
      await client.query("COMMIT");
      client.release();
      // After release the client is plain again: pool.query must not count it twice.
      await pool.query("select 3");
    });
    expect(counter.count).toBe(5);
  });
});

describe("createSqlCounterServerExtension", () => {
  it("labels a request with its operation name, logs it and sends the total", async () => {
    const hooks = new Map<string, (...args: any[]) => unknown>();
    const logged: SqlCounterSnapshot[] = [];
    const client = instrumentSqlClient(fakeClient());
    createSqlCounterServerExtension({ service: "test", log: (snapshot) => logged.push(snapshot) })({
      addHook: (name, hook) => hooks.set(name, hook),
    });
    const request: Record<string, unknown> = {
      url: "/graphql",
      body: { query: "query MenuByHandle { menu { id } }" },
    };
    const headers: Record<string, string> = {};
    const reply = { header: (name: string, value: string) => (headers[name] = value) };

    await new Promise<void>((resolve) =>
      hooks.get("onRequest")!(request, reply, () => {
        hooks.get("preValidation")!(request, reply, () => {
          hooks.get("preHandler")!(request, reply, async () => {
            await client.query("select 1");
            await client.query("select 2");
            resolve();
          });
        });
      }),
    );
    hooks.get("onSend")!(request, reply, "{}", () => undefined);
    hooks.get("onResponse")!(request, reply, () => undefined);

    expect(headers["x-zaytra-sql-count"]).toBe("2");
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ label: "MenuByHandle", count: 2 });
    expect((logged[0] as { requestMs?: number }).requestMs).toBeGreaterThanOrEqual(0);
  });

  it("does not register the header hook when the header is off", () => {
    const hooks = new Map<string, (...args: any[]) => unknown>();
    createSqlCounterServerExtension({ service: "test", header: false })({
      addHook: (name, hook) => hooks.set(name, hook),
    });
    expect(hooks.has("onSend")).toBe(false);
    expect(hooks.has("onResponse")).toBe(true);
  });

  it("reads the operation name from the body", () => {
    expect(graphqlOperationName({ operationName: "A", query: "query B { x }" })).toBe("A");
    expect(graphqlOperationName({ query: "query B($id: ID!) { x }" })).toBe("B");
    expect(graphqlOperationName(undefined)).toBeUndefined();
  });
});
