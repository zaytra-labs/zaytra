export type CacheMetricSink = (
  name: string,
  value: number,
  labels?: Record<string, string>,
) => void;

export function safeMetric(sink?: CacheMetricSink): CacheMetricSink {
  return (...args) => {
    try {
      sink?.(...args);
    } catch {
      /* Observability must not affect reads or writes. */
    }
  };
}
