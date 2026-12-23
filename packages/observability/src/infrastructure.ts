import type { ExecutionObserver, ExecutionStarted } from "@zaytra/workflow-runtime";
import type { Metrics } from "./metrics.js";

export function createWorkflowAdapter(
  metrics: Metrics,
  declarations: readonly { service: string; workflow: string }[],
): ExecutionObserver {
  const workflows = new Map(declarations.map((entry) => [entry.workflow, entry.service]));
  const steps = new Map<string, ReadonlySet<string>>();
  const labels = (event: ExecutionStarted) => {
    const name = event.boundary === "workflow" ? event.operation : event.workflow;
    const workflow = name && workflows.has(name) ? name : "unknown";
    return { workflow, service: workflows.get(workflow) ?? "unknown" };
  };
  return {
    onDefinition(definition) {
      if (workflows.get(definition.workflow) === definition.service) {
        steps.set(definition.workflow, new Set(definition.steps));
      }
    },
    onStart(event) {
      if (event.boundary !== "workflow" || event.phase !== "body") {
        return;
      }
      metrics.workflowStarted.inc(labels(event));
      metrics.workflowActive.inc(labels(event));
    },
    onComplete(event) {
      const base = labels(event);
      const duration = Math.max(0, event.finishedAt - event.startedAt) / 1000;
      const outcome = event.outcome;
      if (event.boundary === "workflow" && event.phase === "durable") {
        if (event.disposition === "replayed") {
          metrics.workflowReplay.inc(base);
        } else if (event.disposition === "committed") {
          metrics.workflowTerminal.inc({ ...base, outcome });
        }
        return;
      }
      if (event.boundary === "workflow" && event.phase === "body") {
        metrics.workflowActive.dec(base);
        metrics.workflowCompleted.inc({ ...base, outcome });
        metrics.workflowDuration.observe({ ...base, outcome }, duration);
      } else if (
        (event.boundary === "step" || event.boundary === "transactional-step") &&
        event.phase === "attempt"
      ) {
        const step = steps.get(base.workflow)?.has(event.operation) ? event.operation : "unknown";
        const values = { ...base, step, outcome };
        metrics.workflowStepAttempts.inc(values);
        metrics.workflowStepDuration.observe(values, duration);
      }
    },
  };
}

export function createDependencyAdapter(
  metrics: Metrics,
  descriptor: { service: string; dependency: string; operations: readonly string[] },
): ExecutionObserver {
  const operations = new Set(descriptor.operations);
  return {
    onComplete(event) {
      if (event.boundary !== "dependency") {
        return;
      }
      const values = {
        service: descriptor.service,
        dependency: descriptor.dependency,
        operation: operations.has(event.operation) ? event.operation : "unknown",
        outcome: event.outcome,
      };
      metrics.dependencyRequests.inc(values);
      metrics.dependencyRequestDuration.observe(
        values,
        Math.max(0, event.finishedAt - event.startedAt) / 1000,
      );
    },
  };
}

export interface QueueSnapshot {
  queue: string;
  depth: number;
  oldestAgeSeconds: number;
}
/** Pure projection: absence after a successful read means an empty queue; failure publishes nothing. */
export function publishQueueSnapshot(
  metrics: Metrics,
  queues: readonly string[],
  snapshot: readonly QueueSnapshot[],
) {
  const selected = queues.map(
    (queue) =>
      snapshot.find((row) => row.queue === queue) ?? { queue, depth: 0, oldestAgeSeconds: 0 },
  );
  for (const row of selected) {
    if (
      !Number.isSafeInteger(row.depth) ||
      row.depth < 0 ||
      !Number.isFinite(row.oldestAgeSeconds) ||
      row.oldestAgeSeconds < 0
    ) {
      throw new Error("Invalid queue snapshot");
    }
  }
  for (const row of selected) {
    metrics.workflowQueueDepth.set({ queue: row.queue }, row.depth);
    metrics.workflowQueueOldestAge.set({ queue: row.queue }, row.oldestAgeSeconds);
  }
}
