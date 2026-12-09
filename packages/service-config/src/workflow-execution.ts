import type { ServiceDeclaration, WorkflowDeclaration } from "./declaration.js";
import { resolveRuntimeQueues, resolveWorkflowQueue } from "./aggregate-queue.js";
import type { Config, RuntimeConfig } from "./schema.js";
import { runtimeSelectsWorkerGroup } from "./worker-groups.js";

export function runtimeExecutesWorkflow(
  runtime: RuntimeConfig,
  service: string,
  workflow: WorkflowDeclaration,
): boolean {
  if (!runtime.services.includes(service)) {
    return false;
  }
  // The direct command is loaded by the API runtime and every worker of the service: queue selection (BR-q7vo) may
  // route the run to a worker. Whether the worker listens to that queue is checked by resolveWorkflowQueueApplications.
  return workflow.execution === "direct"
    ? runtime.roles.includes("api") || runtime.roles.includes("worker")
    : runtimeSelectsWorkerGroup(runtime, service, workflow.group);
}

/** Replicas of a runtime share code and recovery; distinct runtimes cannot consume its internal DBOS queue. */
export function workflowApplicationName(config: Config, runtime: string): string {
  if (!config.workflows) {
    throw new Error("Workflow configuration is required");
  }
  return `${config.workflows.app_name}--${runtime}`;
}

export function resolveWorkflowApplications(
  config: Config,
  declarations: readonly ServiceDeclaration<string>[],
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const service of declarations) {
    for (const workflow of service.workflows) {
      const owners = Object.entries(config.runtimes).filter(([, runtime]) =>
        workflow.execution === "direct"
          ? runtime.services.includes(service.service) && runtime.roles.includes("api")
          : runtimeExecutesWorkflow(runtime, service.service, workflow),
      );
      if (owners.length !== 1) {
        throw new Error(`Workflow ${workflow.name} requires exactly one execution runtime`);
      }
      result[workflow.name] = workflowApplicationName(config, owners[0]![0]);
    }
  }
  return result;
}

/** Queue ownership is independent of whether a workflow uses it by default. */
export function resolveQueueApplications(
  config: Config,
  declarations: readonly ServiceDeclaration<string>[],
): Record<string, string | null> {
  const result: Record<string, string | null> = {};
  const queues = resolveRuntimeQueues(declarations, Object.values(config.runtimes)[0]!).queues;

  for (const queue of queues) {
    if (queue.applicationStrategy === "workflow") {
      result[queue.name] = null;
    }
  }

  for (const [name, runtime] of Object.entries(config.runtimes)) {
    for (const queue of resolveRuntimeQueues(declarations, runtime).listenQueues) {
      if (result[queue] === null) {
        continue;
      }
      if (result[queue]) {
        throw new Error(`Queue ${queue} requires exactly one runtime owner`);
      }
      result[queue] = workflowApplicationName(config, name);
    }
  }
  for (const queue of queues) {
    if (result[queue.name] === undefined) {
      throw new Error(`Queue ${queue.name} requires exactly one runtime owner`);
    }
  }
  return result;
}

/** Resolve every queue route to the runtime that registers the workflow executor. */
export function resolveWorkflowQueueApplications(
  config: Config,
  declarations: readonly ServiceDeclaration<string>[],
): Record<string, Record<string, string>> {
  const queueApplications = resolveQueueApplications(config, declarations);
  const workflowApplications = resolveWorkflowApplications(config, declarations);
  const queues = resolveRuntimeQueues(declarations, Object.values(config.runtimes)[0]!).queues;

  return Object.fromEntries(
    declarations.flatMap((service) =>
      service.workflows.map((workflow) => {
        const routes: Record<string, string> = {};
        for (const queue of queues) {
          if (workflow.execution === "queued" && workflow.queue !== queue.name) {
            continue;
          }
          const application =
            queue.applicationStrategy === "workflow"
              ? resolveWorkflowQueueApplication(config, service.service, queue.group)
              : queueApplications[queue.name];
          if (!application) {
            continue;
          }
          const runtimeName = application.slice(`${config.workflows!.app_name}--`.length);
          const runtime = config.runtimes[runtimeName];
          if (
            runtime &&
            runtimeExecutesWorkflow(runtime, service.service, workflow) &&
            resolveRuntimeQueues(declarations, runtime).listenQueues.includes(queue.name)
          ) {
            routes[queue.name] = application;
          }
        }
        if (workflow.execution === "queued" && !routes[workflow.queue]) {
          // The default queued route must always agree with the workflow owner.
          const queue = resolveWorkflowQueue(service, workflow.queue);
          if (queue.applicationStrategy === "workflow") {
            routes[workflow.queue] = workflowApplications[workflow.name]!;
          }
        }
        return [workflow.name, routes];
      }),
    ),
  );
}

function resolveWorkflowQueueApplication(
  config: Config,
  service: string,
  group: string,
): string | undefined {
  const owners = Object.entries(config.runtimes).filter(([, runtime]) =>
    runtimeSelectsWorkerGroup(runtime, service, group),
  );
  if (owners.length === 0) {
    return undefined;
  }
  if (owners.length > 1) {
    throw new Error(`Worker group ${service}/${group} has multiple runtime owners`);
  }
  return workflowApplicationName(config, owners[0]![0]);
}
