/** A leased outbox reference is the complete durable input for one dispatch. */
export interface DeliveryAttempt {
  readonly id: string;
  readonly attempt: number;
  readonly system?: boolean;
}

export type AttemptOutcome = "sent" | "forwarded" | "cancelled" | "failed" | "retry";
