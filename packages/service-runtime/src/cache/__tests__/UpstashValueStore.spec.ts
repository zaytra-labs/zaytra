import { afterEach, describe, expect, it } from "@jest/globals";
import { UpstashValueStore, defaultCacheOptions } from "@zaytra/cache";

const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Upstash does not respond: the request hangs until the signal aborts it. */
function hangingFetch() {
  const signals: AbortSignal[] = [];
  globalThis.fetch = ((_url: unknown, init?: { signal?: AbortSignal }) => {
    const signal = init?.signal;
    if (signal) {
      signals.push(signal);
    }
    return new Promise((_resolve, reject) => {
      signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  }) as typeof fetch;
  return signals;
}

describe("UpstashValueStore", () => {
  it("aborts the HTTP request itself when the read times out", async () => {
    const signals = hangingFetch();
    const store = new UpstashValueStore("https://upstash.test", "token", {
      ...defaultCacheOptions,
      request_timeout_ms: 30,
    });

    await expect(store.read("c:test:a")).rejects.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(signals.length).toBeGreaterThan(0);
    expect(signals.every((signal) => signal.aborted)).toBe(true);
  });

  it("reads the entries of one tick in a single pipelined HTTP request", async () => {
    const requests: { url: string; body: unknown }[] = [];
    globalThis.fetch = (async (url: unknown, init?: { body?: string }) => {
      const body = JSON.parse(init?.body ?? "null") as unknown;
      requests.push({ url: String(url), body });
      const pipelined = Array.isArray(body) && Array.isArray(body[0]);
      const commands = pipelined ? (body as unknown[]) : [body];
      const results = commands.map(() => ({ result: [null, null, null] }));
      return new Response(JSON.stringify(pipelined ? results : results[0]));
    }) as typeof fetch;
    const store = new UpstashValueStore("https://upstash.test", "token", defaultCacheOptions);

    const reads = await Promise.all(Array.from({ length: 5 }, (_, i) => store.read(`c:test:${i}`)));

    expect(reads.every((read) => read === null)).toBe(true);
    expect(requests).toHaveLength(1);
    expect(requests[0]!.url).toMatch(/pipeline$/);
  });
});
