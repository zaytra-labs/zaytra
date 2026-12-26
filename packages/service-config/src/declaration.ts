import type { AdminUiContributionInput } from "@zaytra/admin-contract";
import { limitSchema } from "./limits.js";
import type { EventType } from "@zaytra/event-contracts";
import { platformEventOwner } from "@zaytra/event-contracts/platform";
import type { Config, RuntimeRole } from "./schema.js";
import { resolveWorkflowQueue, sharedWorkflowQueues } from "./aggregate-queue.js";
import { runtimeSelectsWorkerGroup } from "./worker-groups.js";

export interface WorkflowPolicyDeclaration {
  resource: string;
  action: string;
  organizationPath?: string;
  projectPath?: string;
  domain?: string;
  subjectPath?: string;
  actionRule?: "installation" | "installation-update";
}
interface WorkflowDeclarationBase {
  name: string;
  className: string;
  configName?: string;
  waitsFor?: readonly string[];
  /** Bind a signed command identity. Window admission can reuse an existing receipt. */
  commandRecovery?: "identity" | "window";
  /** Admission constraints for commands that can recover their original verified context. */
  commandAdmission?: {
    readonly windowMs: number;
    readonly resource: "actor" | "organization" | { readonly field: string };
    readonly actorPartition?: string;
    readonly clientKeyNamespace?: string;
  };
  idempotencyStrategy?: "client" | "workflow" | "content" | "time-window";
  /** With no explicit service grant a workflow requires tenant authorization by default. */
  authorization?: "account" | "tenant" | "operator";
  /** A service-only start requires a matching caller and an explicit resource scope. */
  serviceAccess?: {
    readonly callers: readonly string[] | "registered";
    readonly scope: "instance" | "organization" | "project" | "event";
    /** Internal completion or cleanup of work already admitted by the same service. */
    readonly effect?: true;
  };
  policies: readonly WorkflowPolicyDeclaration[];
}
export type WorkflowPartitionScope = "event" | "global" | "organization" | "project";
export type WorkflowDeclaration = WorkflowDeclarationBase &
  (
    | { execution: "direct"; group: "api"; queue?: never; partition?: never }
    | {
        execution: "queued";
        group: string;
        queue: string;
        /** Isolation domain used to derive a shared queue partition from durable input. */
        partition?: WorkflowPartitionScope;
        /** Optional string input field appended to the workflow-derived partition key. */
        partitionDiscriminatorPath?: string;
      }
  );
export interface QueueDeclaration {
  name: string;
  group: string;
  /**
   * Selects the DBOS application that may claim work from a shared physical queue.
   *
   * `queue` keeps one application owner for the whole queue. `workflow` leaves the
   * queue unclaimed and routes every workflow to the runtime owning its service/group.
   */
  applicationStrategy?: "queue" | "workflow";
  globalConcurrency?: number;
  workerConcurrency?: number;
  partitionConcurrency?: number;
  partitionWorkerConcurrency?: number;
  /** How Zaytra derives the partition key before enqueueing a workflow. */
  partitionKeyStrategy?: "command" | "workflow" | "explicit";
  onConflict?: "always_update" | "never_update";
}
/**
 * Declaration of a service. `TEvent` bounds the event types its contributions may name: public
 * types for any service; platform services declare `PlatformServiceDeclaration` from
 * `@zaytra/service-config/platform` to also name their own internal events.
 */
export interface ServiceDeclaration<TEvent extends string = EventType> {
  service: string;
  roles: readonly RuntimeRole[];
  groups: readonly string[];
  workflows: readonly WorkflowDeclaration[];
  queues: readonly QueueDeclaration[];
  /** External systems the service depends on, reported by its health descriptor. */
  dependencies?: readonly string[];
  /**
   * The service's migration database: the service's own DB (by default) or the workflows system
   * DB. The journal schema and the migrations directory are derived from the service name.
   */
  migrations?: { readonly database?: "service" | "workflows" };
  /** What the service adds to platform registries. */
  contributions?: ServiceContributions<TEvent>;
}

/**
 * Entries a service adds to platform-wide registries. Every runtime loads the declaration of every
 * configured service, so the owner of a registry sees all contributions, including those of
 * services that run in other processes.
 */
