import { metricLabelSchemas } from "./metric-schemas.js";

export const HTTP_DURATION_BUCKETS = Object.freeze([
  0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 1.5, 2.5, 5, 10, 30,
]);

export const PROVIDER_DURATION_BUCKETS = Object.freeze([
  0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 120,
]);

export const WORKFLOW_DURATION_BUCKETS = Object.freeze([
  0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 120, 300, 900, 1800,
]);

export const APPLICATION_LABELS = new Set([
  "query",
  "level",
  "result",
  "op",
  "service",
  "surface",
  "role",
  "operation",
  "source",
  "method",
  "status_class",
  "outcome",
  "error_code",
  "workflow",
  "step",
  "queue",
  "provider",
  "phase",
  "status",
  "kind",
  "reason",
  "type",
  "source_service",
  "target_service",
  "dependency",
  "state",
  "event_type",
  "channel",
  "trigger",
]);

export const FORBIDDEN_METRIC_LABELS = new Set([
  "organization_id",
  "project_id",
  "user_id",
  "request_id",
  "correlation_id",
  "workflow_id",
  "trace_id",
  "span_id",
  "pod",
  "container",
  "runtime",
  "environment",
  "cluster",
  "namespace",
  "version",
  "commit",
]);

export type RuntimeRole = "api" | "worker" | "scheduler";
export type Surface = "admin" | "internal" | "public" | "none";
export type Outcome = "success" | "business_error" | "system_error" | "cancelled";

export class BoundedRegistry<T extends string> {
  private readonly values: ReadonlySet<string>;

  constructor(values: readonly T[]) {
    if (values.length === 0 || new Set(values).size !== values.length) {
      throw new Error("A bounded observability registry must contain unique values");
    }
    this.values = new Set(values);
  }

  normalize(value: string | null | undefined, fallback: T): T {
    return value && this.values.has(value) ? (value as T) : fallback;
  }

  has(value: string): value is T {
    return this.values.has(value);
  }

  entries(): readonly T[] {
    return [...this.values] as T[];
  }
}

export function assertMetricContract(name: string, labelNames: readonly string[]): void {
  const schema = metricLabelSchemas[name];
  if (
    schema
      ? schema.length !== labelNames.length || schema.some((label) => !labelNames.includes(label))
      : !name.startsWith("zaytra_runtime_") || labelNames.length !== 0
  ) {
    throw new Error(`Metric ${name} does not match its registered label schema`);
  }
  if (!name.startsWith("zaytra_")) {
    throw new Error(`Metric ${name} must use the zaytra_ prefix`);
  }
  for (const label of labelNames) {
    if (name === "zaytra_runtime_info" && (label === "version" || label === "commit")) {
      continue;
    }
    if (FORBIDDEN_METRIC_LABELS.has(label)) {
      throw new Error(`Metric ${name} uses forbidden application label ${label}`);
    }
    if (!APPLICATION_LABELS.has(label)) {
      throw new Error(`Metric ${name} uses unknown application label ${label}`);
    }
  }
}
