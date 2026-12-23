/** Aggregates of the event log. They carry no organization, subject or event identifiers. */
export interface EventDeliveryHealth {
  readonly oldestUnfinishedSeconds: number;
  readonly auditOldestPendingSeconds: number;
  readonly auditFailed: number;
  readonly staleClaimed: number;
  readonly staleDispatching: number;
  readonly scopesWithFullWindow: number;
  readonly outcomeUnknownDeadLetters: number;
}

/** Facts that an on-call engineer must see even when no request fails. */
export type SecuritySignal =
  | { kind: "iam_audit_append"; phase: string; outcome: "success" | "system_error" }
  | { kind: "iam_unrecorded_revocation" }
  | { kind: "event_delivery_health"; health: EventDeliveryHealth };

let sink: ((signal: SecuritySignal) => void) | undefined;

/** The composition root connects the metrics adapter. Services do not depend on its presence. */
export function configureSecuritySignals(next: NonNullable<typeof sink>): () => void {
  if (sink) {
    throw new Error("Security signals already configured");
  }
  sink = next;
  return () => {
    if (sink === next) {
      sink = undefined;
    }
  };
}

export function reportSecuritySignal(signal: SecuritySignal): void {
  try {
    sink?.(signal);
  } catch {
    // Metrics must not change the outcome of the operation.
  }
}