export interface ServiceContributions<TEvent extends string = EventType> {
  /**
   * Project publications requiring a separate audit fact. An
   * internal event type is accepted only from the service that publishes it.
   */
  readonly auditedEvents?: readonly TEvent[];
  /** Platform publications owned by this service that use instance scope. */
  readonly instanceEvents?: readonly TEvent[];
  /** A service declares scope and projection rules for its own audited publications. */
  readonly auditContracts?: readonly {
    eventType: TEvent;
    privateOnly?: boolean;
    scope: "PROJECT" | "ORGANIZATION" | "INSTANCE";
    commands?: readonly string[];
    targets?: readonly string[];
    visiblePaths?: readonly string[];
  }[];
  /**
   * Global ID types the service owns, by permanent wire code from 1000. Every runtime registers
   * them before modules load, so a service in another runtime, such as Audit, encodes their IDs.
   */
  readonly globalIdTypes?: Readonly<Record<string, number>>;
  /** Limits owned and enforced by this service. */
  readonly limits?: readonly import("./limits.js").LimitDeclaration[];
  /** RBAC resources the service owns and the grants they add to built-in roles. */
  readonly rbac?: RbacContribution;
  /** Notification definitions the service triggers; Notifications owns their delivery. */
  readonly notificationDefinitions?: readonly NotificationDefinitionDeclaration<TEvent>[];
  /** Contracts of App capabilities the service calls; Apps enforces them. */
  readonly appCapabilities?: readonly AppCapabilityContractDeclaration[];
  /**
   * Service admin modules: description of the page, navigation, modals and slots. An entry without `remote`
   * is built into the shell (`local:`) and is allowed only for a platform service; a project `admin/<module>/`
   * module is built by `zaytra admin build` into `.zaytra/build/admin/extensions.json`, not here.
   * The `apps` service serves them to the shell via the `adminExtensions` query.
   */
  readonly adminUi?: readonly AdminUiContributionInput[];
}

/** Plain-data form of the App capability contract validated by `@zaytra/app-sdk`. */
export interface AppCapabilityContractDeclaration {
  readonly key: string;
  readonly routingMode?: "single" | "broadcast";
  readonly assignmentMode?: "project" | "resource";
  readonly operations?: readonly string[];
  readonly serving?: {
    readonly SERVICING?: readonly string[];
    readonly CONFIGURATION?: readonly string[];
  };
  readonly failures?: "structured" | "passthrough";
  readonly admission?: {
    readonly closeAction: string;
    readonly reopenAction: string;
    readonly reconcileAction?: string;
  };
}

export interface RbacResourceDeclaration {
  readonly displayName: string;
  readonly description: string;
}

export interface RbacContribution {
  readonly operator?: {
    readonly capabilities: readonly string[];
    readonly roleGrants: Readonly<Record<string, readonly string[]>>;
  };
  /** Resource keys are prefixed by their domain, `org.` or `project.`. */
  readonly resources?: Readonly<Record<string, RbacResourceDeclaration>>;
  /** Grants added to built-in roles, keyed by domain and role name. */
  readonly roleGrants?: Readonly<
    Partial<
      Record<
        "organization" | "project",
        Readonly<
          Record<string, readonly { resource: string; action: "read" | "write" | "admin" }[]>
        >
      >
    >
  >;
}

/**
 * A variable of the notification data contract. The variables of a definition are its whole data:
 * Notifications rejects data with paths the definition does not declare, except under `prefix.*`.
 */
export interface NotificationTemplateVariableDeclaration {
  /**
   * Dotted path in the notification data; `prefix.*` allows any nested path. A child of an `ARRAY`
   * variable repeats the array path, for example `items.title` under `items`.
   */
  readonly path: string;
  /**
   * `DATE` is an ISO-8601 instant with an offset, `URL` an absolute http(s) URL, `EMAIL` an email
   * address, `PHONE` an E.164 number. An `ARRAY` with `children` holds objects of those children.
   */
  readonly type: "STRING" | "NUMBER" | "DATE" | "URL" | "EMAIL" | "PHONE" | "BOOLEAN" | "ARRAY";
  /** An optional variable may be absent or null. */
  readonly required: boolean;
  readonly description: string;
  /**
   * Value of the sample data that preview and test sends render; it must match `type`. A typical
   * value of the type is used when omitted.
   */
  readonly example?: string | number | boolean | readonly unknown[];
  readonly children?: readonly NotificationTemplateVariableDeclaration[];
}

