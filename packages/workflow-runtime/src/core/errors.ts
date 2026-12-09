/**
 * @file Error Classes
 * @description Error classes with retry classification for workflows and sagas
 */

import type { OperationError } from "./types.js";

// ============================================================================
// ERROR HELPERS
// ============================================================================

/**
 * Check if an error is retryable (transient).
 */
export function isRetryableError(error: unknown): boolean {
  // Check for explicit retryable property
  if (
    error &&
    typeof error === "object" &&
    "retryable" in error &&
    typeof error.retryable === "boolean"
  ) {
    return error.retryable;
  }

  if (error instanceof Error) {
    const message = error.message.toLowerCase();
    const name = error.name.toLowerCase();

    const retryablePatterns = [
      "econnrefused",
      "econnreset",
      "etimedout",
      "enotfound",
      "socket hang up",
      "network",
      "timeout",
      "unavailable",
      "service_unavailable",
      "503",
      "502",
      "504",
    ];

    if (retryablePatterns.some((p) => message.includes(p) || name.includes(p))) {
      return true;
    }
  }

  return false;
}

/**
 * Convert any error to OperationError.
 * Unknown errors are marked as non-retryable by default.
 */
export function toOperationError(error: unknown): OperationError {
  if (
    error &&
    typeof error === "object" &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    const record = error as Record<string, unknown> & { message: string };
    const retryable =
      typeof record.retryable === "boolean" ? record.retryable : isRetryableError(error);
    const code = operationErrorCode(record, record.message);
    return {
      message: record.message,
      ...(record.details && typeof record.details === "object" && !Array.isArray(record.details)
        ? { details: record.details as Record<string, unknown> }
        : {}),
      ...(code ? { code } : {}),
      retryable,
      ...(typeof record.name === "string" ? { name: record.name } : {}),
      ...(process.env.NODE_ENV === "development" && typeof record.stack === "string"
        ? { stack: record.stack }
        : {}),
    };
  }
  if (error instanceof Error) {
    const retryable = isRetryableError(error);
    const code = operationErrorCode(error, error.message);
    return {
      message: error.message,
      ...(code ? { code } : {}),
      retryable,
      name: error.name,
      stack: process.env.NODE_ENV === "development" ? error.stack : undefined,
    };
  }

  return {
    message: String(error),
    retryable: false,
  };
}

function operationErrorCode(error: object, message: string): string | undefined {
  const explicit = (error as { code?: unknown }).code;
  if (typeof explicit === "string" && explicit.length > 0) {
    return explicit;
  }
  return /^[A-Z][A-Z0-9_]+$/.test(message) ? message : undefined;
}

// ============================================================================
// ERROR CLASSES
// ============================================================================

/**
 * Base class for operation errors with retry classification.
 */
export abstract class OperationException extends Error {
  abstract readonly retryable: boolean;
  code?: string;
}

/**
 * Retryable (transient) error - network issues, timeouts, service unavailable.
 */
export class RetryableError extends OperationException {
  readonly retryable = true;

  constructor(message: string, cause?: Error) {
    super(message, cause ? { cause } : undefined);
    this.name = "RetryableError";
    this.code = "RETRYABLE_ERROR";
  }
}

/**
 * Fatal (non-retryable) error - validation, business logic, not found.
 */
export class FatalError extends OperationException {
  readonly retryable = false;

  constructor(message: string, cause?: Error, code?: string) {
    super(message, cause ? { cause } : undefined);
    this.name = "FatalError";
    this.code = code ?? "FATAL_ERROR";
  }
}

/**
 * The target confirmed that the requested side effect was not applied.
 *
 * A retryable instance may be retried by DBOS, but it must not be compensated
 * when every attempt ended with this confirmed outcome.
 */
export class SideEffectNotAppliedError extends OperationException {
  readonly retryable: boolean;
  readonly code = "SIDE_EFFECT_NOT_APPLIED";

  constructor(message: string, options?: { retryable?: boolean; cause?: Error }) {
    super(message, options?.cause ? { cause: options.cause } : undefined);
    this.name = "SideEffectNotAppliedError";
    this.retryable = options?.retryable ?? false;
  }
}

/** Check whether a failure (including exhausted DBOS attempts) confirms no effect was applied. */
export function isSideEffectNotAppliedError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const record = error as { code?: unknown; errors?: unknown };
  if (record.code === "SIDE_EFFECT_NOT_APPLIED") {
    return true;
  }

  return (
    Array.isArray(record.errors) &&
    record.errors.length > 0 &&
    record.errors.every(isSideEffectNotAppliedError)
  );
}

/**
 * Step execution error wrapper with step context.
 */
export class StepExecutionError extends Error {
  constructor(
    public readonly stepName: string,
    public readonly methodName: string,
    public readonly cause: Error,
  ) {
    super(`Step "${stepName}" failed: ${cause.message}`, { cause });
    this.name = "StepExecutionError";
  }
}

/**
 * Step timeout error - non-retryable.
 */
export class StepTimeoutError extends FatalError {
  constructor(stepName: string, timeoutMs: number) {
    super(`Step "${stepName}" timed out after ${timeoutMs}ms`);
    this.name = "StepTimeoutError";
    this.code = "STEP_TIMEOUT";
  }
}

// ============================================================================
// TIMEOUT HELPER
// ============================================================================

/** Default step execution timeout */
export const DEFAULT_STEP_TIMEOUT_MS = 30_000;

/**
 * Wraps a promise factory with timeout and cancellation support.
 * The factory receives an AbortSignal that will be aborted on timeout.
 * Throws StepTimeoutError if timeout exceeded.
 *
 * @param promiseFactory - Factory function that receives AbortSignal and returns a promise
 * @param timeoutMs - Timeout in milliseconds
 * @param stepName - Step name for error messages
 */
export function withTimeout<T>(
  promiseFactory: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  stepName: string,
): Promise<T> {
  const controller = new AbortController();

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      controller.abort();
      reject(new StepTimeoutError(stepName, timeoutMs));
    }, timeoutMs);

    promiseFactory(controller.signal)
      .then((result) => {
        clearTimeout(timer);
        resolve(result);
      })
      .catch((error) => {
        clearTimeout(timer);
        // Ignore abort errors caused by our timeout
        if (controller.signal.aborted && error?.name === "AbortError") {
          return; // Already rejected with StepTimeoutError
        }
        reject(error);
      });
  });
}
