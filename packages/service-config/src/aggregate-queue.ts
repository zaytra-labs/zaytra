import type { QueueDeclaration, ServiceDeclaration } from "./declaration.js";
import type { RuntimeConfig } from "./schema.js";
import { runtimeSelectsWorkerGroup } from "./worker-groups.js";

/** Owned by bootstrap; services only declare workflows assigned to this queue. */
export const AGGREGATE_MUTATIONS_QUEUE = "aggregate_mutations";
/** Owned by bootstrap; services only declare background workflows assigned to this queue. */
export const BACKGROUND_OPERATIONS_QUEUE = "background_operations";
/** Owned by bootstrap; services only declare maintenance workflows assigned to this queue. */
export const BACKGROUND_MAINTENANCE_QUEUE = "background_maintenance";
/** Owned by bootstrap; services only declare bulk workflows assigned to this queue. */
export const BULK_OPERATIONS_QUEUE = "bulk_operations";

export const aggregateMutationQueue = Object.freeze({
  name: AGGREGATE_MUTATIONS_QUEUE,
  group: "mutations",
  globalConcurrency: 32,
  workerConcurrency: 32,
  partitionConcurrency: 1,
  partitionWorkerConcurrency: 1,
  partitionKeyStrategy: "explicit",
} as const satisfies QueueDeclaration);

export const backgroundOperationsQueue = Object.freeze({
  name: BACKGROUND_OPERATIONS_QUEUE,
  group: "operations",
  applicationStrategy: "workflow",
  partitionConcurrency: 1,
  partitionWorkerConcurrency: 1,
  partitionKeyStrategy: "workflow",
} as const satisfies QueueDeclaration);

export const backgroundMaintenanceQueue = Object.freeze({
  name: BACKGROUND_MAINTENANCE_QUEUE,
  group: "maintenance",
  applicationStrategy: "workflow",
  partitionConcurrency: 1,
  partitionWorkerConcurrency: 1,
  partitionKeyStrategy: "workflow",
} as const satisfies QueueDeclaration);

export const bulkOperationsQueue = Object.freeze({
  name: BULK_OPERATIONS_QUEUE,
  group: "operations",
  applicationStrategy: "workflow",
  partitionConcurrency: 1,
  partitionWorkerConcurrency: 1,
  partitionKeyStrategy: "workflow",
} as const satisfies QueueDeclaration);

export const PROJECTION_UPDATES_QUEUE = "projection_updates";

export const projectionUpdatesQueue = Object.freeze({
  name: PROJECTION_UPDATES_QUEUE,
  group: "operations",
  applicationStrategy: "workflow",
  globalConcurrency: 32,
  workerConcurrency: 32,
  partitionConcurrency: 1,
  partitionWorkerConcurrency: 1,
  partitionKeyStrategy: "explicit",
} as const satisfies QueueDeclaration);

export const sharedWorkflowQueues = Object.freeze([
  aggregateMutationQueue,
  backgroundOperationsQueue,
  backgroundMaintenanceQueue,
  bulkOperationsQueue,
  projectionUpdatesQueue,
] as const);

export function resolveWorkflowQueue(
  service: ServiceDeclaration<string>,
  name: string,
): QueueDeclaration {
  const sharedQueue = sharedWorkflowQueues.find((candidate) => candidate.name === name);
  if (sharedQueue) {
    return sharedQueue;
  }
  const queue = service.queues.find((candidate) => candidate.name === name);
  if (!queue) {
    throw new Error(`Missing queue ${name} for ${service.service}`);
  }
  return queue;
}

/** One physical queue and one subscription, even when many services contribute workflows. */
export function resolveRuntimeQueues(
  declarations: readonly ServiceDeclaration<string>[],
  assignment: RuntimeConfig,
): { queues: QueueDeclaration[]; listenQueues: string[] } {
  const queues: QueueDeclaration[] = declarations.flatMap((service) => [...service.queues]);
  for (const sharedQueue of sharedWorkflowQueues) {
    if (
      declarations.some((service) =>
        service.workflows.some((workflow) => workflow.queue === sharedQueue.name),
      )
    ) {
      queues.push(sharedQueue);
    }
  }
  const listenQueues = assignment.roles.includes("worker")
    ? [
        ...new Set(
          declarations.flatMap((service) =>
            assignment.services.includes(service.service)
              ? [
                  ...service.queues
                    .filter((queue) =>
                      runtimeSelectsWorkerGroup(assignment, service.service, queue.group),
                    )
                    .map((queue) => queue.name),
                  ...service.workflows.flatMap((w) =>
                    w.execution === "queued" &&
                    runtimeSelectsWorkerGroup(assignment, service.service, w.group)
                      ? [w.queue]
                      : [],
                  ),
                ]
              : [],
          ),
        ),
      ]
    : [];
  return { queues, listenQueues };
}

/** Existing service-local keys include tenant scope, aggregate type and root ID. */
export function aggregateQueuePartitionKey(service: string, localKey: string): string {
  return JSON.stringify([service, localKey]);
}

/** Service isolation preserves shared partitions across workflow types of one projection. */
export function projectionQueuePartitionKey(service: string, localKey: string): string {
  return JSON.stringify([service, localKey]);
}