/**
 * A notification the declaring service triggers. Notifications validates the data against
 * `variables`, attaches the `project` envelope from the project identity, renders project templates
 * or the declared defaults and owns delivery.
 */
export interface NotificationDefinitionDeclaration<TEvent extends string = EventType> {
  /** Prefixed by the owning service, for example `iam.auth.login_code`. */
  readonly key: string;
  readonly title: string;
  /** `USER` addresses end users of an application realm, `STAFF` the configured project staff. */
  readonly audience: "USER" | "STAFF";
  /** Optional definitions stay disabled until a project enables them. */
  readonly optional: boolean;
  /**
   * An event type that triggers the definition, or none when the owner enqueues it by action. An
   * internal event type is accepted only from the service that publishes it.
   */
  readonly triggerEventType?: TEvent;
  /** Channels the definition may use; EMAIL and SMS when omitted. */
  readonly channels?: readonly ("EMAIL" | "SMS")[];
  /** Channels used until a project configures the definition; EMAIL when omitted. */
  readonly defaultChannels?: readonly ("EMAIL" | "SMS")[];
  /** Data paths templates may use; the `project` envelope is added by Notifications. */
  readonly variables: readonly NotificationTemplateVariableDeclaration[];
  /** Default Handlebars templates, at least one `en` template per allowed channel. */
  readonly templates: readonly {
    readonly channel: "EMAIL" | "SMS";
    readonly locale: string;
    readonly subject?: string;
    readonly body: string;
    readonly plainText?: string;
  }[];
  readonly retention?: { readonly snapshotDays: number; readonly renderedContentHours: number };
}

let registeredDeclarations: readonly ServiceDeclaration<string>[] | undefined;

/** Bootstrap publishes the loaded declarations before any service module is imported. */
export function setServiceDeclarations(declarations: readonly ServiceDeclaration<string>[]): void {
  registeredDeclarations = Object.freeze([...declarations]);
}

export function getServiceDeclarations(): readonly ServiceDeclaration<string>[] {
  if (!registeredDeclarations) {
    throw new Error("Service declarations are not loaded yet");
  }
  return registeredDeclarations;
}

/** Contributions of every configured service to one registry, in declaration order. */
export function collectContributions<K extends keyof ServiceContributions<string>>(
  key: K,
  declarations: readonly ServiceDeclaration<string>[] = getServiceDeclarations(),
): { service: string; value: NonNullable<ServiceContributions<string>[K]> }[] {
  return declarations.flatMap((declaration) => {
    const value = declaration.contributions?.[key];
    return value === undefined
      ? []
      : [
          {
            service: declaration.service,
            value: value as NonNullable<ServiceContributions<string>[K]>,
          },
        ];
  });
}

/** The generator and runtime enforce the same partition rules for a resolved queue. */
export function validateWorkflowPartition(
  service: string,
  workflow: Extract<WorkflowDeclaration, { execution: "queued" }>,
  queue: QueueDeclaration,
): void {
  if (queue.partitionKeyStrategy === "workflow") {
    if (!workflow.partition) {
      throw new Error(`Workflow ${workflow.name} requires a partition scope`);
    }
    if (
      workflow.partitionDiscriminatorPath !== undefined &&
      workflow.partitionDiscriminatorPath.trim().length === 0
    ) {
      throw new Error(`Workflow ${workflow.name} has an empty partition discriminator path`);
    }
    if (
      workflow.partition === "event" &&
      (workflow.serviceAccess?.scope !== "event" ||
        service !== "events" ||
        workflow.partitionDiscriminatorPath !== "orderingKey")
    ) {
      throw new Error("Missing scope-bound event ordering key");
    }
    if (
      workflow.partition === "global" &&
      (!workflow.name.endsWith("Global") || !workflow.className.endsWith("GlobalWorkflow"))
    ) {
      throw new Error(`Global workflow must have the Global suffix: ${workflow.name}`);
    }
  } else if (workflow.partition !== undefined) {
    const problem =
      `Workflow partition scope is unsupported by queue ${workflow.queue}: ` +
      `${workflow.name} declares partition "${workflow.partition}".`;
    if (queue.partitionKeyStrategy === "explicit") {
      throw new Error(
        `${problem} Remove \`partition\` and pass \`enqueueOptions.queuePartitionKey\` when starting the workflow.`,
      );
    }
    const reason =
      queue.partitionKeyStrategy === "command"
        ? "The queue uses the qualified workflow name as its key."
        : "The queue has no partitions.";
    throw new Error(`${problem} ${reason} Remove \`partition\` and do not pass a queue key.`);
  } else if (workflow.partitionDiscriminatorPath !== undefined) {
    throw new Error(`Workflow partition discriminator is unsupported by queue ${workflow.queue}`);
  }
}

