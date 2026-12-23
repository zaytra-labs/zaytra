/**
 * @file Core Types
 * @description Unified types, interfaces, and error classes for workflows and sagas
 */

import type { AdminGrant } from "@zaytra/rbac";
import type {
  WorkflowHandle as DBOSWorkflowHandle,
  WorkflowStatus as DBOSWorkflowStatus,
} from "@dbos-inc/dbos-sdk";

// Re-export DBOS types
export type { DBOSWorkflowHandle, DBOSWorkflowStatus };

// ============================================================================
// OPERATION CONTRACTS
// ============================================================================

/**
 * Unified error type for all operations.
 * Includes `retryable` flag for retry management.
 */
export interface OperationError {
  /** Structured domain descriptor preserved by durable steps and broker boundaries. */
  details?: Readonly<Record<string, unknown>>;
  message: string;
  code?: string;
  /** Whether the error is transient and operation can be retried */
  retryable: boolean;
  /** Original error name (e.g., "TypeError", "ValidationError") */
  name?: string;
  /** Stack trace (only in development) */
  stack?: string;
}

/**
 * Base result type for any operation (actions, handlers, workflows).
 */
export interface OperationResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: OperationError;
}

// ============================================================================
// RETRY POLICY
// ============================================================================

/**
 * Retry policy configuration.
 */
export interface RetryPolicy {
  maxAttempts: number;
  intervalSeconds: number;
  backoffRate: number;
}

/** Default retry policy (no retries) */
export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 1,
  intervalSeconds: 0,
  backoffRate: 1,
};

// ============================================================================
// WORKFLOW TYPES
// ============================================================================

/**
 * Workflow execution status.
 */
export type WorkflowStatus = "pending" | "running" | "completed" | "failed";

/**
 * Extended result for workflows with step tracking.
 */
export interface WorkflowResult<T = unknown> extends OperationResult<T> {
  status: WorkflowStatus;
  /** Step where the failure occurred */
  failedStep?: string;
  /** Attempt count per step execution (for metrics/debugging) */
  attempts: Record<string, number>;
  /** Warnings from non-critical steps */
  warnings: Array<{ step: string; message: string }>;
}

/**
 * Simplified workflow status for external consumers
 */
export type WorkflowStatusSimple =
  "PENDING" | "SUCCESS" | "ERROR" | "RETRIES_EXCEEDED" | "CANCELLED" | "UNKNOWN";

/**
 * Simplified handle for monitoring workflows
 */
export interface WorkflowHandle<TResult> {
  workflowId: string;
  getResult(): Promise<TResult>;
  getStatus(): Promise<DBOSWorkflowStatus | null>;
}

/** Original human authority. The deployment and the executing service are separate bindings. */
export type WorkflowAuthorizationContext = {
  readonly subject: string;
  readonly sessionId: string;
  readonly admittedAt: number;
  readonly grant: AdminGrant;
} & (
  | { readonly kind: "account"; readonly mode: "TENANT" }
  | {
      readonly kind: "tenant";
      readonly mode: "TENANT";
      readonly organizationId: string;
      readonly projectId?: string;
    }
  | {
      readonly kind: "operator";
      readonly mode: "OPERATOR";
      readonly roleEpoch: number;
      readonly target?: { readonly organizationId: string; readonly projectId?: string };
    }
);

/** The resource owner. A scope alone grants no user permissions. */
export type WorkflowServiceScope =
  | { readonly kind: "instance"; readonly instanceId: string }
  | {
      readonly kind: "organization";
      readonly instanceId: string;
      readonly organizationId: string;
      readonly projectId?: string;
    };

/** Signed DBOS argument restored for the body, children and compensation. */
export interface WorkflowExecutionContext {
  readonly callerService: string;
  readonly scope: WorkflowServiceScope;
  readonly authorization?: WorkflowAuthorizationContext;
  readonly commandId?: string;
  readonly requestHash?: string;
}

/**
 * Common tenant identity carried by durable workflow inputs.
 *
 * The registry compares these fields with the signed execution scope. Operational
 * attributes come exclusively from that scope.
 */
export interface WorkflowTenantContext {
  readonly organizationId: string;
  readonly projectId: string;
}

/** Preferred shape for project-scoped workflow inputs. */
export interface WorkflowTenantInput {
  readonly context: WorkflowTenantContext;
}

/**
 * Options for starting a workflow
 */
export interface WorkflowQueueRateLimitOptions {
  limitPerPeriod: number;
  periodSec: number;
}

export type WorkflowQueueConflictResolution =
  "update_if_latest_version" | "always_update" | "never_update";

export interface WorkflowQueueConfig {
  name: string;
  applicationName?: string;
  globalConcurrency?: number;
  workerConcurrency?: number;
  rateLimit?: WorkflowQueueRateLimitOptions;
  partitionConcurrency?: number;
  partitionWorkerConcurrency?: number;
  partitionRateLimit?: WorkflowQueueRateLimitOptions;
  minPollingIntervalMs?: number;
  onConflict?: WorkflowQueueConflictResolution;
}

export interface WorkflowQueueEnqueueOptions {
  queuePartitionKey?: string;
  /** Unique across the whole queue, including every partition. */
  deduplicationID?: string;
  priority?: number;
  delaySeconds?: number;
  /**
   * Hold `deduplicationID` only while the workflow is delayed: callers within `delaySeconds` join
   * one workflow, a caller after it is enqueued starts a new one.
   */
  releaseDeduplicationOnStart?: boolean;
}

