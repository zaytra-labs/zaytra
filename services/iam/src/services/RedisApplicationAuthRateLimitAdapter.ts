import type {
  ApplicationAuthRateLimitConsumeInput,
  ApplicationAuthRateLimitConsumeResult,
  ApplicationAuthRateLimitPort,
} from "./ApplicationAuthRateLimiter.js";

// The window starts with the first admitted request. Denials and checks without consumption
// (`peek`) do not consume the limit, do not create a counter and do not extend the window. Redis
// executes the script atomically. A counter without expiry (for example, after PERSIST or an
// incomplete restore) gets a new window instead of blocking the key forever: otherwise the
// mandatory limit would answer 503 until manual cleanup.
const CHECK = `
local count = tonumber(redis.call('GET', KEYS[1]) or '0')
if count == nil or count < 0 then
  return redis.error_reply('IAM_RATE_LIMIT_COUNTER_INVALID')
end
local ttl = redis.call('PTTL', KEYS[1])
if count > 0 and ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[2])
  ttl = tonumber(ARGV[2])
end
local limit = tonumber(ARGV[1])
if ARGV[3] == 'consume' and count < limit then
  count = redis.call('INCR', KEYS[1])
  if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[2]) end
  return {1, redis.call('PTTL', KEYS[1])}
end
if count < limit then return {1, math.max(0, ttl)} end
return {0, math.max(0, ttl)}
`;

/** Shared counters of all IAM replicas, independent of the application version and cache mode. */
export class RedisApplicationAuthRateLimitAdapter implements ApplicationAuthRateLimitPort {
  constructor(
    private readonly url: string,
    private readonly token: string,
    private readonly request: typeof fetch = fetch,
  ) {
    if (!url || !token) {
      throw new Error("IAM application auth requires Redis URL and token");
    }
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) {
      throw new Error("Invalid IAM rate limit Redis URL");
    }
  }

  async assertReady(): Promise<void> {
    if ((await this.command(["PING"])) !== "PONG") {
      throw new Error("IAM rate limit Redis is unavailable");
    }
  }

  consume(
    input: ApplicationAuthRateLimitConsumeInput,
  ): Promise<ApplicationAuthRateLimitConsumeResult> {
    return this.check(input, "consume");
  }

  peek(
    input: ApplicationAuthRateLimitConsumeInput,
  ): Promise<ApplicationAuthRateLimitConsumeResult> {
    return this.check(input, "peek");
  }

  private async check(
    input: ApplicationAuthRateLimitConsumeInput,
    operation: "consume" | "peek",
  ): Promise<ApplicationAuthRateLimitConsumeResult> {
    if (
      !input.key ||
      input.key.length > 512 ||
      !Number.isSafeInteger(input.limit) ||
      input.limit < 1 ||
      !Number.isSafeInteger(input.windowSeconds) ||
      input.windowSeconds < 1 ||
      input.windowSeconds > 31 * 24 * 60 * 60
    ) {
      throw new Error("IAM rate limit request is invalid");
    }
    const value = await this.command([
      "EVAL",
      CHECK,
      "1",
      `iam:auth:rate-limit:${input.key}`,
      String(input.limit),
      String(input.windowSeconds * 1000),
      operation,
    ]);
    if (
      !Array.isArray(value) ||
      value.length !== 2 ||
      (value[0] !== 0 && value[0] !== 1) ||
      !Number.isSafeInteger(value[1]) ||
      value[1] < 0
    ) {
      throw new Error("Invalid IAM rate limit Redis response");
    }
    return value[0] === 1
      ? { allowed: true }
      : { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(value[1] / 1000)) };
  }

  private async command(command: string[]): Promise<unknown> {
    const response = await this.request(this.url, {
      method: "POST",
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) {
      throw new Error("IAM rate limit Redis is unavailable");
    }
    const value = (await response.json()) as { result?: unknown; error?: unknown };
    if (!value || value.error || !("result" in value)) {
      throw new Error("Invalid IAM rate limit Redis response");
    }
    return value.result;
  }
}
