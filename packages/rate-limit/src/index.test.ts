import assert from "node:assert/strict";
import { test } from "node:test";
import {
  consumeRateLimits,
  InMemoryFixedWindowRateLimiter,
  rateLimitDigest,
  RateLimitUnavailableError,
  UnavailableRateLimiter,
  UpstashFixedWindowRateLimiter,
} from "./index.js";

test("in-memory limiter counts per key and window", async () => {
  let now = 10_000;
  const limiter = new InMemoryFixedWindowRateLimiter("test", () => now);
  const request = { key: "ip:a", limit: 2, windowSeconds: 10 };
  assert.equal((await limiter.consume(request)).allowed, true);
  assert.equal((await limiter.consume(request)).allowed, true);
  const third = await limiter.consume(request);
  assert.equal(third.allowed, false);
  assert.equal(third.current, 3);
  assert.equal(third.retryAfterSeconds, 10);
  assert.equal((await limiter.consume({ ...request, key: "ip:b" })).allowed, true);
  now = 20_000;
  assert.equal((await limiter.consume(request)).current, 1);
});

test("upstash limiter sends a namespaced fixed-window increment", async () => {
  let body: unknown;
  const limiter = new UpstashFixedWindowRateLimiter({
    url: "https://redis.test",
    token: "token",
    keyPrefix: "apps:http",
    fetch: (async (_url: string, init: RequestInit) => {
      body = JSON.parse(String(init.body));
      return new Response(JSON.stringify({ result: [4, 1_500] }));
    }) as typeof fetch,
  });
  const result = await limiter.consume({ key: "phone:x", limit: 3, windowSeconds: 3600 });
  assert.deepEqual(result, { allowed: false, current: 4, retryAfterSeconds: 2 });
  const command = body as string[];
  assert.equal(command[0], "EVAL");
  assert.equal(command[3], "apps:http:phone:x");
  assert.equal(command[4], "3600000");
});

test("limiters fail closed", async () => {
  const unavailable = [
    async () => new Response("", { status: 503 }),
    async () => new Response(JSON.stringify({ error: "ERR" })),
    async () => new Response(JSON.stringify({ result: [1] })),
    async () => {
      throw new Error("offline");
    },
  ];
  for (const fetchImpl of unavailable) {
    const broken = new UpstashFixedWindowRateLimiter({
      url: "https://redis.test",
      token: "token",
      keyPrefix: "apps",
      fetch: fetchImpl as unknown as typeof fetch,
    });
    await assert.rejects(
      broken.consume({ key: "k", limit: 1, windowSeconds: 1 }),
      RateLimitUnavailableError,
    );
  }
  await assert.rejects(
    new UnavailableRateLimiter().consume({ key: "k", limit: 1, windowSeconds: 1 }),
    RateLimitUnavailableError,
  );
});

test("a failed Upstash response releases its body", async () => {
  const response = new Response("busy", { status: 503 });
  const limiter = new UpstashFixedWindowRateLimiter({
    url: "https://redis.test",
    token: "token",
    keyPrefix: "apps",
    fetch: (async () => response) as unknown as typeof fetch,
  });
  await assert.rejects(
    limiter.consume({ key: "k", limit: 1, windowSeconds: 1 }),
    RateLimitUnavailableError,
  );
  assert.equal(response.bodyUsed, true);
});

test("invalid requests and configuration are rejected", async () => {
  const limiter = new InMemoryFixedWindowRateLimiter("x");
  for (const request of [
    { key: "", limit: 1, windowSeconds: 1 },
    { key: "k".repeat(513), limit: 1, windowSeconds: 1 },
    { key: "k", limit: 0, windowSeconds: 1 },
    { key: "k", limit: 1, windowSeconds: 0 },
    { key: "k", limit: 1.5, windowSeconds: 1 },
    { key: "k", limit: 1, windowSeconds: 32 * 24 * 60 * 60 },
  ]) {
    await assert.rejects(limiter.consume(request), TypeError, JSON.stringify(request));
  }
  assert.throws(
    () =>
      new UpstashFixedWindowRateLimiter({ url: "https://redis.test", token: "", keyPrefix: "x" }),
    TypeError,
  );
});

test("consumeRateLimits stops at the first refused bucket", async () => {
  const limiter = new InMemoryFixedWindowRateLimiter("test", () => 0);
  const first = { key: "first", limit: 1, windowSeconds: 60 };
  const second = { key: "second", limit: 1, windowSeconds: 60 };
  assert.deepEqual(await consumeRateLimits(limiter, [first, second]), { allowed: true });
  assert.deepEqual(await consumeRateLimits(limiter, [first, second]), {
    allowed: false,
    key: "first",
    retryAfterSeconds: 60,
  });
  // The refused request did not spend the second bucket beyond the first allowed hit.
  assert.equal((await limiter.consume(second)).current, 2);
});

test("digest hides personal data and depends on the secret", () => {
  const digest = rateLimitDigest("secret", "project", "user@example.com");
  assert.doesNotMatch(digest, /example/u);
  assert.equal(digest, rateLimitDigest("secret", "project", "user@example.com"));
  assert.notEqual(digest, rateLimitDigest("other", "project", "user@example.com"));
  assert.notEqual(digest, rateLimitDigest("secret", "projectuser", "@example.com"));
  assert.throws(() => rateLimitDigest("", "x"), TypeError);
});
