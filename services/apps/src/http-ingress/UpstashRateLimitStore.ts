import { KernelError } from "@zaytra/service-runtime";
type StoreOptions = { timeWindow?: number };
type StoreCallback = (error: Error | null, result?: { current: number; ttl: number }) => void;

const script =
  "local t = redis.call('TIME'); local now = t[1]*1000 + math.floor(t[2]/1000); local w = tonumber(ARGV[1]); local endAt = (math.floor(now/w)+1)*w; local key = KEYS[1] .. ':' .. math.floor(now/w); local n = redis.call('INCR',key); if n == 1 then redis.call('PEXPIREAT',key,endAt) end; return {n,endAt-now}";

function credentials() {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    throw new KernelError(
      "APP_HTTP_REDIS_CONFIGURATION_REQUIRED",
      "APP_HTTP_REDIS_CONFIGURATION_REQUIRED",
    );
  }
  return { url, token };
}

export async function pingUpstash(): Promise<void> {
  const { url, token } = credentials();
  const response = await fetch(url, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(["PING"]),
    signal: AbortSignal.timeout(2000),
  });
  if (!response.ok || ((await response.json()) as { result?: string }).result !== "PONG") {
    throw new KernelError("APP_HTTP_REDIS_UNAVAILABLE", "APP_HTTP_REDIS_UNAVAILABLE");
  }
}

type RateLimitScope = "ip" | "installation" | "route";

/**
 * Counts one request in a fixed window bucket. Throws APP_HTTP_REDIS_UNAVAILABLE when Redis cannot
 * answer: ingress fails closed with 503 instead of admitting unbounded traffic.
 */
export async function consumeRateLimit(
  scope: RateLimitScope,
  key: string,
  timeWindow: number,
): Promise<{ current: number; ttl: number }> {
  const { url, token } = credentials();
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(["EVAL", script, "1", `apps:http:${scope}:${key}`, String(timeWindow)]),
      signal: AbortSignal.timeout(2000),
    });
  } catch {
    throw new KernelError("APP_HTTP_REDIS_UNAVAILABLE", "APP_HTTP_REDIS_UNAVAILABLE");
  }
  if (!response.ok) {
    throw new KernelError("APP_HTTP_REDIS_UNAVAILABLE", "APP_HTTP_REDIS_UNAVAILABLE");
  }
  const value = (await response.json()) as { result?: [number, number]; error?: string };
  if (!value.result || value.error) {
    throw new KernelError("APP_HTTP_REDIS_UNAVAILABLE", "APP_HTTP_REDIS_UNAVAILABLE");
  }
  return { current: value.result[0], ttl: value.result[1] };
}

interface RateLimitStore {
  incr(key: string, callback: StoreCallback): void;
  child(options: object): RateLimitStore;
}

export function upstashRateLimitStore(
  scope: RateLimitScope,
): new (options: object) => RateLimitStore {
  return class UpstashRateLimitStore {
    private readonly options: StoreOptions;

    constructor(options: object) {
      this.options = options as StoreOptions;
      credentials();
    }

    incr(key: string, report: StoreCallback): void {
      void this.increment(key).then(
        (result) => report(null, result),
        () => report(new KernelError("APP_HTTP_REDIS_UNAVAILABLE", "APP_HTTP_REDIS_UNAVAILABLE")),
      );
    }

    child(options: object): UpstashRateLimitStore {
      return new UpstashRateLimitStore(options);
    }

    private increment(key: string): Promise<{ current: number; ttl: number }> {
      return consumeRateLimit(scope, key, this.options.timeWindow ?? 60_000);
    }
  };
}
