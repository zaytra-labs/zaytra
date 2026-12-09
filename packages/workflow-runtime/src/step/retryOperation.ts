import { DBOS } from "@dbos-inc/dbos-sdk";
import { toOperationError } from "../core/errors.js";
import type { OperationError } from "../core/types.js";

type OperationAttempt<TResult> =
  { status: "succeeded"; result: TResult } | { status: "failed"; error: OperationError };

/** Retry from the workflow body, giving each transaction a fresh checkpoint. */
export async function retryDurableOperation<TResult>(
  operation: () => Promise<TResult>,
): Promise<TResult> {
  for (let attempt = 0; ; attempt++) {
    const outcome = await operationAttempt(operation);

    // The transaction has already created its own checkpoint; it must not be wrapped in runStep.
    const recordedOutcome = await DBOS.runStep(() => Promise.resolve(outcome), {
      name: "durableOperation.attempt",
    });
    if (recordedOutcome.status === "succeeded") {
      return recordedOutcome.result;
    }
    if (!recordedOutcome.error.retryable) {
      throw recordedOutcome.error;
    }

    // Durable sleep keeps the parent recoverable throughout an outage.
    await DBOS.sleep(Math.min(1_000 * 2 ** Math.min(attempt, 5), 30_000));
  }
}

export function isTransientOperationFailure(error: unknown): boolean {
  const seen = new Set<object>();
  while (error !== null && typeof error === "object" && !seen.has(error)) {
    seen.add(error);
    // Explicit classification takes precedence over an underlying cause.
    if ("retryable" in error && typeof error.retryable === "boolean") {
      return error.retryable;
    }

    const failure = toOperationError(error);
    if (
      failure.retryable ||
      /^(08\w{3}|53\w{3}|57P0[123]|ECONNRESET|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|EPIPE|CONNECTION_CLOSED|CONNECTION_ENDED|CONNECT_TIMEOUT|SlowDown|ServiceUnavailable|RequestTimeout|InternalError)$/.test(
        failure.code ?? "",
      )
    ) {
      return true;
    }

    // Drizzle wraps database errors without copying their codes or messages.
    error = "cause" in error ? error.cause : undefined;
  }
  return false;
}

/** Broker calls execute inside one checkpoint, including local DBOS.getResult. */
export async function retryCheckpointedOperation<TResult>(
  operation: () => Promise<TResult>,
): Promise<TResult> {
  for (let attempt = 0; ; attempt++) {
    const outcome = await DBOS.runStep(() => operationAttempt(operation), {
      name: "checkpointedOperation.attempt",
    });
    if (outcome.status === "succeeded") {
      return outcome.result;
    }
    if (!outcome.error.retryable) {
      throw outcome.error;
    }
    await DBOS.sleep(Math.min(1_000 * 2 ** Math.min(attempt, 5), 30_000));
  }
}

async function operationAttempt<TResult>(
  operation: () => Promise<TResult>,
): Promise<OperationAttempt<TResult>> {
  try {
    return { status: "succeeded", result: await operation() };
  } catch (error) {
    return {
      status: "failed",
      error: { ...toOperationError(error), retryable: isTransientOperationFailure(error) },
    };
  }
}
