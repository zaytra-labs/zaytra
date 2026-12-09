export interface DomainEvent<TType extends string = string, TPayload = unknown> {
  eventId: string;
  eventType: TType;
  /**
   * Monotonic sequence within organizationId + subject.type + subject.id.
   * Assigned by the events service when the event is persisted.
   */
  eventSequence?: number;
  timestamp: string;
  source: string;
  payload: TPayload;
  emitKey: string;
  parentWorkflowId?: string;
  context: EventContext;
  subject: { type: string; id: string };
  actor?: { type: "user" | "service" | "system"; id?: string };
}

export interface EventContext {
  organizationId: string;
  userId?: string;
  correlationId: string;
  causationId?: string;
  causation?: EventCausationMetadata;
}

/** Free-form causation metadata a producer attaches for its own consumers. */
export type EventCausationMetadata = Readonly<Record<string, unknown>>;

/**
 * Response from an event handler.
 * Uses unified OperationResult pattern with retryable error classification.
 */
export type EventHandlerResponse<T = void> =
  | { success: true; data?: T }
  | { success: false; error: { message: string; code?: string; retryable: boolean } };

export type EventBatchHandlerResponse<T = void> =
  | { success: true; data?: T }
  | {
      success: false;
      error: { message: string; code?: string; retryable: boolean };
      failedEventIds?: string[];
    };

/**
 * @deprecated Use EventHandlerResponse with success/error pattern
 */
export type LegacyEventHandlerResponse =
  { ok: true } | { ok: false; error: { message: string; code?: string; retryable: boolean } };

export interface HandlerInfo {
  serviceName: string;
  action: string;
  retryPolicy: {
    maxAttempts: number;
    intervalSeconds: number;
    backoffRate: number;
    timeoutMs?: number;
  };
}

export interface EventHandlerDelivery {
  jobId: string;
  attempt: number;
  maxAttempts: number;
  idempotencyKey: string;
}

export interface EventEmitResult {
  eventId: string;
  eventType: string;
  eventSequence: number;
  publishedAt: string;
  /** Publication only persists the event; Events picks it up for delivery on its own. */
  status: "pending";
}

/** Input of the per-organization dispatch coordinator. */
export interface EventDispatchInput {
  organizationId: string;
}

export interface EventDispatchResult {
  pages: number;
  claimed: number;
  stop: "empty" | "windowFull" | "blocked" | "pageTimeout" | "pageLimit";
}

export type EventDeliveryStatus = "pending" | "claimed" | "dispatching" | "dispatched" | "failed";

export interface EventAwaitDeliveryInput {
  organizationId: string;
  eventIds: string[];
  timeoutMs: number;
}

export interface EventAwaitDeliveryResult {
  /** True when every requested event reached `dispatched` or `failed` before the timeout. */
  completed: boolean;
  events: Array<{ eventId: string; status: EventDeliveryStatus | "missing" }>;
}

export interface HandlerInvocationResult {
  service: string;
  status: "success" | "failed";
  error?: string;
  durationMs: number;
}

export interface BatchHandlerInvocationResult {
  service: string;
  status: "success" | "failed";
  eventIds: string[];
  failedEventIds: string[];
  error?: string;
  durationMs: number;
}

export type AggregateMutationAuditValue =
  { state: "VISIBLE"; value: unknown } | { state: "MASKED" | "OMITTED" };

export interface AggregateMutationAuditChange {
  path: string;
  kind: "SET" | "ADD" | "REMOVE" | "MOVE";
  before?: AggregateMutationAuditValue;
  after?: AggregateMutationAuditValue;
}

export interface AggregateMutationAuditOperation {
  position: number;
  type: string;
  action: "CREATE" | "UPDATE" | "DELETE" | "MOVE" | "LINK" | "UNLINK";
  target?: { type: string; id: string };
  changes: readonly AggregateMutationAuditChange[];
}

export interface CommandApplicationFact {
  readonly groupId: string;
  readonly positions: readonly number[];
  readonly subject: { readonly type: string; readonly id: string };
  readonly appliedAt: string;
  readonly applicationSequence: string;
}

export interface AggregateMutationAudit {
  applications?: readonly CommandApplicationFact[];
  kind: "aggregate-mutation";
  schemaVersion: 1;
  projectId: string;
  action: "CREATE" | "UPDATE" | "DELETE";
  command: string;
  aggregate: { type: string; id: string };
  operations: readonly AggregateMutationAuditOperation[];
}
