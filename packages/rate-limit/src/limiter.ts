import { RateLimitUnavailableError } from "./errors.js";

/**
 * Fixed-window rate limiting. A limiter only counts: callers decide what a refused request means
 * for their contract. Every limiter fails closed — when the counter store cannot answer, `consume`
 * throws `RateLimitUnavailableError` instead of admitting the request.
 */

/** One fixed-window bucket: at most `limit` hits of `key` per `windowSeconds`. */
export interface RateLimitRequest {
  /** Bucket key. Personal data (IP, email, phone) is passed only as `rateLimitDigest`. */
  readonly key: string;
  readonly limit: number;
  readonly windowSeconds: number;
}

export interface RateLimitDecision {
  readonly allowed: boolean;
  /** Requests counted in the current window, including this one. */
  readonly current: number;
  /** Seconds until the current window ends, at least 1. */
  readonly retryAfterSeconds: number;
}

export interface RateLimiter {
  consume(request: RateLimitRequest): Promise<RateLimitDecision>;
}

const MAX_KEY_LENGTH = 512;
const MAX_WINDOW_SECONDS = 31 * 24 * 60 * 60;

export function assertRateLimitRequest(request: RateLimitRequest): void {
  if (
    typeof request.key !== "string" ||
    !request.key ||
    request.key.length > MAX_KEY_LENGTH ||
    !Number.isSafeInteger(request.limit) ||
    request.limit < 1 ||
    !Number.isSafeInteger(request.windowSeconds) ||
    request.windowSeconds < 1 ||
    request.windowSeconds > MAX_WINDOW_SECONDS
  ) {
    throw new TypeError("RATE_LIMIT_REQUEST_INVALID");
  }
}

function decision(request: RateLimitRequest, current: number, ttlMs: number): RateLimitDecision {
  return Object.freeze({
    allowed: current <= request.limit,
    current,
    retryAfterSeconds: Math.max(1, Math.ceil(ttlMs / 1_000)),
  });
}

/**
 * Atomic fixed-window increment on the Redis clock: the counter expires at the end of its window,
 * so a key never outlives the window it counts.
 */
const FIXED_WINDOW_SCRIPT =
  "local t = redis.call('TIME'); local now = t[1]*1000 + math.floor(t[2]/1000); local w = tonumber(ARGV[1]); local endAt = (math.floor(now/w)+1)*w; local key = KEYS[1] .. ':' .. math.floor(now/w); local n = redis.call('INCR',key); if n == 1 then redis.call('PEXPIREAT',key,endAt) end; return {n,endAt-now}";

export interface UpstashRateLimitConfiguration {
  readonly url: string;
  readonly token: string;
  /** Namespace prepended to every key, e.g. `apps:http` or `iam:application-auth`. */
  readonly keyPrefix: string;
  readonly timeoutMs?: number;
  readonly fetch?: typeof fetch;
}

/** Counts one hit of `key` in a window of `windowMs`; throws when Upstash cannot answer. */
export async function incrementUpstashFixedWindow(
  configuration: UpstashRateLimitConfiguration,
  key: string,
  windowMs: number,
): Promise<{ readonly current: number; readonly ttlMs: number }> {
  const request = configuration.fetch ?? fetch;
  let response: Response;
  try {
    response = await request(configuration.url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${configuration.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify([
        "EVAL",
        FIXED_WINDOW_SCRIPT,
        "1",
        `${configuration.keyPrefix}:${key}`,
        String(windowMs),
      ]),
      signal: AbortSignal.timeout(configuration.timeoutMs ?? 2_000),
    });
  } catch (error) {
    throw new RateLimitUnavailableError({ cause: error });
  }
  if (!response.ok) {
    // Release the connection now instead of when the unread body is garbage-collected.
    await response.body?.cancel().catch(() => undefined);
    throw new RateLimitUnavailableError({
      cause: new Error(`Upstash responded ${response.status}`),
    });
  }
  let value: { result?: unknown; error?: unknown };
  try {
    value = (await response.json()) as { result?: unknown; error?: unknown };
  } catch (error) {
    throw new RateLimitUnavailableError({ cause: error });
  }
  const result = value.result;
  if (
    value.error ||
    !Array.isArray(result) ||
    result.length !== 2 ||
    !Number.isSafeInteger(result[0]) ||
    !Number.isSafeInteger(result[1])
  ) {
    throw new RateLimitUnavailableError({ cause: new Error("Unexpected Upstash response") });
  }
  return { current: result[0] as number, ttlMs: result[1] as number };
}

/** Production limiter: counters shared by every process through Upstash Redis REST. */
export class UpstashFixedWindowRateLimiter implements RateLimiter {
  constructor(private readonly configuration: UpstashRateLimitConfiguration) {
    if (!configuration.url || !configuration.token || !configuration.keyPrefix) {
      throw new TypeError("RATE_LIMIT_UPSTASH_CONFIGURATION_REQUIRED");
    }
  }

  async consume(request: RateLimitRequest): Promise<RateLimitDecision> {
    assertRateLimitRequest(request);
    const counted = await incrementUpstashFixedWindow(
      this.configuration,
      request.key,
      request.windowSeconds * 1_000,
    );
    return decision(request, counted.current, counted.ttlMs);
  }
}

const SWEEP_INTERVAL_MS = 60_000;

/**
 * Process-local counters for local development and E2E. Not shared between processes, so it is
 * never a production limiter.
 */
export class InMemoryFixedWindowRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, { readonly endsAt: number; count: number }>();
  /** Expired buckets are swept at most once per interval, not on every request. */
  private nextSweepAt = 0;

  constructor(
    private readonly keyPrefix: string,
    private readonly now: () => number = Date.now,
  ) {}

  async consume(request: RateLimitRequest): Promise<RateLimitDecision> {
    assertRateLimitRequest(request);
    const now = this.now();
    const windowMs = request.windowSeconds * 1_000;
    const endsAt = (Math.floor(now / windowMs) + 1) * windowMs;
    const key = `${this.keyPrefix}:${request.key}:${endsAt}`;
    if (now >= this.nextSweepAt) {
      this.evictExpired(now);
      this.nextSweepAt = now + SWEEP_INTERVAL_MS;
    }
    const bucket = this.buckets.get(key) ?? { endsAt, count: 0 };
    bucket.count += 1;
    this.buckets.set(key, bucket);
    return decision(request, bucket.count, endsAt - now);
  }

  private evictExpired(now: number): void {
    for (const [key, bucket] of this.buckets) {
      if (bucket.endsAt <= now) {
        this.buckets.delete(key);
      }
    }
  }
}

/** A limiter for an environment without a counter store: every request is refused as unavailable. */
export class UnavailableRateLimiter implements RateLimiter {
  async consume(request: RateLimitRequest): Promise<RateLimitDecision> {
    assertRateLimitRequest(request);
    throw new RateLimitUnavailableError();
  }
}
