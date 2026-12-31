/**
 * @file @zaytra/workflow-runtime
 * @description Durable workflow framework built on DBOS SDK
 *
 * This package provides a broker-independent framework for building durable
 * workflows with automatic compensation. Saga names are workflow aliases.
 *
 * @example
 * ```typescript
 * import {
 *   BaseSaga,
 *   Saga,
 *   SagaStep,
 *   WorkflowModule,
 *   WorkflowRegistry,
 * } from '@zaytra/workflow-runtime';
 *
 * class TicketSaga extends BaseSaga<TicketInput, TicketResult> {
 *   constructor(registry: WorkflowRegistry, serviceName: string) {
 *     super(registry, serviceName);
 *   }
 *
 *   @Saga('createTicket')
 *   async run(input: TicketInput): Promise<TicketResult> {
 *     const assignment = await this.reserveAssignee(input);
 *     const ticket = await this.openTicket(input, assignment);
 *     return { ticketId: ticket.ticketId };
 *   }
 *
 *   @SagaStep()
 *   private async reserveAssignee(input: TicketInput) { ... }
 *
 *   private async compensateReserveAssignee(input: TicketInput) { ... }
 * }
 * ```
 */

// Re-export DBOS SDK for convenience
export { DBOS, ConfiguredInstance } from "@dbos-inc/dbos-sdk";
import { Error as DBOSSDKError } from "@dbos-inc/dbos-sdk";
export const DBOSNonExistentWorkflowError = DBOSSDKError.DBOSNonExistentWorkflowError;
export type DBOSNonExistentWorkflowError = InstanceType<typeof DBOSNonExistentWorkflowError>;

// ============================================================================
// CORE TYPES & ERRORS
// ============================================================================

export {
  // Types
  type OperationError,
  type OperationResult,
  type RetryPolicy,
  type WorkflowStatus,
  type WorkflowResult,
  type WorkflowStatusSimple,
  type WorkflowHandle,
  type WorkflowAuthorizationContext,
  type WorkflowServiceScope,
  type WorkflowExecutionContext,
  type WorkflowTenantContext,
  type WorkflowTenantInput,
  type WorkflowQueueRateLimitOptions,
  type WorkflowQueueConflictResolution,
  type WorkflowQueueConfig,
  type WorkflowQueueEnqueueOptions,
  type WorkflowDuplicationPolicy,
  type WorkflowStartOptions,
  type DurableStepResult,
  type SagaStepConfig,
  type ExecutedStep,
  type OnCompensationExhausted,
  type WorkflowModuleConfig,
  type DBOSWorkflowHandle,
  type DBOSWorkflowStatus,
  // Constants
  DEFAULT_RETRY_POLICY,
  DEFAULT_COMPENSATION_RETRY,
} from "./core/types.js";

export {
  // Error classes
  OperationException,
  RetryableError,
  FatalError,
  SideEffectNotAppliedError,
  StepExecutionError,
  StepTimeoutError,
  // Helpers
  isRetryableError,
  isSideEffectNotAppliedError,
  toOperationError,
  withTimeout,
  DEFAULT_STEP_TIMEOUT_MS,
} from "./core/errors.js";

export {
  normalizeWorkflowExecutionContext,
  assertWorkflowInputScope,
} from "./core/executionContext.js";

export { WorkflowCompensationError, type CompensationFailure } from "./saga/compensation.js";

// ============================================================================
// IDEMPOTENCY
// ============================================================================

export {
  buildIdempotencyKey,
  hashContent,
  type IdempotencyContext,
  type ClientIdempotencyContext,
  type WorkflowIdempotencyContext,
  type ContentIdempotencyContext,
  type TimeWindowIdempotencyContext,
  type IdempotencyFailurePolicy,
  InvalidTimeWindowIdempotencyContextError,
  DEFAULT_MAX_RESTART_GENERATIONS,
  restartGenerationWorkflowId,
  WorkflowRestartBudgetExhaustedError,
} from "./idempotency/index.js";

