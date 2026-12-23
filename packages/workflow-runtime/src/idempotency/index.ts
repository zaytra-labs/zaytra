/**
 * @file Idempotency Utilities
 * @description Deterministic workflow ID generation for idempotent execution
 */

import { createHash } from "node:crypto";
import canonicalizeModule from "canonicalize";

// canonicalize exports a default function, but TypeScript sees the module wrapper
type Canonicalizer = (input: unknown) => string | undefined;
const importedCanonicalizer = canonicalizeModule as unknown as Canonicalizer & {
  default?: Canonicalizer;
};
const canonicalize = importedCanonicalizer.default ?? importedCanonicalizer;

// ============================================================================
// IDEMPOTENCY CONTEXT TYPES
// ============================================================================

/**
 * Client-provided idempotency key (External API).
 * Used for requests from external clients via HTTP Idempotency-Key header.
 */
export interface ClientIdempotencyContext {
  source: "client";
  instanceId?: string;
  projectId?: string;
  actorId?: string;
  callerService?: string;
  /** Client-provided idempotency key from HTTP header */
  clientKey: string;
  /** The registry binds the organization for tenant commands. */
  organizationId?: string;
  /** API key ID used for the request */
  apiKeyId: string;
  /** Hash of the semantic request payload, excluding volatile request metadata. */
  requestHash?: string;
}

export class IdempotencyConflictError extends Error {
  readonly code = "IDEMPOTENCY_CONFLICT";

  constructor() {
    super("Idempotency key was already used with a different request payload");
    this.name = "IdempotencyConflictError";
  }
}

/**
 * Workflow-derived idempotency key (Service-Initiated).
 * Used for background jobs, event handlers, cron tasks.
 */
export interface WorkflowIdempotencyContext {
  source: "workflow";
  /** Tenant/organization ID for key isolation (optional) */
  organizationId?: string;
  /** Business ID of parent workflow */
  workflowId: string;
  /** Step name within workflow */
  stepId: string;
  /** Unique ID for fan-out operations */
  callId?: string;
}

/**
 * What a repeated command does when the workflow of its identity has failed.
 *
 * - `return` hands back the recorded failure: a mutation API client gets the same error.
 * - `restart` runs the next attempt generation of the same command. Generation 1 keeps the
 *   content ID; generation k > 1 uses `{contentId}:r{k}`. Only ERROR and
 *   MAX_RECOVERY_ATTEMPTS_EXCEEDED are restarted; CANCELLED is an operator decision and is returned.
 *   Use it only for commands that are internally idempotent (inbox by event ID, operation keys).
 */
export type IdempotencyFailurePolicy = "restart" | "return";

/** Default limit of attempt generations for `onFailed: "restart"`. */
export const DEFAULT_MAX_RESTART_GENERATIONS = 25;

/** Workflow ID of an attempt generation; generation 1 is the content ID itself. */
export function restartGenerationWorkflowId(workflowId: string, generation: number): string {
  if (!Number.isSafeInteger(generation) || generation < 1) {
    throw new Error(`Invalid workflow restart generation: ${generation}`);
  }
  return generation === 1 ? workflowId : `${workflowId}:r${generation}`;
}

export class WorkflowRestartBudgetExhaustedError extends Error {
  readonly code = "WORKFLOW_RESTART_BUDGET_EXHAUSTED";
  readonly retryable = false;

  constructor(
    readonly workflowId: string,
    readonly generations: number,
  ) {
    super(`Workflow ${workflowId} failed in all ${generations} restart generations`);
    this.name = "WorkflowRestartBudgetExhaustedError";
  }
}

/**
 * Content-derived idempotency key (Idempotent Updates).
 * Used for UPDATE/SET operations where same data = same operation.
 */
export interface ContentIdempotencyContext {
  source: "content";
  callerService?: string;
  instanceId?: string;
  actorId?: string;
  projectId?: string;
  /** Tenant/organization ID for key isolation (optional) */
  organizationId?: string;
  /** Resource identifier (e.g., documentId, slug) */
  resourceId: string;
  /** Operation name */
  operation: string;
  /** Raw content to hash (will be hashed internally) */
  content?: unknown;
  /** Pre-computed SHA256 hash of canonicalized payload (optional, use `content` instead) */
  contentHash?: string;
  /** Behaviour of a repeated command after its workflow failed (default `return`). */
  onFailed?: IdempotencyFailurePolicy;
}

/**
 * Content-derived idempotency scoped to a request-time window.
 * Used when equal mutations should collapse briefly but remain executable later.
 */
