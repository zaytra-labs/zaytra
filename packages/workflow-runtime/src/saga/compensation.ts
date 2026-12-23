import "reflect-metadata";
import { DBOS, Error as DBOSErrors } from "@dbos-inc/dbos-sdk";
import type { Logger } from "@nestjs/common";
import type { ExecutedStep, OnCompensationExhausted, RetryPolicy } from "../core/types.js";
import type { SagaExecutionContext } from "./SagaExecutionContext.js";

const TRANSACTIONAL_STEP_METADATA_KEY = Symbol.for("dbos:workflow:transactional-step");

export type CompensationLogger = Pick<Logger, "debug" | "error">;

export interface ExecuteCompensationsOptions {
  readonly instance: Record<string, unknown>;
  readonly context: SagaExecutionContext;
  readonly retryPolicy: RetryPolicy;
  readonly onCompensationExhausted: OnCompensationExhausted;
  readonly logger: CompensationLogger;
}

export interface CompensationFailure {
  readonly step: string;
  readonly method: string;
  readonly error: Error;
  readonly notificationError?: Error;
}

export class WorkflowCompensationError extends Error {
  readonly code = "WORKFLOW_COMPENSATION_FAILED";
  readonly workflowError: unknown;
  readonly failures: readonly Readonly<{
    step: string;
    method: string;
    name: string;
    message: string;
    notification?: Readonly<{ name: string; message: string }>;
  }>[];

  constructor(
    workflowId: string,
    workflowError: unknown,
    failures: readonly CompensationFailure[],
  ) {
    const aggregate = new AggregateError(
      failures.flatMap(({ error, notificationError }) =>
        notificationError ? [error, notificationError] : [error],
      ),
      `Workflow compensations failed: ${failures.map(({ step, method }) => `${step}/${method}`).join(", ")}`,
      { cause: workflowError },
    );
    const details = failures
      .map(
        ({ step, method, error, notificationError }) =>
          `${step}/${method}: ${error.message}${notificationError ? `; onCompensationExhausted: ${notificationError.message}` : ""}`,
      )
      .join("; ");
    super(`Workflow compensation failed: workflowId=${workflowId}; failures=${details}`, {
      cause: aggregate,
    });
    this.name = "WorkflowCompensationError";
    this.workflowError = workflowError;
    this.failures = failures.map(({ step, method, error, notificationError }) => ({
      step,
      method,
      name: error.name,
      message: error.message,
      ...(notificationError
        ? {
            notification: {
              name: notificationError.name,
              message: notificationError.message,
            },
          }
        : {}),
    }));
  }
}

export function compensationMethodName(methodName: string): string {
  return `compensate${methodName.charAt(0).toUpperCase()}${methodName.slice(1)}`;
}

export function hasCompensationMethod(target: object, methodName: string): boolean {
  return (
    typeof (target as Record<string, unknown>)[compensationMethodName(methodName)] === "function"
  );
}

/** Execute recorded compensations in reverse completion order. */
export async function executeCompensations(
  options: ExecuteCompensationsOptions,
): Promise<{ compensationFailed: boolean; failures: readonly CompensationFailure[] }> {
  const failures: CompensationFailure[] = [];

  for (const step of options.context.getStepsToCompensate()) {
    const methodName = compensationMethodName(step.method);
    const compensate = options.instance[methodName];

    if (typeof compensate !== "function") {
      options.logger.debug(
        `No compensation method "${methodName}" for step: ${step.method}, skipping`,
      );
      continue;
    }

    try {
      const transactionalCompensation = isTransactionalCompensation(options.instance, methodName);
      assertCompensationBoundary(methodName, step.compensationBoundary, transactionalCompensation);

      if (transactionalCompensation) {
        await compensate.apply(options.instance, step.args);
      } else {
        await executeCompensationWithRetry(
          options.instance as Record<string, (...args: unknown[]) => Promise<unknown>>,
          step,
          methodName,
          options.retryPolicy,
        );
      }
      options.logger.debug(`Compensated: ${step.method}`);
    } catch (error) {
      if (
        error instanceof DBOSErrors.DBOSWorkflowCancelledError ||
        error instanceof DBOSErrors.DBOSAwaitedWorkflowCancelledError ||
        (error &&
          typeof error === "object" &&
          "NON_COMPENSABLE" in error &&
          error.NON_COMPENSABLE === true)
      ) {
        throw error;
      }
      const compensationError = error instanceof Error ? error : new Error(String(error));
      options.logger.error(
        {
          sagaId: options.context.sagaId,
          step: step.method,
          method: methodName,
          error: compensationError,
        },
        "Compensation failed",
      );
      let notificationError: Error | undefined;
      try {
        await options.onCompensationExhausted(step.method, methodName, compensationError, {
          sagaId: options.context.sagaId,
          args: step.args,
        });
      } catch (error) {
        notificationError = error instanceof Error ? error : new Error(String(error));
        options.logger.error(
          {
            sagaId: options.context.sagaId,
            step: step.method,
            method: methodName,
            error: notificationError,
          },
          "Compensation exhaustion notification failed",
        );
      }
      failures.push({
        step: step.method,
        method: methodName,
        error: compensationError,
        ...(notificationError ? { notificationError } : {}),
      });
      if (step.config.stopCompensationOnFailure) {
        break;
      }
    }
  }

  return { compensationFailed: failures.length > 0, failures };
}

function isTransactionalCompensation(
  instance: Record<string, unknown>,
  methodName: string,
): boolean {
  return Boolean(Reflect.getMetadata(TRANSACTIONAL_STEP_METADATA_KEY, instance, methodName));
}

function assertCompensationBoundary(
  methodName: string,
  expectedBoundary: ExecutedStep["compensationBoundary"],
  transactionalCompensation: boolean,
): void {
  if (expectedBoundary === "transactional-step" && !transactionalCompensation) {
    throw new TypeError(
      `Compensation method "${methodName}" must be decorated with @TransactionalStep because its forward step is transactional`,
    );
  }

  if (expectedBoundary === "workflow-step" && transactionalCompensation) {
    throw new TypeError(
      `Compensation method "${methodName}" must not be decorated with @TransactionalStep because its forward step is a workflow step`,
    );
  }
}

async function executeCompensationWithRetry(
  instance: Record<string, (...args: unknown[]) => Promise<unknown>>,
  step: ExecutedStep,
  methodName: string,
  policy: RetryPolicy,
): Promise<void> {
  await DBOS.runStep(
    async () => {
      await instance[methodName](...step.args);
    },
    {
      name: `compensate:${step.method}`,
      retriesAllowed: true,
      maxAttempts: policy.maxAttempts,
      intervalSeconds: policy.intervalSeconds,
      backoffRate: policy.backoffRate,
    },
  );
}
