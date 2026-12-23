import type { Metrics } from "./metrics.js";

export interface BackgroundCollectorOptions<T> {
  metrics: Pick<Metrics, "collectorErrors" | "collectorLastSuccess">;
  service: string;
  operation: string;
  intervalMs: number;
  timeoutMs: number;
  collect: (signal: AbortSignal) => Promise<T>;
  publish: (snapshot: T) => void;
  budget?: CollectorBudget;
}

export interface BackgroundCollector {
  refresh(): Promise<void>;
  stop(): Promise<void>;
  lastSuccessTimestampSeconds(): number;
}

export function startBackgroundCollector<T>(
  options: BackgroundCollectorOptions<T>,
): BackgroundCollector {
  if (
    !Number.isFinite(options.intervalMs) ||
    options.intervalMs < 1 ||
    !Number.isFinite(options.timeoutMs) ||
    options.timeoutMs < 1 ||
    options.timeoutMs >= options.intervalMs
  ) {
    throw new Error("Collector requires 0 < timeoutMs < intervalMs");
  }
  const { collectorErrors, collectorLastSuccess } = options.metrics;
  let lastSuccess = 0;
  let active = false;
  let stopped = false;
  let nextRefresh = 0;
  let currentController: AbortController | undefined;
  let pending: Promise<unknown> | undefined;
  let stopping: Promise<void> | undefined;
  collectorLastSuccess.set({ service: options.service, operation: options.operation }, 0);

  const refresh = async () => {
    if (active || stopped || Date.now() < nextRefresh) {
      return;
    }
    active = true;
    nextRefresh = Date.now() + options.intervalMs;
    const controller = new AbortController();
    currentController = controller;
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs);
    timeout.unref();
    try {
      const work = (async () => {
        const release = await options.budget?.acquire(controller.signal);
        try {
          controller.signal.throwIfAborted();
          return await options.collect(controller.signal);
        } finally {
          release?.();
        }
      })();
      pending = work;
      // A timed-out, uncooperative source keeps its slot until its actual I/O settles.
      void work.then(
        () => {
          active = false;
        },
        () => {
          active = false;
        },
      );
      const snapshot = await collectUntilAborted(controller.signal, () => work);
      controller.signal.throwIfAborted();
      options.publish(snapshot);
      lastSuccess = Date.now() / 1000;
      collectorLastSuccess.set(
        { service: options.service, operation: options.operation },
        lastSuccess,
      );
    } catch {
      if (stopped) {
        return;
      }
      collectorErrors.inc({
        service: options.service,
        operation: options.operation,
        error_code: controller.signal.aborted ? "timeout" : "refresh_failed",
      });
    } finally {
      clearTimeout(timeout);
      if (currentController === controller) {
        currentController = undefined;
      }
    }
  };

  const timer = setInterval(() => void refresh(), options.intervalMs);
  timer.unref();
  void refresh();
  return {
    refresh,
    stop: () => {
      if (stopping) {
        return stopping;
      }
      stopped = true;
      clearInterval(timer);
      currentController?.abort();
      stopping = (async () => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            pending?.catch(() => {}),
            new Promise<void>((resolve) => {
              timer = setTimeout(resolve, options.timeoutMs);
            }),
          ]);
        } finally {
          if (timer) {
            clearTimeout(timer);
          }
        }
      })();
      return stopping;
    },
    lastSuccessTimestampSeconds: () => lastSuccess,
  };
}

/**
 * Bounds the wait and does not publish the result after cancellation. collect must cancel its own
 * I/O.
 */
function collectUntilAborted<T>(signal: AbortSignal, collect: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    Promise.resolve()
      .then(() => {
        signal.throwIfAborted();
        return collect();
      })
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", abort));
  });
}

/** Cancels a query that supports cancel(), including waiting for a free PostgreSQL connection. */
export async function collectCancellableQuery<T>(
  signal: AbortSignal,
  createQuery: () => PromiseLike<T> & { cancel(): void },
): Promise<T> {
  signal.throwIfAborted();
  const query = createQuery();
  const abort = () => query.cancel();
  signal.addEventListener("abort", abort, { once: true });
  try {
    const result = await query;
    signal.throwIfAborted();
    return result;
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

/** Shared process budget. Waiting collectors are cancellable; no unbounded task queue. */
export class CollectorBudget {
  private active = 0;
  private readonly waiting = new Set<() => void>();
  constructor(private readonly concurrency: number) {
    if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 8) {
      throw new Error("Invalid collector concurrency");
    }
  }
  acquire(signal: AbortSignal): Promise<() => void> {
    signal.throwIfAborted();
    if (this.waiting.size >= 32) {
      return Promise.reject(new Error("Collector budget full"));
    }
    return new Promise((resolve, reject) => {
      const abort = () => {
        this.waiting.delete(enter);
        reject(signal.reason);
      };
      const enter = () => {
        if (this.active >= this.concurrency) {
          return;
        }
        this.waiting.delete(enter);
        signal.removeEventListener("abort", abort);
        this.active++;
        let released = false;
        resolve(() => {
          if (released) {
            return;
          }
          released = true;
          this.active--;
          for (const next of this.waiting) {
            if (this.active >= this.concurrency) {
              break;
            }
            next();
          }
        });
      };
      this.waiting.add(enter);
      signal.addEventListener("abort", abort, { once: true });
      enter();
    });
  }
}
