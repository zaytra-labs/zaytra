import { Redis } from "@upstash/redis";
import { decode, entryBytes, type EncodedEntry } from "../codec.js";

import type { CacheEntry, CacheOptions } from "../types.js";
import type { ValueStore } from "./CacheStore.js";
/**
 * L2 values in Upstash. Tag versions are not stored here (`cache.tag_versions` is in Postgres), so
 * the breaker disables only L2: L1 and versions work while Upstash is unavailable.
 */
export class UpstashValueStore implements ValueStore {
  private readonly redis: Redis;
  private failures = 0;
  private openUntil = 0;
  constructor(
    url: string,
    token: string,
    private readonly options: CacheOptions,
  ) {
    // The timeout cancels the HTTP request itself: a signal is created for each client request
    // (including each automatic batch). A single wait via Promise.race released the caller but left
    // the request hanging, and under Upstash latency the hung requests piled up and slowed down
    // subsequent ones.
    this.redis = new Redis({
      url,
      token,
      enableAutoPipelining: true,
      automaticDeserialization: false,
      retry: false,
      signal: () => AbortSignal.timeout(options.request_timeout_ms),
    });
  }
  async ping() {
    return (await this.request("ping", 1, () => this.redis.ping())) === "PONG";
  }
  isAvailable(): boolean {
    return performance.now() >= this.openUntil;
  }
  private async request<T>(op: string, commands: number, fn: () => Promise<T>): Promise<T> {
    if (performance.now() < this.openUntil) {
      throw new Error("CACHE_BREAKER_OPEN");
    }
    const start = performance.now();

    this.options.metric("cache_redis_commands_total", commands, { op });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        fn(),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(
            () => reject(new Error("CACHE_L2_TIMEOUT")),
            this.options.request_timeout_ms,
          );
          timer.unref?.();
        }),
      ]);
      this.failures = 0;
      this.openUntil = 0;
      this.options.metric("cache_breaker_state", 0);
      return result;
    } catch (error) {
      if (++this.failures >= this.options.breaker.failure_threshold) {
        this.openUntil = performance.now() + this.options.breaker.open_ms;
        this.options.metric("cache_breaker_state", 1);
      }
      throw error;
    } finally {
      clearTimeout(timer);
      this.options.metric("cache_l2_request_duration_seconds", (performance.now() - start) / 1000, {
        op,
      });
    }
  }
  async read(key: string): Promise<(CacheEntry & { bytes: number }) | null> {
    const raw = await this.request("read", 1, () => this.readFields(key));
    if (!raw?.v || !raw.d || !raw.u) {
      return null;
    }
    try {
      const bytes = entryBytes({ v: raw.v, d: raw.d, u: raw.u });
      if (bytes > this.options.max_entry_bytes) {
        return null;
      }
      const entry: CacheEntry = {
        v: decode(raw.v),
        d: JSON.parse(raw.d),
        u: Number(raw.u),
        complete: true,
      };
      if (
        !Array.isArray(entry.d) ||
        !Number.isFinite(entry.u) ||
        entry.d.length > this.options.max_deps ||
        entry.d.some(
          (p) => !Array.isArray(p) || p.length !== 2 || p.some((v) => typeof v !== "string"),
        )
      ) {
        return null;
      }
      return { ...entry, bytes };
    } catch {
      return null;
    }
  }
  /**
   * Fields `v`, `d`, `u` of an entry in a single `HMGET`. The SDK excludes `HGETALL` from automatic
   * batches, so each `HGETALL` read went out as a separate HTTP request; `HMGET`s of reads of one
   * tick go out as a single batch. Without automatic deserialization the SDK returns an array of
   * field values.
   */
  private async readFields(key: string): Promise<{ v?: string; d?: string; u?: string } | null> {
    const values = (await this.redis.hmget(key, "v", "d", "u")) as unknown;
    if (!Array.isArray(values)) {
      return (values as { v?: string; d?: string; u?: string } | null) ?? null;
    }
    const [v, d, u] = values as (string | null)[];
    return { v: v ?? undefined, d: d ?? undefined, u: u ?? undefined };
  }
  async write(key: string, entry: CacheEntry, fields: EncodedEntry) {
    if (!entry.complete || entry.u <= Date.now()) {
      return;
    }
    // `EVAL` costs one command plus one for each `redis.call`.
    await this.request("write", 3, async () => {
      // The HASH and its absolute expiry are published atomically.
      await this.redis.eval(
        "redis.call('HSET',KEYS[1],'v',ARGV[1],'d',ARGV[2],'u',ARGV[3]); redis.call('PEXPIREAT',KEYS[1],ARGV[3]); return 1",
        [key],
        [fields.v, fields.d, fields.u],
      );
    });
  }
}
