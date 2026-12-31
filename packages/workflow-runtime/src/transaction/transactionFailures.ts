import { AsyncLocalStorage } from "node:async_hooks";
import { DBOS } from "@dbos-inc/dbos-sdk";

// node-postgres reports some connection failures without a driver code.
function connectionCode(message: unknown): string | undefined {
  if (typeof message !== "string") {
    return undefined;
  }
  if (/^(Connection terminated|Client has encountered a connection error)/.test(message)) {
    return "CONNECTION_CLOSED";
  }
  return message === "Query read timeout" ? "ETIMEDOUT" : undefined;
}

interface TransactionFailure {
  zaytraTransactionFailure: true;
  code?: string;
  stoppedCode?: string;
  retryable?: boolean;
  domain?: {
    name: string;
    message: string;
    code?: unknown;
    retryable?: boolean;
    details?: unknown;
  };
}

function isTransactionFailure(value: unknown): value is TransactionFailure {
  return (
    value !== null &&
    typeof value === "object" &&
    "zaytraTransactionFailure" in value &&
    value.zaytraTransactionFailure === true
  );
}

// Most DBOS transactions may repeat a deadlocked write. A service that must
// surface the conflict scopes its veto to this invocation, including COMMIT.
const stopOnDeadlock = new AsyncLocalStorage<true>();

export function withoutDeadlockRetries<T>(work: () => Promise<T>): Promise<T> {
  return stopOnDeadlock.run(true, work);
}

export function guardTransactionCommit<T>(commit: Promise<T>): Promise<T> {
  if (!stopOnDeadlock.getStore()) {
    return commit;
  }
  return commit.catch((error: unknown) => {
    if (error && typeof error === "object" && "code" in error && error.code === "40P01") {
      // The SDK inspects the full driver cause chain before the step regains control.
      throw checkpointFailure(error);
    }
    throw error;
  });
}

// COMMIT runs outside the step callback. The datasource serializes Drizzle's Error
// directly, while the workflow first converts it and its driver cause to plain data.
function isCommitFailure(error: unknown): error is { message: string } {
  if (!error || typeof error !== "object" || !("query" in error) || error.query !== "commit") {
    return false;
  }
  return (
    error instanceof Error ||
    ("message" in error &&
      typeof error.message === "string" &&
      "name" in error &&
      error.name === "Error" &&
      "params" in error &&
      Array.isArray(error.params) &&
      "stack" in error &&
      typeof error.stack === "string" &&
      "cause" in error)
  );
}

export function registerTransactionErrorSerialization(): void {
  DBOS.registerSerialization<
    { message: string },
    { code: string | null; retryable: boolean | null }
  >({
    name: "zaytra.postgres.commit.v1",
    isApplicable: isCommitFailure,
    serialize: (error) => {
      const failure = checkpointFailure(error);
      if (!isTransactionFailure(failure)) {
        throw new Error("Missing classification for a PostgreSQL commit error");
      }
      return {
        code: failure.stoppedCode ?? failure.code ?? null,
        retryable: failure.retryable ?? null,
      };
    },
    deserialize: ({ code, retryable }) =>
      Object.assign(new Error("Database transaction failed"), {
        code: code ?? undefined,
        retryable: retryable ?? undefined,
      }),
  });
}

// DBOS inspects top-level driver codes before returning control to the workflow.
// Never expose SQL, parameters or driver causes to either checkpoint.
export function checkpointFailure(error: unknown): unknown {
  let query = false;
  let retryable: boolean | undefined;
  let current = error;
  for (let depth = 0; depth < 10 && current && typeof current === "object"; depth++) {
    const failure = current as {
      code?: unknown;
      message?: unknown;
      retryable?: unknown;
      cause?: unknown;
      zaytraTransactionFailure?: unknown;
      stoppedCode?: unknown;
    };
    query ||= "query" in current;
    if (typeof failure.retryable === "boolean") {
      retryable ??= failure.retryable;
    }
    const stopped = failure.zaytraTransactionFailure === true ? failure.stoppedCode : undefined;
    const code = stopped ?? failure.code ?? connectionCode(failure.message);
    if (
      typeof code === "string" &&
      ((/^[A-Z0-9]{5}$/.test(code) && (/\d/.test(code) || "severity" in current)) ||
        /^(ECONNRESET|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|EPIPE|CONNECTION_CLOSED|CONNECTION_ENDED|CONNECT_TIMEOUT)$/.test(
          code,
        ))
    ) {
      if (code === "40P01" && stopOnDeadlock.getStore()) {
        retryable = false;
      }
      return {
        zaytraTransactionFailure: true,
        ...(retryable === false ? { stoppedCode: code } : { code }),
        retryable,
      } satisfies TransactionFailure;
    }
    current = failure.cause;
  }
  if (query) {
    return { zaytraTransactionFailure: true, retryable } satisfies TransactionFailure;
  }
  // The datasource Error codec drops custom properties. Store only the domain
  // fields used by the workflow, as plain data independent of the SDK codec.
  if (
    error instanceof Error &&
    ("code" in error || "details" in error || retryable !== undefined)
  ) {
    return {
      zaytraTransactionFailure: true,
      domain: {
        name: error.name,
        message: error.message,
        code: "code" in error ? error.code : undefined,
        retryable,
        details: "details" in error ? error.details : undefined,
      },
    } satisfies TransactionFailure;
  }
  return error;
}

export function restoreFailure(input: unknown): unknown {
  const error = isCommitFailure(input) ? checkpointFailure(input) : input;
  if (!isTransactionFailure(error)) {
    return error;
  }
  const { domain, code, stoppedCode, retryable } = error;
  if (domain) {
    return Object.assign(new Error(domain.message), domain);
  }
  return Object.assign(new Error("Database transaction failed"), {
    code: stoppedCode ?? code,
    retryable,
  });
}