export function validateServiceDeclarations(
  config: Config,
  declarations: readonly ServiceDeclaration<string>[],
): void {
  if (
    declarations.some(
      (d) => d.contributions?.auditContracts?.length || d.contributions?.auditedEvents?.length,
    ) &&
    !declarations.some((d) => d.service === "audit" && d.roles.includes("worker"))
  ) {
    throw new Error("Declared audit contracts require the Audit worker");
  }
  const services = new Map<string, ServiceDeclaration<string>>();
  const queueOwners = new Map<string, string>();
  const operations = new Set<string>();
  for (const declaration of declarations) {
    if (services.has(declaration.service)) {
      throw new Error(`Duplicate declaration: ${declaration.service}`);
    }
    services.set(declaration.service, declaration);
    assertInternalEventContributions(declaration);
    for (const queue of declaration.queues) {
      if (sharedWorkflowQueues.some((sharedQueue) => sharedQueue.name === queue.name)) {
        throw new Error(`Shared queue is owned by bootstrap, not a service: ${queue.name}`);
      }
      const owner = queueOwners.get(queue.name);
      if (owner !== undefined) {
        throw new Error(
          `Duplicate queue ownership: ${queue.name} (${owner}, ${declaration.service})`,
        );
      }
      if (!declaration.groups.includes(queue.group)) {
        throw new Error(`Undeclared group: ${declaration.service}/${queue.group}`);
      }
      for (const [field, value] of Object.entries({
        globalConcurrency: queue.globalConcurrency,
        workerConcurrency: queue.workerConcurrency,
        partitionConcurrency: queue.partitionConcurrency,
        partitionWorkerConcurrency: queue.partitionWorkerConcurrency,
      })) {
        if (value !== undefined && (!Number.isInteger(value) || value < 1)) {
          throw new Error(`Invalid ${field}: ${queue.name}`);
        }
      }
      const partitioned =
        queue.partitionConcurrency !== undefined || queue.partitionWorkerConcurrency !== undefined;
      if (queue.partitionKeyStrategy && !partitioned) {
        throw new Error(`Partition key strategy requires a partitioned queue: ${queue.name}`);
      }
      if (!queue.partitionKeyStrategy && partitioned) {
        throw new Error(`Partitioned queue requires a partition key strategy: ${queue.name}`);
      }
      if (
        queue.workerConcurrency !== undefined &&
        queue.globalConcurrency !== undefined &&
        queue.workerConcurrency > queue.globalConcurrency
      ) {
        throw new Error(`Worker concurrency exceeds global concurrency: ${queue.name}`);
      }
      if (
        queue.partitionConcurrency !== undefined &&
        queue.globalConcurrency !== undefined &&
        queue.partitionConcurrency > queue.globalConcurrency
      ) {
        throw new Error(`Partition concurrency exceeds global concurrency: ${queue.name}`);
      }
      if (
        queue.partitionWorkerConcurrency !== undefined &&
        queue.partitionConcurrency !== undefined &&
        queue.partitionWorkerConcurrency > queue.partitionConcurrency
      ) {
        throw new Error(
          `Partition worker concurrency exceeds partition concurrency: ${queue.name}`,
        );
      }
      if (
        queue.partitionWorkerConcurrency !== undefined &&
        queue.workerConcurrency !== undefined &&
        queue.partitionWorkerConcurrency > queue.workerConcurrency
      ) {
        throw new Error(`Partition worker concurrency exceeds worker concurrency: ${queue.name}`);
      }
      queueOwners.set(queue.name, declaration.service);
    }
    for (const workflow of declaration.workflows) {
      if (operations.has(workflow.name)) {
        throw new Error(`Duplicate workflow: ${workflow.name}`);
      }
      operations.add(workflow.name);
      const admission = workflow.commandAdmission;
      if (
        admission &&
        (workflow.commandRecovery !== "window" ||
          !Number.isSafeInteger(admission.windowMs) ||
          admission.windowMs < 1 ||
          (admission.resource !== "actor" &&
            admission.resource !== "organization" &&
            (typeof admission.resource !== "object" ||
              !admission.resource ||
              !admission.resource.field?.trim())) ||
          (admission.actorPartition !== undefined &&
            (!admission.actorPartition.trim() ||
              admission.resource !== "actor" ||
              workflow.execution !== "queued")) ||
          (admission.clientKeyNamespace !== undefined && !admission.clientKeyNamespace.trim()))
      ) {
        throw Error("Invalid command admission: " + workflow.name);
      }
      const access = workflow.serviceAccess;
      if (
        (workflow.authorization !== undefined &&
          workflow.authorization !== "account" &&
          workflow.authorization !== "tenant" &&
          workflow.authorization !== "operator") ||
        (workflow.authorization === "operator" &&
          (declaration.service !== "iam" ||
            workflow.name !== "iam.operatorCommand" ||
            access !== undefined ||
            workflow.policies.length > 0)) ||
        (workflow.authorization === "account" && workflow.policies.length > 0) ||
        (access &&
          ((access.effect !== undefined &&
            (access.effect !== true ||
              access.callers === "registered" ||
              access.callers.length !== 1 ||
              access.callers[0] !== declaration.service ||
              (access.scope !== "organization" && access.scope !== "project"))) ||
            (workflow.authorization === "account" && access.scope !== "instance") ||
            (workflow.authorization === "tenant" && access.scope === "instance") ||
            (!(declaration.service === "events" && access.scope === "event") &&
              !["instance", "organization", "project"].includes(access.scope)) ||
            (access.callers !== "registered" &&
              (!Array.isArray(access.callers) ||
                !access.callers.length ||
                access.callers.some((name) => typeof name !== "string" || !name.trim()))) ||
            workflow.policies.length > 0))
      ) {
        throw new Error("Invalid workflow access declaration: " + workflow.name);
      }
      if (workflow.execution === "direct") {
        if (
          workflow.queue !== undefined ||
          workflow.group !== "api" ||
          !declaration.roles.includes("api")
        ) {
          throw new Error(`Invalid direct workflow: ${workflow.name}`);
        }
        continue;
      }
      if (workflow.execution !== "queued") {
        throw new Error(`Missing execution mode in ${declaration.service}`);
      }
      const queue = resolveWorkflowQueue(declaration, workflow.queue);
      if (!declaration.groups.includes(workflow.group) || queue.group !== workflow.group) {
        throw new Error(`Missing queue for ${workflow.name}`);
      }
      validateWorkflowPartition(declaration.service, workflow, queue);
    }
  }
  const workflows = new Map(
    declarations.flatMap((declaration) =>
      declaration.workflows.map((workflow) => [workflow.name, { declaration, workflow }] as const),
    ),
  );
  for (const { declaration, workflow } of workflows.values()) {
    const queue =
      workflow.execution === "queued"
        ? resolveWorkflowQueue(declaration, workflow.queue)
        : undefined;
    const visit = (name: string, path: string[]): void => {
      if (path.includes(name)) {
        throw new Error(`Workflow wait cycle: ${[...path, name].join(" -> ")}`);
      }
      const child = workflows.get(name)?.workflow;
      if (!child) {
        throw new Error(`Unknown workflow dependency ${name}`);
      }
      if (
        queue &&
        child.execution === "queued" &&
        child.queue === workflow.queue &&
        !["command", "workflow"].includes(queue.partitionKeyStrategy ?? "")
      ) {
        throw new Error(`Workflow wait shares queue: ${workflow.name} -> ${name}`);
      }
      for (const next of child.waitsFor ?? []) {
        visit(next, [...path, name]);
      }
    };
    for (const child of workflow.waitsFor ?? []) {
      visit(child, [workflow.name]);
    }
  }
  for (const [runtimeName, runtime] of Object.entries(config.runtimes)) {
    for (const service of runtime.services) {
      const declaration = services.get(service);
      if (!declaration) {
        throw new Error(`Service ${service} has no declaration`);
      }
      for (const role of runtime.roles) {
        if (!declaration.roles.includes(role)) {
          throw new Error(`Unsupported role ${service}/${role}`);
        }
      }
    }
    for (const group of runtime.worker_groups ?? []) {
      if (!runtime.services.some((service) => services.get(service)?.groups.includes(group))) {
        throw new Error(`Unknown worker group ${group} in ${runtimeName}`);
      }
    }
  }
  for (const declaration of declarations) {
    if (!config.services[declaration.service]) {
      continue;
    }
    for (const group of new Set(
      declaration.workflows.filter((w) => w.execution === "queued").map((w) => w.group),
    )) {
      const owners = Object.values(config.runtimes).filter((runtime) =>
        runtimeSelectsWorkerGroup(runtime, declaration.service, group),
      );
      if (owners.length !== 1) {
        throw new Error(`Worker group ${declaration.service}/${group} requires exactly one owner`);
      }
    }
  }
  // Queue-owned shared queues require one homogeneous runtime. Workflow-routed
  // shared queues may be consumed by several runtimes because DBOS claims rows
  // only for the workflow's target application.
  for (const sharedQueue of sharedWorkflowQueues) {
    const queue: QueueDeclaration = sharedQueue;
    const owners = new Set<string>();
    for (const declaration of declarations) {
      if (!config.services[declaration.service]) {
        continue;
      }
      for (const workflow of declaration.workflows) {
        if (workflow.queue !== sharedQueue.name) {
          continue;
        }
        for (const [name, runtime] of Object.entries(config.runtimes)) {
          if (runtimeSelectsWorkerGroup(runtime, declaration.service, workflow.group)) {
            owners.add(name);
          }
        }
      }
    }
    if (queue.applicationStrategy !== "workflow" && owners.size > 1) {
      throw new Error(
        `Shared queue ${sharedQueue.name} must have one runtime owner containing all assigned groups`,
      );
    }
  }
}