export type WorkflowDuplicationPolicy = "reject" | "return-existing";

export interface WorkflowStartOptions {
  /**
   * Optional explicit workflow ID.
   *
   * If omitted, registry builds deterministic ID from IdempotencyContext.
   * Existing callers should keep relying on IdempotencyContext.
   */
  workflowId?: string;
  /** Durable metadata stored with the workflow status. */
  attributes?: Record<string, unknown>;
  /**
   * DBOS queue name. When present, workflow is durably enqueued instead of
   * started as a normal immediate workflow.
   */
  queueName?: string;
  /** Scope for a direct workflow explicitly sent to a workflow-partitioned queue. */
  partition?: import("@zaytra/service-config").WorkflowPartitionScope;
  enqueueOptions?: WorkflowQueueEnqueueOptions;
  /**
   * DBOS queue duplicate workflow handling policy.
   *
   * "return-existing" requires queueName and enqueueOptions.deduplicationID. The existing
   * workflow is returned even when the caller's input differs; on a partitioned queue the
   * deduplicationID spans every partition, so it should name what the partition names.
   */
  duplicationPolicy?: WorkflowDuplicationPolicy;
  /**
   * DBOS workflow timeout in milliseconds.
   *
   * For queued workflows the timeout starts when the workflow is dequeued and
   * begins execution, not when it is enqueued.
   */
  timeoutMS?: number | null;
}

// ============================================================================
// COMPENSATION TYPES
// ============================================================================

/**
 * Checkpointed output of a durable write step.
 *
 * A workflow must derive follow-up work only from this returned value. Do not
 * mutate a caller-owned accumulator inside a step: DBOS returns a checkpointed
 * result without executing the step body during recovery.
 */
export interface DurableStepResult<TResult, TChanges = never> {
  readonly result: TResult;
  readonly changes: TChanges | null;
}

/** Saga step configuration */
export interface SagaStepConfig {
  /** Step name for logging/identification (default: method name) */
  name?: string;
  /** Retry policy for transient errors */
  retry?: RetryPolicy;
  /** Step execution timeout in milliseconds (default: 30000) */
  timeoutMs?: number;
  /** Do not compensate earlier steps when this step's compensation is exhausted. */
  stopCompensationOnFailure?: boolean;
  /** Record an exhausted failed step unless every attempt confirms no effect was applied. */
  compensateOnFailure?: boolean;
}

/** Executed step (for compensation) */
export interface ExecutedStep {
  /** Canonical identifier (method name) */
  method: string;
  /** Display name (config.name or method) */
  stepName: string;
  /** Arguments passed to the step (used for compensation) */
  args: unknown[];
  /** Step config for compensation lookup */
  config: SagaStepConfig;
  /** Durable boundary that the compensation must preserve. */
  compensationBoundary: "workflow-step" | "transactional-step";
}

/** Default compensation retry policy */
export const DEFAULT_COMPENSATION_RETRY: RetryPolicy = {
  maxAttempts: 10,
  intervalSeconds: 1,
  backoffRate: 2,
};

/** Compensation exhaustion handler (for DLQ/alerting extension point) */
export type OnCompensationExhausted = (
  stepName: string,
  methodName: string,
  error: Error,
  context: {
    sagaId: string;
    args: unknown[];
  },
) => void | Promise<void>;

// ============================================================================
// MODULE CONFIGURATION
// ============================================================================

/**
 * Configuration for DBOS workflow module
 */
export interface WorkflowModuleConfig {
  readonly extensions?: import("../lifecycle/ExecutionObservers.js").ExecutionObserverOptions;
  declarations: readonly import("@zaytra/service-config").ServiceDeclaration<string>[];
  workflowApplications: Readonly<Record<string, string>>;
  workflowQueueApplications: Readonly<Record<string, Readonly<Record<string, string>>>>;
  apiServices: readonly string[];
  listenQueues: readonly string[];
  /** Stable across every replica and runtime of this deployment. */
  instanceId: string;
  /** Shared version used to sign and verify workflow admission proofs. */
  executionVersion: string;
  /** DBOS application version, unique for each application sharing the system database. */
  applicationVersion?: string;
  /** DBOS application version keyed by target application name. */
  workflowApplicationVersions?: Readonly<Record<string, string>>;
  conductor?: { key: string; url?: string };
  executorId: string;
  admissionSecret: string;
  worker: boolean;
  drainTimeoutMs: number;
  /** PostgreSQL connection string for DBOS and workflow-control system state. */
  dbosDatabaseUrl: string;
  dbosPooledDatabaseUrl?: string;
  systemDatabasePoolSize: number;
  systemDatabasePollingConcurrency: number;
  maxConcurrentQueueDispatches: number;
  queuePollingBatchSize?: number;
  queuePollingCoalesceMs?: number;
  clientDatabasePoolSize: number;
  clientDatabasePollingConcurrency: number;
  advisoryLockPoolSize: number;
  integrationAdmission?: { maxConcurrentMutations: number };
  /**
   * Attempt generations of a failed command with `onFailed: "restart"` before the failure is final
   * (default `DEFAULT_MAX_RESTART_GENERATIONS`).
   */
  maxRestartGenerations?: number;
  /** Application name for DBOS (used in system tables) */
  name?: string;
  /** PostgreSQL schema for DBOS system tables (default: "dbos") */
  schema?: string;
  /** Persisted DBOS queues to register after launch */
  queues?: WorkflowQueueConfig[];
}
