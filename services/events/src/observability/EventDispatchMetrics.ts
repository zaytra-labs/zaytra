import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { reportSecuritySignal } from "@zaytra/service-runtime";
import type { DispatchHealthSnapshot } from "../repositories/Repository.js";

export type MechanismWorkflow =
  "events.dispatchPage" | "events.settlePage" | "events.deliver" | "events.dispatchFollowUp";

const mechanismStepRetries = new Map<string, number>();
let coordinatorPageFailures = 0;
let health: (DispatchHealthSnapshot & { collectedAt: string }) | null = null;

/** A failed step of the dispatch mechanism that will be retried; never a handler rejection. */
export function recordMechanismStepRetry(
  workflow: MechanismWorkflow,
  step: string,
  errorCode: string,
): void {
  const key = JSON.stringify([workflow, step, errorCode]);
  mechanismStepRetries.set(key, (mechanismStepRetries.get(key) ?? 0) + 1);
}

export function recordCoordinatorPageFailure(): void {
  coordinatorPageFailures += 1;
}

export function recordDispatchHealth(snapshot: DispatchHealthSnapshot): void {
  health = { ...snapshot, collectedAt: fromEpochMilliseconds(Date.now()) };
  reportSecuritySignal({ kind: "event_delivery_health", health: snapshot });
}

/** Process-local counters plus the latest table snapshot collected by the dispatch scheduler. */
export function eventDispatchMetrics() {
  return {
    health,
    coordinatorPageFailures,
    mechanismStepRetries: [...mechanismStepRetries.entries()].map(([key, count]) => {
      const [workflow, step, errorCode] = JSON.parse(key) as [string, string, string];
      return { workflow, step, errorCode, count };
    }),
  };
}
