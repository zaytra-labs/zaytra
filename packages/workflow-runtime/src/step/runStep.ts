import { runWithExecution } from "../lifecycle/ExecutionObservers.js";
import { workflowObservers, workflowMetadata } from "../lifecycle/WorkflowObservers.js";
/**
 * @file Step Execution Logic
 * @description Durable step execution with timeout, retry, and error handling
 */

import { DBOS } from "@dbos-inc/dbos-sdk";
import { Logger } from "@nestjs/common";
import { type RetryPolicy, DEFAULT_RETRY_POLICY } from "../core/types.js";
import {
  StepTimeoutError,
  toOperationError,
  withTimeout,
  DEFAULT_STEP_TIMEOUT_MS,
} from "../core/errors.js";
import type { OperationError } from "../core/types.js";
import { isTransientOperationFailure } from "./retryOperation.js";
import { stepContextStorage } from "./StepExecutionContext.js";

const logger = new Logger("WorkflowStep");

/** Step configuration options */
export interface StepOptions {
  /** Step name for logging/identification */
  name?: string;
  /** Step execution timeout in milliseconds (default: 30000) */
  timeoutMs?: number;
  /** Retry policy for transient errors */
  retry?: RetryPolicy;
  /** Whether retries are allowed (overrides retry.maxAttempts > 1 check) */
  retriesAllowed?: boolean;
  /** Stop reverse compensation before earlier steps if this compensation fails. */
  stopCompensationOnFailure?: boolean;
  /** Record an ambiguous failed side effect unless it throws SideEffectNotAppliedError. */
  compensateOnFailure?: boolean;
}

/** Internal step options (includes critical flag for saga use) */
export interface InternalStepOptions extends StepOptions {
  /** If false, failure does not stop the workflow (default: true). Used internally by sagas. */
  critical?: boolean;
}

/** Internal step result for DBOS serialization */
type InternalStepResult<T> =
  | { kind: "ok"; data: T }
  | { kind: "nonRetryableFailure"; error: OperationError }
  | { kind: "timeout"; error: OperationError };

/**
 * Execute a step with DBOS durability, timeout, and retry handling.
 *
 * @param fn - The step function to execute. Receives an AbortSignal for cancellation on timeout.
 * @param options - Step configuration
 * @param context - Execution context (workflowId for step naming)
 * @returns Step result or undefined if non-critical step failed
 * @throws Error if critical step fails
 */
export async function runStep<T>(
  fn: (signal: AbortSignal) => Promise<T>,
  options: InternalStepOptions & { methodName: string },
  context: { workflowId: string },
): Promise<T | undefined> {
  const stepName = options.name ?? options.methodName;
  const timeoutMs = options.timeoutMs ?? DEFAULT_STEP_TIMEOUT_MS;
  const isCritical = options.critical !== false;

  const retryPolicy: RetryPolicy = {
    ...DEFAULT_RETRY_POLICY,
    ...options.retry,
  };

  const retriesAllowed = options.retriesAllowed ?? retryPolicy.maxAttempts > 1;

  let stepResult: InternalStepResult<T>;
  const observers = workflowObservers();
  let attempt = 0;
  const finish = observers.begin({
    ...workflowMetadata(),
    boundary: "step",
    operation: stepName,
    phase: "durable",
  });

  try {
    stepResult = await DBOS.runStep<InternalStepResult<T>>(
      async () => {
        const finishAttempt = observers.begin({
          ...workflowMetadata(),
          boundary: "step",
          operation: stepName,
          phase: "attempt",
          attempt: ++attempt,
        });
        try {
          const result = await withTimeout(
            (signal) =>
              runWithExecution(finishAttempt.event, () =>
                stepContextStorage.run({ signal }, () => fn(signal)),
              ),
            timeoutMs,
            stepName,
          );
          finishAttempt("success");
          return { kind: "ok", data: result };
        } catch (error) {
          finishAttempt("error", undefined, error);
          if (error instanceof StepTimeoutError) {
            return { kind: "timeout", error: toOperationError(error) };
          }

          if (!isTransientOperationFailure(error)) {
            return {
              kind: "nonRetryableFailure",
              error: { ...toOperationError(error), retryable: false },
            };
          }

          // Retryable error - throw to trigger DBOS retry
          logger.warn(
            { error, step: stepName, attempt, workflowId: context.workflowId },
            "Workflow step attempt failed with retryable error",
          );
          throw error;
        }
      },
      {
        name: `step:${stepName}:${context.workflowId}`,
        retriesAllowed,
        maxAttempts: retryPolicy.maxAttempts,
        intervalSeconds: retryPolicy.intervalSeconds,
        backoffRate: retryPolicy.backoffRate,
      },
    );
  } catch (error) {
    finish("error", "unknown", error);
    // All retries exhausted
    logger.warn(
      { error, step: stepName, attempt, workflowId: context.workflowId },
      "Workflow step failed after retries exhausted",
    );

    if (!isCritical) {
      logger.warn(
        { error, step: stepName, workflowId: context.workflowId },
        "Non-critical workflow step failed, continuing workflow",
      );
      return undefined;
    }

    throw error;
  }

  // Handle non-retryable results
  if (stepResult.kind === "timeout" || stepResult.kind === "nonRetryableFailure") {
    const failureError = restoreOperationError(stepResult.error);
    finish("error", attempt === 0 ? "replayed" : "committed", failureError);
    logger.warn(
      {
        error: failureError,
        step: stepName,
        kind: stepResult.kind,
        workflowId: context.workflowId,
      },
      "Workflow step failed with non-retryable error",
    );

    if (!isCritical) {
      logger.warn(
        { error: failureError, step: stepName, workflowId: context.workflowId },
        "Non-critical workflow step failed, continuing workflow",
      );
      return undefined;
    }

    throw failureError;
  }

  finish("success", attempt === 0 ? "replayed" : "committed");
  return stepResult.data;
}

function restoreOperationError(error: OperationError): Error {
  const restored = new Error(error.message);
  restored.name = error.name ?? "Error";
  Object.assign(restored, {
    code: error.code,
    retryable: error.retryable,
    details: error.details,
  });
  return restored;
}
