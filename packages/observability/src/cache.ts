import { setCacheMetricSink } from "@zaytra/cache";
import type { MetricRegistry } from "./registry.js";
import { metricLabelSchemas } from "./metric-schemas.js";

const BUCKETS: readonly (readonly [suffix: string, buckets: number[]])[] = [
  ["_bytes", [1024, 4096, 16384, 65536, 262144]],
  ["_rtt_per_request", [0, 1, 2, 3, 5, 10, 20]],
  ["_tags", [1, 5, 20, 50, 100, 250, 500]],
  ["_lag_seconds", [0.01, 0.05, 0.1, 0.25, 0.5, 1, 5, 10, 30]],
];
const DURATION_BUCKETS = [0.001, 0.005, 0.01, 0.02, 0.05, 0.15, 0.5, 1];
export function attachCacheMetrics(registry: MetricRegistry): void {
  const emitters = new Map<string, (value: number, labels: Record<string, string>) => void>();
  for (const [name, labelNames] of Object.entries(metricLabelSchemas)) {
    if (!name.startsWith("zaytra_cache_")) {
      continue;
    }
    if (name.endsWith("_total")) {
      const counter = registry.counter({ name, help: name, labelNames: [...labelNames] });
      emitters.set(name, (value, labels) => counter.inc(labels, value));
    } else if (
      name.includes("duration") ||
      name.endsWith("_lag_seconds") ||
      name.endsWith("_wait_seconds") ||
      name.endsWith("_bytes") ||
      name.endsWith("_tags") ||
      name.endsWith("_rtt_per_request")
    ) {
      const histogram = registry.histogram({
        name,
        help: name,
        labelNames: [...labelNames],
        buckets: BUCKETS.find(([suffix]) => name.endsWith(suffix))?.[1] ?? DURATION_BUCKETS,
      });
      emitters.set(name, (value, labels) => histogram.observe(labels, value));
    } else {
      const gauge = registry.gauge({ name, help: name, labelNames: [...labelNames] });
      emitters.set(name, (value, labels) => gauge.set(labels, value));
    }
  }
  setCacheMetricSink((name, value, labels = {}) => emitters.get(`zaytra_${name}`)?.(value, labels));
}
