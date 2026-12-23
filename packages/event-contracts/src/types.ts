export interface DomainEvent<TType extends string = string, TPayload = unknown> {
  eventId: string;
  eventType: TType;
  /**
   * Monotonic sequence within scope type + scope ID + subject.type + subject.id.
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

export interface EventScope {
  scopeType: "organization" | "instance";
  scopeId: string;
}

export function eventScope(context: { organizationId?: string; instanceId?: string }): EventScope {
  const { organizationId, instanceId } = context;
  const scopeId = organizationId ?? instanceId;
  if (
    (organizationId !== undefined) === (instanceId !== undefined) ||
    typeof scopeId !== "string" ||
    !scopeId.trim()
  ) {
    throw new Error("Invalid event scope");
  }
  return { scopeType: instanceId === undefined ? "organization" : "instance", scopeId };
}

export function scopeContext(scope: EventScope) {
  if (
    typeof scope?.scopeId !== "string" ||
    !scope.scopeId.trim() ||
    !["organization", "instance"].includes(scope.scopeType)
  ) {
    throw new Error("Invalid dispatch scope");
  }
  return scope.scopeType === "instance"
    ? { instanceId: scope.scopeId }
    : { organizationId: scope.scopeId };
}

export interface EventContext {
  organizationId?: string;
  instanceId?: string;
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

export interface EventFailure {
  eventId: string;
  code: string;
  retryable: boolean;
  message: string;
}

export type EventBatchHandlerResponse<T = void> =
  | { success: true; data?: T }
  | {
      success: false;
      error: { message: string; code?: string; retryable: boolean };
      failedEventIds?: string[];
      /** Exhaustive partition of this attempt, including successes. */
      outcomes?: Array<{ eventId: string; success: true } | (EventFailure & { success: false })>;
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

/** Input of the per-scope dispatch coordinator. */
export interface EventDispatchInput {
  scope: EventScope;
}

export interface EventDispatchResult {
  pages: number;
  claimed: number;
  stop: "empty" | "windowFull" | "blocked" | "pageTimeout" | "pageLimit";
}

export type EventDeliveryStatus = "pending" | "claimed" | "dispatching" | "dispatched" | "failed";

export interface EventAwaitDeliveryInput {
  scope: EventScope;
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
  scope: "PROJECT" | "ORGANIZATION" | "INSTANCE";
  platform?: {
    source: "OPERATOR" | "TENANT" | "SYSTEM";
    role?: string;
    roleEpoch?: number;
    organizationId?: string;
    projectId?: string;
    tenantVisible?: boolean;
  };
  projectId: string | null;
  action: "CREATE" | "UPDATE" | "DELETE";
  command: string;
  aggregate: { type: string; id: string };
  operations: readonly AggregateMutationAuditOperation[];
}
