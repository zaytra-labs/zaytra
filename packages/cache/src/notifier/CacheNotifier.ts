import { safeMetric, type CacheMetricSink } from "../metrics.js";

/**
 * Signal about a committed change. The change transaction does not contain `NOTIFY`: a transaction
 * with `NOTIFY` waits before commit for the cluster-wide notification queue lock, and changes with
 * tags would be committed one at a time across the whole database. The first `signal()` opens the
 * coalescing window; at its end a single `pg_notify` is sent in a separate transaction. An error is
 * only counted: the change will be picked up by the journal tick of the other processes.
 */
export class CacheNotifier {
  private timer?: ReturnType<typeof setTimeout>;
  private closed = false;

  constructor(
    private readonly send: (() => Promise<void>) | undefined,
    private readonly coalesceMs: number,
    private readonly metric: CacheMetricSink = safeMetric(),
  ) {}

  signal(): void {
    if (!this.send || this.closed || this.timer) {
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.flush();
    }, this.coalesceMs);
    this.timer.unref?.();
  }

  private async flush() {
    const started = performance.now();
    try {
      await this.send!();
      this.metric("cache_versions_notify_total", 1, { result: "ok" });
    } catch {
      this.metric("cache_versions_notify_total", 1, { result: "error" });
    } finally {
      this.metric("cache_versions_notify_duration_seconds", (performance.now() - started) / 1000);
    }
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.timer);
    this.timer = undefined;
  }
}