// ============================================================================
// STEP EXECUTION
// ============================================================================

export {
  runStep,
  type StepOptions,
  // Step context for abort signal
  getSignal,
  stepContextStorage,
  type StepExecutionContext,
} from "./step/index.js";

// ============================================================================
// TRANSACTIONAL STEP EXECUTION
// ============================================================================

export {
  guardTransactionCommit,
  registerTransactionErrorSerialization,
  withoutDeadlockRetries,
} from "./transaction/transactionFailures.js";
export {
  createTransactionalStep,
  inTransactionalStep,
  TRANSACTIONAL_STEP_METADATA_KEY,
  TransactionalStepConfigurationError,
  DrizzleDataSource,
  runTransactionalStep,
  type TransactionalStepMetadata,
  type RunTransactionalStepOptions,
  type TransactionManagerLike,
  type TransactionConfig,
} from "./transaction/index.js";

// ============================================================================
// WORKFLOW
// ============================================================================

export {
  // Decorators
  Workflow,
  WorkflowStep,
  SideEffectStep,
  ChildWorkflowStep,
  WORKFLOW_METADATA_KEY,
  WORKFLOW_STEP_METADATA_KEY,
  SIDE_EFFECT_STEP_METADATA_KEY,
  CHILD_WORKFLOW_STEP_METADATA_KEY,
  WORKFLOW_EXECUTION_SCOPE,
  type WorkflowDeclarationOptions,
  type WorkflowMetadata,
  type WorkflowStepMetadata,
  type SideEffectStepMetadata,
  type ChildWorkflowStepMetadata,
  // Base class
  BaseWorkflow,
  type WorkflowDescriptor,
  type WorkflowRegistrar,
} from "./workflow/index.js";

// ============================================================================
// WORKFLOW COMPATIBILITY ALIASES AND COMPENSATION CONTEXT
// ============================================================================

export {
  // Decorators
  Saga,
  SagaStep,
  SAGA_DEFINITION_KEY,
  SAGA_STEP_KEY,
  // Context
  SagaExecutionContext,
  sagaContextStorage,
  getSagaContext,
  commitWorkflowCompensations,
  // Base class
  BaseSaga,
} from "./saga/index.js";

// ============================================================================
// REGISTRY
// ============================================================================

export {
  WorkflowRegistry,
  WORKFLOW_REGISTRY,
  WORKFLOW_CONFIG,
  WorkflowResultUnavailableError,
  awaitAcceptedWorkflowResult,
} from "./registry/index.js";

// ============================================================================
// SCHEDULED TASKS
// ============================================================================

export {
  ScheduledTaskRuns,
  scheduledTaskBucket,
  scheduledTaskWorkflowId,
  type ScheduledTaskOptions,
  type ScheduledTaskRun,
  type ScheduledTaskSlot,
} from "./schedule/index.js";

export {
  getCommandContinuation,
  type CommandIdentity,
  type CommandGroupIdentity,
  type CommandActor,
  type ApplicationOrder,
  type CommandApplication,
  type CommandRecoveryContext,
  type CommandRecoveryRequest,
  type CommandRecoveryResult,
  type CommandEffectsStatus,
} from "./recovery/contracts.js";

// ============================================================================
// NESTJS MODULE
// ============================================================================

export { WorkflowModule } from "./module/index.js";

export { retainWorkflowHistory } from "./module/historyRetention.js";

export * from "./lifecycle/ExecutionObservers.js";
export { attachWorkflowObservers, workflowMetadata } from "./lifecycle/WorkflowObservers.js";

export {
  retryDurableOperation,
  retryCheckpointedOperation,
  isTransientOperationFailure,
} from "./step/retryOperation.js";

export { CommandResults, type CommandTransactions } from "./registry/CommandResults.js";
export { createCommandEffects, type CommandEffects } from "./registry/CommandEffects.js";
