import { setAuthorizationMetricSink } from "@zaytra/rbac";
import type { MetricRegistry } from "./registry.js";

export function attachAuthorizationMetrics(registry: MetricRegistry) {
  const duration = registry.histogram<"phase" | "outcome">({
    name: "zaytra_authorization_duration_seconds",
    help: "Elapsed time per authorization phase. Phases can overlap. A denial is a successful decision.",
    labelNames: ["phase", "outcome"],
    buckets: [
      0.00005, 0.0001, 0.0005, 0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 5,
    ],
  });
  const bytes = registry.histogram({
    name: "zaytra_admin_context_bytes",
    help: "Full compact JWS bytes per signing attempt, including oversized results.",
    buckets: [512, 1024, 2048, 4096, 6144, 8192, 12288, 16384],
  });
  const permissions = registry.histogram({
    name: "zaytra_admin_context_permissions",
    help: "Effective permission triples per signing attempt.",
    buckets: [0, 10, 25, 50, 100, 256, 512, 1024, 2048, 3072],
  });
  setAuthorizationMetricSink((event) => {
    if (event.kind === "signature") {
      bytes.observe(event.bytes);
      permissions.observe(event.permissions);
    } else {
      duration.observe({ phase: event.phase, outcome: event.outcome }, event.seconds);
    }
  });
}