export interface TimeWindowIdempotencyContext {
  source: "time-window";
  callerService?: string;
  instanceId?: string;
  projectId?: string;
  /** Tenant/organization ID for key isolation (optional) */
  organizationId?: string;
  /** Actor whose command owns the workflow result (optional). */
  actorId?: string;
  /** Resource identifier (e.g., documentId) */
  resourceId: string;
  /** Operation name */
  operation: string;
  /** Raw semantic content to hash */
  content?: unknown;
  /** Pre-computed SHA256 hash of canonicalized content */
  contentHash?: string;
  /** Stable request timestamp assigned at the transport boundary, in Unix milliseconds */
  requestTimestamp: number;
  /** Size of the deduplication window, in milliseconds */
  windowMs: number;
  /** Behaviour of a repeated command after its workflow failed (default `return`). */
  onFailed?: IdempotencyFailurePolicy;
}

export class InvalidTimeWindowIdempotencyContextError extends Error {
  readonly code = "INVALID_TIME_WINDOW_IDEMPOTENCY_CONTEXT";

  constructor(message: string) {
    super(`Invalid time-window idempotency context: ${message}`);
    this.name = "InvalidTimeWindowIdempotencyContextError";
  }
}

/**
 * Union type for all idempotency contexts.
 */
export type IdempotencyContext =
  | ClientIdempotencyContext
  | WorkflowIdempotencyContext
  | ContentIdempotencyContext
  | TimeWindowIdempotencyContext;

// ============================================================================
// HELPERS
// ============================================================================

/**
 * Helper to create content hash for ContentIdempotencyContext.
 */
export function hashContent(payload: unknown): string {
  const canonical = canonicalize(payload);
  if (!canonical) {
    throw new Error("Failed to canonicalize payload");
  }
  return createHash("sha256").update(canonical).digest("hex");
}

/**
 * Build deterministic idempotency key from context.
 *
 * Format: `{prefix}:{sha256_hash}`
 *
 * The hash input is versioned and includes all context fields for collision resistance.
 * The registry binds deployment, caller, target and actor before computing the command key.
 * Child workflows retain their stable parent, step and fan-out identity.
 */
export function buildIdempotencyKey(workflowName: string, ctx: IdempotencyContext): string {
  const hash = (input: string): string => {
    return createHash("sha256").update(input).digest("hex").slice(0, 32);
  };

  const tenantPrefix = (organizationId: string | undefined) =>
    organizationId ? `${organizationId}:` : "";

  switch (ctx.source) {
    case "client": {
      const input = JSON.stringify([
        "v2:client",
        workflowName,
        ctx.callerService,
        ctx.instanceId,
        ctx.organizationId,
        ctx.projectId,
        ctx.actorId,
        ctx.apiKeyId,
        ctx.clientKey,
      ]);
      return `client:${hash(input)}`;
    }

    case "workflow": {
      const callId = ctx.callId ?? "";
      const input = `v1:workflow:${tenantPrefix(ctx.organizationId)}${ctx.workflowId}:${ctx.stepId}:${callId}:${workflowName}`;
      return `workflow:${hash(input)}`;
    }

    case "content": {
      const contentHashValue =
        ctx.contentHash ?? (ctx.content !== undefined ? hashContent(ctx.content) : undefined);
      const input = JSON.stringify([
        "v2:content",
        workflowName,
        ctx.callerService,
        ctx.instanceId,
        ctx.organizationId,
        ctx.projectId,
        ctx.actorId,
        ctx.resourceId,
        ctx.operation,
        contentHashValue,
      ]);
      return `content:${hash(input)}`;
    }

    case "time-window": {
      assertTimeWindowContext(ctx);
      const contentHashValue =
        ctx.contentHash ?? (ctx.content !== undefined ? hashContent(ctx.content) : undefined);
      if (!contentHashValue) {
        throw new InvalidTimeWindowIdempotencyContextError("content or contentHash is required");
      }
      const window = Math.floor(ctx.requestTimestamp / ctx.windowMs);
      const input = JSON.stringify([
        "v2:time-window",
        workflowName,
        ctx.callerService,
        ctx.instanceId,
        ctx.organizationId,
        ctx.projectId,
        ctx.actorId,
        ctx.resourceId,
        ctx.operation,
        contentHashValue,
        ctx.windowMs,
        window,
      ]);
      return `time-window:${hash(input)}`;
    }
  }
}

function assertTimeWindowContext(ctx: TimeWindowIdempotencyContext): void {
  if (!Number.isSafeInteger(ctx.requestTimestamp) || ctx.requestTimestamp < 0) {
    throw new InvalidTimeWindowIdempotencyContextError(
      "requestTimestamp must be a non-negative safe integer Unix timestamp in milliseconds",
    );
  }
  if (!Number.isSafeInteger(ctx.windowMs) || ctx.windowMs <= 0) {
    throw new InvalidTimeWindowIdempotencyContextError(
      "windowMs must be a positive safe integer number of milliseconds",
    );
  }
}
