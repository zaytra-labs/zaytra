import type { Metrics } from "@zaytra/observability";
import type { SecuritySignal } from "@zaytra/service-runtime";

const auditPhases = ["started", "effect", "result", "rejected", "administration"] as const;

/** Publishes security signals of the services hosted by this runtime as metrics. */
export function createSecuritySignalAdapter(metrics: Metrics, services: readonly string[]) {
  if (services.includes("iam")) {
    // `increase()` ignores the first sample of a new series, so failures need a zero before them.
    for (const phase of auditPhases) {
      metrics.iamAuditAppends.inc({ phase, outcome: "success" }, 0);
      metrics.iamAuditAppends.inc({ phase, outcome: "system_error" }, 0);
    }
    metrics.iamUnrecordedRevocations.inc(0);
  }
  return (signal: SecuritySignal): void => {
    switch (signal.kind) {
      case "iam_audit_append": {
        const phase = auditPhases.find((known) => known === signal.phase) ?? "result";
        metrics.iamAuditAppends.inc({ phase, outcome: signal.outcome });
        break;
      }
      case "iam_unrecorded_revocation":
        metrics.iamUnrecordedRevocations.inc();
        break;
      case "event_delivery_health": {
        const { health } = signal;
        metrics.eventsOldestUnfinished.set({ kind: "all" }, health.oldestUnfinishedSeconds);
        metrics.eventsOldestUnfinished.set({ kind: "audit" }, health.auditOldestPendingSeconds);
        metrics.eventsStale.set({ state: "claimed" }, health.staleClaimed);
        metrics.eventsStale.set({ state: "dispatching" }, health.staleDispatching);
        metrics.eventsFullWindows.set(health.scopesWithFullWindow);
        metrics.eventsAuditFailed.set(health.auditFailed);
        metrics.eventsUnknownOutcomes.set(health.outcomeUnknownDeadLetters);
        metrics.eventsHealthTimestamp.set(Date.now() / 1000);
        break;
      }
    }
  };
}
