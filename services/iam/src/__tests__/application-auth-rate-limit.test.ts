import { describe, it, expect } from "@jest/globals";
import { RedisApplicationAuthRateLimitAdapter } from "../services/RedisApplicationAuthRateLimitAdapter.js";
import { ApplicationAuthRateLimiter } from "../services/ApplicationAuthRateLimiter.js";

const input = { key: "bucket", limit: 2, windowSeconds: 60 };
describe("shared application auth rate limiter", () => {
  it("checks storage availability before the runtime is ready", async () => {
    expect(() => new RedisApplicationAuthRateLimitAdapter("", "")).toThrow();
    const store = new RedisApplicationAuthRateLimitAdapter("http://redis.test", "token", async () =>
      Response.json({ result: "PONG" }),
    );
    await expect(store.assertReady()).resolves.toBeUndefined();
  });
  it("uses an atomic command and returns the remainder of the window", async () => {
    const commands: string[][] = [];
    const replies = [
      [1, 60000],
      [1, 59800],
      [0, 59500],
    ];
    const store = new RedisApplicationAuthRateLimitAdapter(
      "http://redis.test",
      "token",
      async (_url, init) => {
        commands.push(JSON.parse(String(init?.body)));
        return Response.json({ result: replies[commands.length - 1] });
      },
    );
    expect(await store.consume(input)).toEqual({ allowed: true });
    expect(await store.consume(input)).toEqual({ allowed: true });
    expect(await store.consume(input)).toEqual({ allowed: false, retryAfterSeconds: 60 });
    expect(commands[0][0]).toBe("EVAL");
    expect(commands[0][3]).toBe("iam:auth:rate-limit:bucket");
    expect(commands[0].slice(4)).toEqual(["2", "60000", "consume"]);
  });
  it("SC-k4rq: a check without consumption passes the peek mode", async () => {
    const commands: string[][] = [];
    const store = new RedisApplicationAuthRateLimitAdapter(
      "http://redis.test",
      "token",
      async (_url, init) => {
        commands.push(JSON.parse(String(init?.body)));
        return Response.json({ result: [0, 1200] });
      },
    );
    expect(await store.peek(input)).toEqual({ allowed: false, retryAfterSeconds: 2 });
    expect(commands[0].slice(4)).toEqual(["2", "60000", "peek"]);
  });
  it("rejects an invalid bucket before accessing Redis", async () => {
    let calls = 0;
    const store = new RedisApplicationAuthRateLimitAdapter(
      "http://redis.test",
      "token",
      async () => {
        calls += 1;
        return Response.json({ result: [1, 1] });
      },
    );
    await expect(store.consume({ key: "", limit: 1, windowSeconds: 60 })).rejects.toThrow();
    await expect(store.consume({ key: "k", limit: 0, windowSeconds: 60 })).rejects.toThrow();
    await expect(store.peek({ key: "k", limit: 1, windowSeconds: 0 })).rejects.toThrow();
    expect(calls).toBe(0);
  });
  it.each([
    { error: "failure" },
    { result: [1, -1] },
    { result: ["1", 100] },
    { result: [2, 100] },
    {},
  ])("denies on an invalid response %j", async (response) => {
    const store = new RedisApplicationAuthRateLimitAdapter("http://redis.test", "token", async () =>
      Response.json(response),
    );
    const limiter = new ApplicationAuthRateLimiter(store);
    await expect(
      limiter.assertPasswordSignIn({
        realmId: "app",
        normalizedEmail: "user@example.com",
        ip: "192.0.2.1",
        secret: "secret",
      }),
    ).rejects.toMatchObject({ statusCode: 503 });
  });
});

const redisIntegration = process.env.IAM_RATE_LIMIT_TEST_URL ? describe : describe.skip;
redisIntegration("shared Redis counters", () => {
  it("SC-r9l1: two replicas share one limit under concurrent requests", async () => {
    const stores = [0, 1].map(
      () =>
        new RedisApplicationAuthRateLimitAdapter(
          process.env.IAM_RATE_LIMIT_TEST_URL!,
          process.env.IAM_RATE_LIMIT_TEST_TOKEN!,
        ),
    );
    await Promise.all(stores.map((store) => store.assertReady()));
    const key = `test-${crypto.randomUUID()}`;
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        stores[i % 2].consume({ key, limit: 5, windowSeconds: 2 }),
      ),
    );
    expect(results.filter((result) => result.allowed)).toHaveLength(5);
    expect(
      results
        .filter((result) => !result.allowed)
        .every((result) => result.retryAfterSeconds! > 0 && result.retryAfterSeconds! <= 2),
    ).toBe(true);
  });
  it("SC-k4rl allows one of two simultaneous requests to different instances", async () => {
    const stores = [0, 1].map(
      () =>
        new RedisApplicationAuthRateLimitAdapter(
          process.env.IAM_RATE_LIMIT_TEST_URL!,
          process.env.IAM_RATE_LIMIT_TEST_TOKEN!,
        ),
    );
    for (let round = 0; round < 10; round += 1) {
      const bucket = { key: `test-${crypto.randomUUID()}`, limit: 1, windowSeconds: 30 };
      const results = await Promise.all(stores.map((store) => store.consume(bucket)));
      expect(results.filter((result) => result.allowed)).toEqual([{ allowed: true }]);
      const refused = results.find((result) => !result.allowed)!;
      expect(refused.retryAfterSeconds).toBeGreaterThan(0);
      expect(refused.retryAfterSeconds).toBeLessThanOrEqual(30);
    }
  });
  it("SC-k4rq: peek does not create a counter, a denial does not extend the window", async () => {
    const store = new RedisApplicationAuthRateLimitAdapter(
      process.env.IAM_RATE_LIMIT_TEST_URL!,
      process.env.IAM_RATE_LIMIT_TEST_TOKEN!,
    );
    const bucket = { key: `test-${crypto.randomUUID()}`, limit: 1, windowSeconds: 2 };
    expect(await store.peek(bucket)).toEqual({ allowed: true });
    expect(await store.peek(bucket)).toEqual({ allowed: true });
    expect(await store.consume(bucket)).toEqual({ allowed: true });
    const refused = await store.consume(bucket);
    expect(refused.allowed).toBe(false);
    expect((await store.peek(bucket)).allowed).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 2_100));
    expect(await store.consume(bucket)).toEqual({ allowed: true });
  });
  it("a counter without expiry gets a new window instead of a permanent block", async () => {
    const store = new RedisApplicationAuthRateLimitAdapter(
      process.env.IAM_RATE_LIMIT_TEST_URL!,
      process.env.IAM_RATE_LIMIT_TEST_TOKEN!,
    );
    const bucket = { key: `test-${crypto.randomUUID()}`, limit: 1, windowSeconds: 2 };
    const command = (
      store as unknown as { command(command: string[]): Promise<unknown> }
    ).command.bind(store);
    await command(["SET", `iam:auth:rate-limit:${bucket.key}`, "1"]);
    const refused = await store.consume(bucket);
    expect(refused.allowed).toBe(false);
    expect(refused.retryAfterSeconds).toBeLessThanOrEqual(2);
    expect(await command(["PTTL", `iam:auth:rate-limit:${bucket.key}`])).toBeGreaterThan(0);
    await new Promise((resolve) => setTimeout(resolve, 2_100));
    expect(await store.consume(bucket)).toEqual({ allowed: true });
  });
});
