import type { Pool } from "pg";
import { safeMetric, type CacheMetricSink } from "../metrics.js";
import type { VersionStore } from "../store/CacheStore.js";
import { ABSENT_TAG_VERSION } from "../types.js";

/** Signal channel for new rows of the `cache.tag_changes` journal. */
export const CACHE_TAG_CHANGES_CHANNEL = "cache_tag_changes";

interface Waiter {
  resolve: (version: string) => void;
  reject: (error: unknown) => void;
}

/**
 * Tag versions from `cache.tag_versions` via the process's own pool (not the request transaction
 * connection and not the business read pool with the completeness rule).
 *
 * Reads are coalesced: tags requested within one event loop turn go out in a single `SELECT`;
 * concurrent reads of the same tag wait for one query. The limit is `timeoutMs` for waiting for a
 * connection and for the query itself; an error rejects the read, and the caller treats it as a
 * miss without a write.
 */
export class PostgresVersionStore implements VersionStore {
  private readonly pending = new Map<string, Waiter[]>();
  private readonly running = new Map<string, Promise<string>>();
  private scheduled = false;

  constructor(
    private readonly pool: Pool,
    private readonly timeoutMs: number,
    private readonly metric: CacheMetricSink = safeMetric(),
  ) {}

  read(tags: readonly string[]): Promise<[string, string][]> {
    const unique = [...new Set(tags)];
    if (!unique.length) {
      return Promise.resolve([]);
    }
    return Promise.all(
      unique.map(async (tag): Promise<[string, string]> => [tag, await this.readOne(tag)]),
    );
  }

  private readOne(tag: string): Promise<string> {
    const running = this.running.get(tag);
    if (running) {
      return running;
    }
    const promise = new Promise<string>((resolve, reject) => {
      const waiters = this.pending.get(tag);
      if (waiters) {
        waiters.push({ resolve, reject });
      } else {
        this.pending.set(tag, [{ resolve, reject }]);
      }
    });
    this.running.set(tag, promise);
    const release = () => {
      if (this.running.get(tag) === promise) {
        this.running.delete(tag);
      }
    };
    promise.then(release, release);
    this.schedule();
    return promise;
  }

  private schedule() {
    if (this.scheduled) {
      return;
    }
    this.scheduled = true;
    setImmediate(() => {
      this.scheduled = false;
      const batch = new Map(this.pending);
      this.pending.clear();
      void this.flush(batch);
    });
  }

  private async flush(batch: Map<string, Waiter[]>) {
    const tags = [...batch.keys()];
    const started = performance.now();
    try {
      const versions = new Map(await this.readSnapshot(tags));
      for (const [tag, waiters] of batch) {
        const version = versions.get(tag) ?? ABSENT_TAG_VERSION;
        waiters.forEach((waiter) => waiter.resolve(version));
      }
      this.metric("cache_versions_read_total", 1, { result: "ok" });
    } catch (error) {
      for (const waiters of batch.values()) {
        waiters.forEach((waiter) => waiter.reject(error));
      }
      this.metric("cache_versions_read_total", 1, { result: "error" });
    } finally {
      this.metric("cache_versions_read_duration_seconds", (performance.now() - started) / 1000);
    }
  }

  async readSnapshot(tags: readonly string[]): Promise<[string, string][]> {
    const rows = await this.query<{ tag: string; version: string }>(
      "SELECT tag, version::text AS version FROM cache.tag_versions WHERE tag = ANY($1::text[])",
      [tags],
    );
    const versions = new Map(rows.map((row) => [row.tag, row.version]));
    return tags.map((tag) => [tag, versions.get(tag) ?? ABSENT_TAG_VERSION]);
  }

  /** Signal about committed changes in a separate transaction; the payload is empty. */
  async notify(): Promise<void> {
    await this.query(`SELECT pg_notify('${CACHE_TAG_CHANGES_CHANNEL}', '')`, []);
  }

  /** Database epoch `cache.epoch`: part of the L2 namespace. */
  async epoch(): Promise<string> {
    const [row] = await this.query<{ value: string }>(
      "SELECT value::text AS value FROM cache.epoch",
      [],
    );
    if (!row) {
      throw new Error("CACHE_EPOCH_MISSING");
    }
    return row.value;
  }

  /**
   * A query with connection-wait and execution limits; the connection wait is recorded in a metric.
   */
  private async query<R>(text: string, values: readonly unknown[]): Promise<R[]> {
    const deadline = performance.now() + this.timeoutMs;
    const waitStarted = performance.now();
    const client = await withTimeout(this.pool.connect(), this.timeoutMs, (late) => late.release());
    this.metric("cache_versions_pool_wait_seconds", (performance.now() - waitStarted) / 1000);
    let broken = false;
    try {
      const remaining = Math.max(1, deadline - performance.now());
      const result = await withTimeout(client.query(text, values as unknown[]), remaining);
      return result.rows as R[];
    } catch (error) {
      broken = true;
      throw error;
    } finally {
      // A connection with a query aborted by timeout is not returned to the pool.
      client.release(broken);
    }
  }
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  onLate?: (value: T) => void,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  return Promise.race([
    promise.then((value) => {
      if (timedOut) {
        onLate?.(value);
      }
      return value;
    }),
    new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        reject(new Error("CACHE_VERSIONS_TIMEOUT"));
      }, timeoutMs);
      timer.unref?.();
    }),
  ]).finally(() => clearTimeout(timer));
}
