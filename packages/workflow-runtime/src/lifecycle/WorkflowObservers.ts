import { AsyncLocalStorage } from "node:async_hooks";
import { ExecutionObservers, type ExecutionObserverOptions } from "./ExecutionObservers.js";

const scope = new AsyncLocalStorage<{
  observers: ExecutionObservers;
  operation: string;
  workflowId?: string;
}>();
let configured = new ExecutionObservers();

/** Owned by WorkflowModule; the disposer cannot detach a later runtime. */
export function attachWorkflowObservers(options: ExecutionObserverOptions = {}): () => void {
  const observers = new ExecutionObservers(options);
  configured = observers;
  return () => {
    if (configured === observers) {
      configured = new ExecutionObservers();
    }
  };
}
export function runObservedWorkflow<T>(
  operation: string,
  callback: () => Promise<T>,
  workflowId?: string,
): Promise<T> {
  const observers = configured;
  return scope.run({ observers, operation, workflowId }, () =>
    observers.run(
      { boundary: "workflow", operation, ...workflowMetadata(), phase: "body" },
      callback,
    ),
  );
}
export function workflowObservers(): ExecutionObservers {
  return scope.getStore()?.observers ?? configured;
}

export function workflowMetadata(): { workflow?: string; service?: string; workflowId?: string } {
  const operation = scope.getStore()?.operation;
  if (!operation) {
    return {};
  }
  return {
    workflow: operation,
    workflowId: scope.getStore()?.workflowId,
    ...(operation.includes(".") ? { service: operation.slice(0, operation.indexOf(".")) } : {}),
  };
}
