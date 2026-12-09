/**
 * The metrics adapter is set by the runtime; query values and arguments do not end up in labels.
 */
export type CacheMetricSink = (
  name: string,
  value: number,
  labels?: Record<string, string>,
) => void;
let sink: CacheMetricSink = () => {};
export const setCacheMetricSink = (next: CacheMetricSink) => {
  sink = next;
};
export const metric: CacheMetricSink = (name, value, labels) => {
  try {
    sink(name, value, labels);
  } catch {
    /* Metrics do not change the outcome of the operation. */
  }
};
