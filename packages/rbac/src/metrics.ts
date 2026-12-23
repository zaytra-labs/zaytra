export type AuthorizationPhase =
  "snapshot" | "evaluator" | "single" | "batch" | "permissions" | "resolve" | "gateway";

export type AuthorizationObservation =
  | { kind: "duration"; phase: AuthorizationPhase; seconds: number; outcome: "success" | "error" }
  | { kind: "signature"; bytes: number; permissions: number };

let sink: ((event: AuthorizationObservation) => void) | undefined;

export function setAuthorizationMetricSink(
  next: ((event: AuthorizationObservation) => void) | undefined,
): void {
  sink = next;
}

export function observeAuthorization(event: AuthorizationObservation): void {
  try {
    sink?.(event);
  } catch {
    // Metrics must not change authorization or responses.
  }
}

export async function measureAuthorization<T>(
  phase: AuthorizationPhase,
  work: () => Promise<T>,
): Promise<T> {
  if (!sink) {
    return work();
  }
  const start = performance.now();
  let outcome: "success" | "error" = "error";
  try {
    const result = await work();
    outcome = "success";
    return result;
  } finally {
    observeAuthorization({
      kind: "duration",
      phase,
      outcome,
      seconds: (performance.now() - start) / 1000,
    });
  }
}
