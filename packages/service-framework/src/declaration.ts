import {
  resolveWorkflowQueue,
  type RuntimeRole,
  type ServiceDeclaration,
  type WorkflowDeclaration,
  type WorkflowPolicyDeclaration,
  type Config,
} from "@zaytra/service-config";
import {
  WORKFLOW_METADATA_KEY,
  getPolicyDeclarations,
  type WorkflowMetadata,
} from "@zaytra/service-runtime";
import type { ServiceDefinition, WorkflowClass } from "./definition.js";

const DEFAULT_ROLES: readonly RuntimeRole[] = ["api", "worker", "scheduler"];

/**
 * Workflow declaration from its decorators: `@Workflow` gives the name and options, `@Policy` the policies.
 * A policy with closures cannot be carried into data, so for a service on `defineService` this is an error.
 */
export function workflowDeclarationOf(
  service: string,
  Workflow: WorkflowClass,
  queueGroup: (queue: string) => string,
): WorkflowDeclaration {
  const metadata = Reflect.getMetadata(WORKFLOW_METADATA_KEY, Workflow.prototype, "run") as
    WorkflowMetadata | undefined;
  if (!metadata) {
    throw new Error(`@Workflow decorator missing on ${Workflow.name}.run()`);
  }
  const name = metadata.name.includes(".") ? metadata.name : `${service}.${metadata.name}`;
  const declarations = getPolicyDeclarations(Workflow.prototype, "run");
  if (declarations.some((policy) => policy === null)) {
    throw new Error(
      `Workflow ${name} must declare @Policy with data paths, not closures, to build its declaration`,
    );
  }
  const policies = declarations as WorkflowPolicyDeclaration[];
  const execution = metadata.execution ?? (metadata.queue ? "queued" : "direct");
  const common = {
    name,
    className: Workflow.name,
    ...(metadata.authorization ? { authorization: metadata.authorization } : {}),
    ...(metadata.serviceAccess ? { serviceAccess: metadata.serviceAccess } : {}),
    ...(metadata.configName ? { configName: metadata.configName } : {}),
    ...(metadata.idempotencyStrategy ? { idempotencyStrategy: metadata.idempotencyStrategy } : {}),
    policies,
    ...(metadata.waitsFor ? { waitsFor: [...metadata.waitsFor] } : {}),
  };
  if (execution === "direct") {
    if (metadata.queue || metadata.partition || metadata.partitionDiscriminatorPath) {
      throw new Error(`Direct workflow ${name} cannot declare a queue or partition`);
    }
    return { ...common, execution, group: "api" };
  }
  if (!metadata.queue) {
    throw new Error(`Queued workflow ${name} must declare a queue`);
  }
  return {
    ...common,
    execution,
    group: metadata.group ?? queueGroup(metadata.queue),
    queue: metadata.queue,
    ...(metadata.partition ? { partition: metadata.partition } : {}),
    ...(metadata.partitionDiscriminatorPath
      ? { partitionDiscriminatorPath: metadata.partitionDiscriminatorPath }
      : {}),
  };
}

const COMPARED_FIELDS = [
  "name",
  "execution",
  "group",
  "queue",
  "partition",
  "authorization",
  "serviceAccess",
  "partitionDiscriminatorPath",
  "configName",
  "idempotencyStrategy",
  "waitsFor",
  "policies",
] as const;

function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item as Record<string, unknown>)
            .filter(([, field]) => field !== undefined)
            .sort(([left], [right]) => left.localeCompare(right)),
        )
      : item,
  );
}

/**
 * Checks the workflow declaration from `declaration.json` against the decorators of the loaded class. The CLI reads
 * decorators statically; if it did not recognize a `@Policy` or an option, admission and execution
 * would silently diverge, so the runtime refuses to start. The class name is not compared: the bundler
 * may rename it.
 */
export function assertWorkflowMatchesDeclaration(
  serviceDeclaration: ServiceDeclaration<string>,
  Workflow: WorkflowClass,
  declared: WorkflowDeclaration,
): void {
  const actual = workflowDeclarationOf(
    serviceDeclaration.service,
    Workflow,
    (queue) => resolveWorkflowQueue(serviceDeclaration, queue).group,
  ) as unknown as Record<string, unknown>;
  const expected = declared as unknown as Record<string, unknown>;
  const mismatched = COMPARED_FIELDS.filter(
    (field) => canonical(actual[field]) !== canonical(expected[field]),
  );
  if (mismatched.length > 0) {
    throw new Error(
      `Workflow ${declared.name} does not match its generated declaration (${mismatched.join(", ")}); ` +
        "run zaytra codegen and import @Workflow/@Policy directly from zaytra/runtime",
    );
  }
}

/**
 * Service declaration: `service.ts` settings and workflow decorators. The CLI writes the same thing to
 * `declaration.json`; the runtime builds it only when there is no static declaration.
 */
export async function buildServiceDeclaration(
  definition: ServiceDefinition,
  config?: Config,
): Promise<ServiceDeclaration<string>> {
  const declaration = definition.declaration ?? (await buildStaticDeclaration(definition));
  if (!definition.loadDynamicDeclaration) {
    return declaration;
  }
  if (!config) {
    throw new Error(`Dynamic declaration of "${definition.name}" requires configuration`);
  }
  const module = await definition.loadDynamicDeclaration();
  const workflows = [...declaration.workflows, ...(await module.default({ config }))];
  const names = new Set<string>();
  for (const workflow of workflows) {
    if (names.has(workflow.name)) {
      throw new Error(`Duplicate workflow declaration: ${workflow.name}`);
    }
    names.add(workflow.name);
  }
  return { ...declaration, workflows };
}

async function buildStaticDeclaration(
  definition: ServiceDefinition,
): Promise<ServiceDeclaration<string>> {
  const { options } = definition;
  const queues = [...(options.queues ?? [])];
  const draft: ServiceDeclaration<string> = {
    service: definition.name,
    roles: [...(options.roles ?? DEFAULT_ROLES)],
    groups: [],
    workflows: [],
    queues,
  };
  const workflows: WorkflowDeclaration[] = [];
  for (const entry of definition.workflows ?? []) {
    const declaration = workflowDeclarationOf(
      definition.name,
      await entry.load(),
      (queue) => resolveWorkflowQueue(draft, queue).group,
    );
    if (declaration.name !== entry.name) {
      throw new Error(`Workflow entry ${entry.name} loads ${declaration.name}`);
    }
    workflows.push(declaration);
  }
  const groups = options.groups ?? [
    ...new Set([
      ...queues.map((queue) => queue.group),
      ...workflows.flatMap((workflow) => (workflow.execution === "queued" ? [workflow.group] : [])),
    ]),
  ];
  return {
    ...draft,
    groups: [...groups],
    workflows,
    ...(options.dependencies ? { dependencies: [...options.dependencies] } : {}),
    ...(options.migrations ? { migrations: options.migrations } : {}),
    ...(options.contributions ? { contributions: options.contributions } : {}),
  };
}
