import { AsyncLocalStorage } from "node:async_hooks";

const executionScope = new AsyncLocalStorage<Readonly<ExecutionStarted>>();
export function runWithExecution<T>(event: ExecutionStarted, callback: () => T): T {
  return executionScope.run(event, callback);
}
export function currentExecution(): Readonly<ExecutionStarted> | undefined {
  return executionScope.getStore();
}

/** Safe metadata only. Inputs, outputs and exception messages never enter this contract. */
export interface ExecutionMetadata {
  readonly boundary:
    | "database"
    | "database.acquire"
    | "dependency"
    | "kernel"
    | "transaction"
    | "broker.client"
    | "broker.server"
    | "workflow"
    | "step"
    | "transactional-step";
  readonly operation: string;
  readonly service?: string;
  readonly targetService?: string;
  readonly dependency?: string;
  readonly workflow?: string;
  readonly workflowId?: string;
  readonly correlationId?: string;
  readonly attempt?: number;
  readonly phase?: "body" | "attempt" | "durable";
}
export interface ExecutionStarted extends ExecutionMetadata {
  readonly startedAt: number;
  /** Opaque lifecycle identities, never exported as telemetry fields. */
  readonly execution: object;
  readonly parentExecution?: object;
}
export interface ExecutionCompleted extends ExecutionStarted {
  readonly finishedAt: number;
  readonly outcome: "success" | "error";
  readonly errorClassification?: Readonly<{ kind: "expected" | "system"; code: string }>;
  readonly disposition?: "committed" | "rolled-back" | "replayed" | "unknown";
}
export interface ExecutionObserver {
  onDefinition?(
    definition: Readonly<{ service: string; workflow: string; steps: readonly string[] }>,
  ): void | Promise<void>;
  onStart?(event: Readonly<ExecutionStarted>): void | Promise<void>;
  onComplete?(event: Readonly<ExecutionCompleted>): void | Promise<void>;
}
export interface ExecutionObserverOptions {
  /** Trusted classifier returns safe metadata; the exception is never passed to ordinary observers. */
  readonly classifyError?: (
    error: unknown,
  ) => NonNullable<ExecutionCompleted["errorClassification"]>;
  readonly observers?: readonly ExecutionObserver[];
  /** Trusted boundary owner only; redact before exporting the original exception. */
  readonly reportError?: (
    error: unknown,
    event: Readonly<ExecutionCompleted>,
  ) => void | Promise<void>;
}

/** Observer work must enqueue synchronously; returned promises are never awaited. */
export function isolateObserver(callback: () => void | Promise<void>): void {
  try {
    void Promise.resolve(callback()).catch(() => {});
  } catch {
    // Extensions cannot change execution, even when they throw synchronously.
  }
}

export class ExecutionObservers {
  private readonly observers: readonly ExecutionObserver[];
  private readonly classifyError: ExecutionObserverOptions["classifyError"];
  private readonly reportError: ExecutionObserverOptions["reportError"];
  constructor(options: ExecutionObserverOptions = {}) {
    this.observers = [...new Set(options.observers ?? [])];
    this.reportError = options.reportError;
    this.classifyError = options.classifyError;
  }
  begin(
    metadata: ExecutionMetadata,
  ): ((
    outcome: ExecutionCompleted["outcome"],
    disposition?: ExecutionCompleted["disposition"],
    error?: unknown,
  ) => void) & { readonly event: ExecutionStarted } {
    const parent = currentExecution();
    const event: ExecutionStarted = Object.freeze({
      ...metadata,
      service: metadata.service ?? parent?.service,
      workflow: metadata.workflow ?? parent?.workflow,
      workflowId: metadata.workflowId ?? parent?.workflowId,
      correlationId: metadata.correlationId ?? parent?.correlationId,
      startedAt: Date.now(),
      execution: Object.freeze({}),
      parentExecution: parent?.execution,
    });
    for (const observer of this.observers) {
      isolateObserver(() => observer.onStart?.(event));
    }
    let completed = false;
    const finish = (
      outcome: ExecutionCompleted["outcome"],
      disposition?: ExecutionCompleted["disposition"],
      error?: unknown,
    ) => {
      if (completed) {
        return;
      }
      completed = true;
      let errorClassification: ExecutionCompleted["errorClassification"];
      if (outcome === "error") {
        try {
          const classification = this.classifyError?.(error);
          if (classification) {
            errorClassification = Object.freeze({ ...classification });
          }
        } catch {
          /* Classification cannot change execution. */
        }
      }
      const end: ExecutionCompleted = Object.freeze({
        ...event,
        finishedAt: Date.now(),
        ...(errorClassification ? { errorClassification } : {}),
        outcome,
        ...(disposition ? { disposition } : {}),
      });
      executionScope.run(end, () => {
        if (outcome === "error") {
          isolateObserver(() => this.reportError?.(error, end));
        }
        for (const observer of this.observers) {
          isolateObserver(() => observer.onComplete?.(end));
        }
      });
    };
    return Object.assign(finish, { event });
  }
  async run<T>(metadata: ExecutionMetadata, callback: () => Promise<T>): Promise<T> {
    const finish = this.begin(metadata);
    try {
      const value = await executionScope.run(finish.event, callback);
      finish("success");
      return value;
    } catch (error) {
      finish("error", undefined, error);
      throw error;
    }
  }
}

/** Lifecycle-only bounded wait. Request and transaction observers never use it. */
export async function settleObserver(
  callback: () => void | Promise<void>,
  budgetMs = 1_000,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = callback();
    if (!result) {
      return;
    }
    await Promise.race([
      Promise.resolve(result).catch(() => {}),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, budgetMs);
      }),
    ]);
  } catch {
    // Lifecycle failure cannot block application shutdown.
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}