/** Internal platform events may appear only in the contributions of the service publishing them. */
function assertInternalEventContributions(declaration: ServiceDeclaration<string>): void {
  const contributions = declaration.contributions;
  const keys = new Set<string>();
  for (const entry of contributions?.limits ?? []) {
    const d = limitSchema.parse(entry);
    if (!d.key.startsWith(declaration.service + ".") || keys.has(d.key)) {
      throw Error("Invalid limit declaration " + d.key);
    }
    keys.add(d.key);
  }
  const instances = new Set(contributions?.instanceEvents ?? []);
  for (const name of instances) {
    if (
      name === "auditFactRecorded" ||
      platformEventOwner(name)?.service !== declaration.service ||
      contributions?.auditedEvents?.includes(name)
    ) {
      throw Error("Invalid instance event owner or scope");
    }
  }
  for (const item of contributions?.auditContracts ?? []) {
    const owner = platformEventOwner(item.eventType);
    if (
      item.eventType === "auditFactRecorded" ||
      (owner &&
        (owner.service !== declaration.service ||
          instances.has(item.eventType) !== (item.scope === "INSTANCE"))) ||
      (item.scope === "INSTANCE" &&
        (!item.targets?.length || !item.commands?.length || !item.visiblePaths))
    ) {
      throw new Error("Invalid audit ownership or instance contract");
    }
  }
  const eventTypes: string[] = [
    ...(contributions?.auditedEvents ?? []),
    ...(contributions?.auditContracts ?? []).map((item) => item.eventType),
    ...(contributions?.notificationDefinitions ?? []).flatMap((definition) =>
      definition.triggerEventType ? [definition.triggerEventType] : [],
    ),
  ];
  for (const eventType of eventTypes) {
    const owner = platformEventOwner(eventType);
    if (owner?.internal && owner.service !== declaration.service) {
      throw new Error(
        `Service ${declaration.service} cannot depend on internal event ${eventType} of ${owner.service}`,
      );
    }
  }
}
