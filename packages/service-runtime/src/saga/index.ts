/**
 * @file Workflow compatibility exports
 * @description Saga names alias the workflow API and add broker integration
 */

// Re-export everything from @zaytra/workflow-runtime saga module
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
  // Base class (broker-independent)
  BaseSaga,
  // Error classes
  OperationException,
  RetryableError,
  FatalError,
  SideEffectNotAppliedError,
  StepExecutionError,
  StepTimeoutError,
  WorkflowCompensationError,
  // Helpers
  isRetryableError,
  isSideEffectNotAppliedError,
  toOperationError,
  withTimeout,
  // Constants
  DEFAULT_COMPENSATION_RETRY,
  DEFAULT_STEP_TIMEOUT_MS,
} from "@zaytra/workflow-runtime";

// Types
export type {
  // Base contracts
  OperationError,
  OperationResult,
  RetryPolicy,
  ExecutedStep,
  SagaStepConfig,
  OnCompensationExhausted,
  CompensationFailure,
} from "@zaytra/workflow-runtime";

// Broker-specific saga class
export { BrokerSaga } from "./BrokerSaga.js";
