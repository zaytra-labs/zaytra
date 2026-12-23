import {
  assertWorkflowInputScope,
  normalizeWorkflowExecutionContext,
  workflowAccessAllowed,
} from "../core/executionContext.js";
import { acceptWindow, windowResponse, withWindowLock } from "./CommandWindow.js";
import { isolateObserver } from "../lifecycle/ExecutionObservers.js";
import { workflowStepNames } from "../lifecycle/WorkflowDefinitions.js";
import { signWorkflowAdmission } from "../workflow/admission.js";
/**
 * @file Workflow Registry
 * @description Central registry for workflow instances with DBOS execution
 */

import { Inject, Injectable, Logger, type OnModuleDestroy } from "@nestjs/common";
import {
  DBOS,
  DBOSClient,
  type QueueControlState,
  type ConfiguredInstance,
} from "@dbos-inc/dbos-sdk";
import { Pool } from "pg";
import type {
  WorkflowDuplicationPolicy,
  WorkflowHandle,
  WorkflowExecutionContext,
  WorkflowQueueEnqueueOptions,
  WorkflowStartOptions,
  WorkflowModuleConfig,
} from "../core/types.js";
import type { WorkflowDescriptor, WorkflowRegistrar } from "../workflow/BaseWorkflow.js";
import type { QueueDeclaration, WorkflowPartitionScope } from "@zaytra/service-config";
import {
  buildIdempotencyKey,
  DEFAULT_MAX_RESTART_GENERATIONS,
  hashContent,
  IdempotencyConflictError,
  restartGenerationWorkflowId,
  WorkflowRestartBudgetExhaustedError,
  type IdempotencyContext,
} from "../idempotency/index.js";
import { WORKFLOW_CONFIG } from "./tokens.js";
import { awaitAcceptedWorkflowResult } from "./WorkflowResultUnavailableError.js";
import { IntegrationAdmission } from "./IntegrationAdmission.js";
import { ScheduledTaskRuns } from "../schedule/ScheduledTaskRuns.js";
import {
  AGGREGATE_MUTATIONS_QUEUE,
  PROJECTION_UPDATES_QUEUE,
  projectionQueuePartitionKey,
  aggregateQueuePartitionKey,
  sharedWorkflowQueues,
} from "@zaytra/service-config";

interface DBOSStartWorkflowParams {
  workflowID: string;
  queueName?: string;
  timeoutMS?: number | null;
  enqueueOptions?: WorkflowQueueEnqueueOptions;
  duplicationPolicy?: WorkflowDuplicationPolicy;
  workflowAttributes?: Record<string, unknown>;
}

const isWorkflowDescriptor = (value: unknown): value is WorkflowDescriptor => {
  if (!value || typeof value !== "object") {
    return false;
  }
  return "instance" in value && "metadata" in value;
};

@Injectable()
export class WorkflowRegistry implements WorkflowRegistrar, OnModuleDestroy {
  private readonly logger = new Logger(WorkflowRegistry.name);
  get instanceId(): string {
    return this.config.instanceId;
  }

  private readonly workflows = new Map<string, WorkflowDescriptor>();
  private readonly client: Promise<DBOSClient>;
  private readonly queueClient: Promise<DBOSClient>;
  /** Internal queue management by trusted infrastructure code. */
  async pauseQueue(name: string): Promise<QueueControlState> {
    return (await this.client).pauseQueue(name);
  }

  async wakeQueue(name: string): Promise<QueueControlState> {
    return (await this.client).wakeQueue(name);
  }

  async getQueueControlState(name: string): Promise<QueueControlState> {
    return (await this.client).getQueueControlState(name);
  }

  async getQueueControlStates(names: readonly string[]): Promise<QueueControlState[]> {
    return (await this.client).getQueueControlStates(names);
  }

  /**
   * Returns whether any selected queue still has durable work that may run now or later.
   * The application filter is derived from the signed runtime routes so an API/scheduler
   * runtime can observe work owned by its worker runtimes without scanning unrelated apps.
   */
  async hasActiveQueueWork(names: readonly string[]): Promise<boolean> {
    if (names.length === 0) {
      return false;
    }
    const selected = new Set(names);
    const applications = new Set<string>();
    for (const routes of Object.values(this.config.workflowQueueApplications)) {
      for (const [queue, application] of Object.entries(routes)) {
        if (selected.has(queue)) {
          applications.add(application);
        }
      }
    }
    const client = await this.client;
    return client.hasActiveQueueWork(
      [...selected],
      applications.size > 0 ? [...applications] : undefined,
    );
  }

  private readonly lockDatabase: Pool;
  readonly integrationAdmission: IntegrationAdmission;
  private scheduledTaskRuns?: ScheduledTaskRuns;

  /** Scheduled task buckets; use a direct connection to the workflows system database. */
  get scheduledTasks(): ScheduledTaskRuns {
    return (this.scheduledTaskRuns ??= new ScheduledTaskRuns(this.lockDatabase));
  }

  constructor(@Inject(WORKFLOW_CONFIG) private readonly config: WorkflowModuleConfig) {
    const systemDatabaseUrl = config.dbosPooledDatabaseUrl ?? config.dbosDatabaseUrl;
    this.client = DBOSClient.create({
      systemDatabaseUrl,
      systemDatabaseSchemaName: config.schema,
      systemDatabasePoolSize: config.clientDatabasePoolSize,
      systemDatabasePollingConcurrency: config.clientDatabasePollingConcurrency,
      applicationName: config.name,
    });
    // Queue infrastructure is registered independently of the current runtime.
    // An omitted applicationName therefore persists an unclaimed shared queue
    // that is visible to every workflow-specific consumer application.
    this.queueClient = DBOSClient.create({
      systemDatabaseUrl,
      systemDatabaseSchemaName: config.schema,
      systemDatabasePoolSize: config.clientDatabasePoolSize,
      systemDatabasePollingConcurrency: config.clientDatabasePollingConcurrency,
    });
    for (const service of config.declarations) {
      for (const declaration of service.workflows) {
        this.workflows.set(declaration.name, {
          instance: undefined,
          metadata: {
            name: declaration.name.split(".").slice(1).join("."),
            idempotencyStrategy: declaration.idempotencyStrategy,
          },
          declaration,
        });
      }
    }
    this.lockDatabase = new Pool({
      connectionString: config.dbosDatabaseUrl,
      max: config.advisoryLockPoolSize,
      application_name: "zaytra-workflow-locks",
    });
    this.integrationAdmission = new IntegrationAdmission(
      this.lockDatabase,
      config.schema,
      config.integrationAdmission?.maxConcurrentMutations,
    );
    this.lockDatabase.on("error", (error: Error) => {
      this.logger.error({ error }, "PostgreSQL workflow lock pool connection failed");
    });
  }

  async initializeQueues(): Promise<void> {
    for (const service of this.config.declarations) {
      for (const workflow of service.workflows) {
        if (
          (workflow.execution === "direct"
            ? this.config.apiServices.includes(service.service) ||
              (this.config.worker &&
                Object.entries(this.config.workflowQueueApplications[workflow.name] ?? {}).some(
                  ([queue, application]) =>
                    application === this.config.name && this.config.listenQueues.includes(queue),
                ))
            : this.config.worker &&
              this.config.listenQueues.includes(workflow.queue) &&
              this.config.workflowQueueApplications[workflow.name]?.[workflow.queue] ===
                this.config.name) &&
          !this.workflows.get(workflow.name)?.instance
        ) {
          throw new Error(`Assigned workflow executor was not registered: ${workflow.name}`);
        }
      }
    }
    const client = await this.queueClient;
    for (const queue of this.config.queues ?? []) {
      const { name, onConflict = "always_update", ...options } = queue;
      const persisted = await client.registerQueue(name, {
        ...options,
        onConflict,
      });
      if (
        (await persisted.getGlobalConcurrency()) !== options.globalConcurrency ||
        (await persisted.getWorkerConcurrency()) !== options.workerConcurrency ||
        (await persisted.getPartitionConcurrency()) !== options.partitionConcurrency ||
        (await persisted.getPartitionWorkerConcurrency()) !== options.partitionWorkerConcurrency ||
        (await persisted.getMinPollingIntervalMs()) !== options.minPollingIntervalMs
      ) {
        throw new Error(`Persisted queue configuration differs from declaration: ${name}`);
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    await (await this.client).destroy();
    await (await this.queueClient).destroy();
    await this.lockDatabase.end();
  }

  /**
   * Register workflow with metadata.
   * Called automatically by BaseWorkflow during onModuleInit.
   */
  register(qualifiedName: string, descriptor: WorkflowDescriptor): void;
  /**
   * Legacy registration API (instance only).
   * @deprecated Register a descriptor with metadata instead.
   */
  register(qualifiedName: string, workflow: unknown): void;
  register(qualifiedName: string, descriptorOrWorkflow: WorkflowDescriptor | unknown): void {
    if (!this.workflows.get(qualifiedName)?.declaration) {
      throw new Error(`Workflow "${qualifiedName}" has no command declaration`);
    }
    if (this.workflows.get(qualifiedName)?.instance) {
      throw new Error(`Workflow "${qualifiedName}" already registered`);
    }

    const descriptor = isWorkflowDescriptor(descriptorOrWorkflow)
      ? descriptorOrWorkflow
      : {
          instance: descriptorOrWorkflow,
          metadata: {
            name: qualifiedName.includes(".")
              ? qualifiedName.split(".").slice(1).join(".")
              : qualifiedName,
          },
        };

    this.workflows.set(qualifiedName, {
      ...descriptor,
      declaration: this.workflows.get(qualifiedName)?.declaration,
    });
    const definition = Object.freeze({
      service: this.config.declarations.find((entry) =>
        entry.workflows.some((workflow) => workflow.name === qualifiedName),
      )!.service,
      workflow: qualifiedName,
      steps: Object.freeze(workflowStepNames(descriptor.instance)),
    });
    for (const observer of new Set(this.config.extensions?.observers ?? [])) {
      isolateObserver(() => observer.onDefinition?.(definition));
    }
    this.logger.debug(`Registered workflow: ${qualifiedName}`);
  }

  /**
   * Deregister workflow (for graceful shutdown).
   */
  deregister(qualifiedName: string): void {
    this.workflows.delete(qualifiedName);
  }

  /**
   * Get workflow descriptor by qualified name.
   * Throws if workflow not found.
   */
  getDescriptor(qualifiedName: string): WorkflowDescriptor {
    const descriptor = this.workflows.get(qualifiedName);
    if (!descriptor) {
      throw new Error(
        `Workflow "${qualifiedName}" not found. Available: ${this.list().join(", ")}`,
      );
    }
    return descriptor;
  }

  /**
   * Get workflow instance by name (legacy API, for backward compatibility).
   * @deprecated Use getDescriptor() for new code.
   */
  get<T>(name: string): T {
    return this.getDescriptor(name).instance as T;
  }

  /**
   * Check if workflow is registered.
   */
  has(qualifiedName: string): boolean {
    return this.workflows.has(qualifiedName);
  }

  /**
   * Get list of registered workflow names.
   */
  list(): string[] {
    return Array.from(this.workflows.keys());
  }

  /**
   * Start workflow with idempotency context.
   * Returns a handle to track workflow status and get result.
   *
   * IMPORTANT: All workflows use a standard `run(params)` entry point method.
   * The @Workflow decorator wraps the method with DBOS.workflow() which
   * expects this convention.
   */
  async start<TParams, TResult>(
    qualifiedName: string,
    params: TParams,
    idempotencyCtx: IdempotencyContext,
    options?: WorkflowStartOptions,
    context?: WorkflowExecutionContext,
    authorizeNew?: () => Promise<void>,
  ): Promise<WorkflowHandle<TResult>> {
    if (context?.commandId !== undefined || context?.requestHash !== undefined) {
      throw new Error("Command identity belongs to the workflow registry");
    }
    const descriptor = this.getDescriptor(qualifiedName);
    const declaration = descriptor.declaration;
    const service = this.config.declarations.find((d) =>
      d.workflows.some((w) => w.name === qualifiedName),
    );
    if (!declaration || !service || !this.config.apiServices.includes(service.service)) {
      throw new Error(`Only API owner may accept ${qualifiedName}`);
    }
    if (
      (idempotencyCtx.source === "time-window" ||
        (idempotencyCtx.source === "client" && declaration.commandRecovery === "window")) &&
      options?.workflowId !== undefined
    ) {
      throw new IdempotencyConflictError();
    }
    if (!context) {
      throw new Error("Missing verified workflow caller and scope");
    }
    const execution = normalizeWorkflowExecutionContext(context, this.instanceId);
    if (!workflowAccessAllowed(declaration, execution, this.config.declarations)) {
      throw new Error("Workflow caller is not allowed for this operation and scope");
    }
    assertWorkflowInputScope(params, execution, declaration);
    const { scope, authorization, callerService } = execution;
    const tenant =
      scope.kind === "organization" ? scope : { organizationId: undefined, projectId: undefined };
    if (
      idempotencyCtx.organizationId !== undefined &&
      idempotencyCtx.organizationId !== tenant.organizationId
    ) {
      throw new IdempotencyConflictError();
    }
    if (idempotencyCtx.source !== "workflow") {
      const { actorId, instanceId, projectId } = idempotencyCtx;
      if (
        (idempotencyCtx.callerService !== undefined &&
          idempotencyCtx.callerService !== callerService) ||
        (instanceId !== undefined && instanceId !== scope.instanceId) ||
        (actorId !== undefined && actorId !== authorization?.subject) ||
        (projectId !== undefined && projectId !== tenant.projectId)
      ) {
        throw new IdempotencyConflictError();
      }
      const identity = {
        callerService,
        instanceId: scope.instanceId,
        projectId: tenant.projectId,
        actorId: authorization?.subject,
      };
      idempotencyCtx = { ...idempotencyCtx, ...identity, organizationId: tenant.organizationId };
    }
    if (declaration.commandRecovery === "window" && !authorization) {
      if (
        callerService !== service.service ||
        idempotencyCtx.source !== "content" ||
        !params ||
        typeof params !== "object" ||
        !("recovery" in params)
      ) {
        throw new IdempotencyConflictError();
      }
      const evidence = await this.acceptedCommand(
        qualifiedName,
        idempotencyCtx.resourceId,
        service.service,
      );
      const { resourceId, instanceId, execution: original, ...binding } = evidence;
      if (
        instanceId !== scope.instanceId ||
        resourceId !== tenant.organizationId ||
        binding.organizationId !== tenant.organizationId ||
        binding.projectId !== tenant.projectId ||
        hashContent(params.recovery) !== hashContent(binding) ||
        !("publicationContext" in params) ||
        hashContent(params.publicationContext) !== hashContent(original)
      ) {
        throw new IdempotencyConflictError();
      }
    }
    const queueName = options?.queueName ?? declaration.queue;
    const direct = declaration.execution === "direct" && queueName === undefined;
    if (direct) {
      if (
        options?.partition !== undefined ||
        options?.enqueueOptions !== undefined ||
        options?.duplicationPolicy !== undefined
      ) {
        throw new Error(`Direct workflow ${qualifiedName} does not accept queue options`);
      }
      if (!descriptor.instance) {
        throw new Error(`Direct workflow executor was not registered: ${qualifiedName}`);
      }
      if (this.config.workflowApplications[qualifiedName] !== this.config.name) {
        throw new Error(`Direct workflow ${qualifiedName} belongs to another runtime`);
      }
    } else {
      if (
        declaration.execution === "queued" &&
        options?.queueName !== undefined &&
        options.queueName !== declaration.queue
      ) {
        throw new Error(`Queue override forbidden for ${qualifiedName}: ${options.queueName}`);
      }
      const queue: QueueDeclaration | undefined =
        sharedWorkflowQueues.find((q) => q.name === queueName) ??
        this.config.declarations.flatMap((s) => s.queues).find((q) => q.name === queueName);
      if (!queue) {
        throw new Error(`Unknown workflow queue: ${queueName}`);
      }
      if (declaration.execution === "queued" && options?.partition !== undefined) {
        throw new Error(`Partition override forbidden for ${qualifiedName}`);
      }
      if (queue.partitionKeyStrategy !== "workflow" && options?.partition !== undefined) {
        throw new Error(
          `Workflow ${qualifiedName} does not accept a partition scope for ${queue.name}`,
        );
      }
      if (!this.config.workflowQueueApplications[qualifiedName]?.[queue.name]) {
        throw new Error(
          `Workflow ${qualifiedName} has no execution runtime for queue ${queue.name}`,
        );
      }
      // A runtime override must not introduce a wait cycle through a fixed child queue.
      const visited = new Set<string>();
      const checkWaits = (name: string): void => {
        if (visited.has(name)) {
          return;
        }
        visited.add(name);
        const child = this.getDescriptor(name).declaration!;
        if (
          child.queue === queue.name &&
          !["command", "workflow"].includes(queue.partitionKeyStrategy ?? "")
        ) {
          throw new Error(`Workflow wait shares queue: ${qualifiedName} -> ${name}`);
        }
        for (const next of child.waitsFor ?? []) {
          checkWaits(next);
        }
      };
      for (const child of declaration.waitsFor ?? []) {
        checkWaits(child);
      }
      const requestedPartitionKey = options?.enqueueOptions?.queuePartitionKey;
      if (
        ["command", "workflow"].includes(queue.partitionKeyStrategy ?? "") &&
        requestedPartitionKey !== undefined
      ) {
        throw new Error(
          `Workflow ${qualifiedName} derives its queue partition key from its declaration`,
        );
      }
      let partitionKey = requestedPartitionKey;
      if (queue.partitionKeyStrategy === "command") {
        partitionKey = qualifiedName;
      } else if (queue.partitionKeyStrategy === "workflow") {
        partitionKey = workflowQueuePartitionKey(
          qualifiedName,
          declaration.execution === "direct" ? options?.partition : declaration.partition,
          tenant,
          declaration.execution === "queued" && declaration.partitionDiscriminatorPath
            ? workflowPartitionDiscriminator(params, declaration.partitionDiscriminatorPath)
            : undefined,
        );
      }
      const partitioned =
        queue.partitionConcurrency !== undefined || queue.partitionWorkerConcurrency !== undefined;
      if (partitioned && (typeof partitionKey !== "string" || !partitionKey.trim())) {
        throw new Error(`Workflow ${qualifiedName} requires a queue partition key`);
      }
      if (!partitioned && partitionKey !== undefined) {
        throw new Error(`Workflow ${qualifiedName} does not use a partitioned queue`);
      }
      if (queue.name === AGGREGATE_MUTATIONS_QUEUE) {
        partitionKey = aggregateQueuePartitionKey(service.service, partitionKey!);
      }
      if (queue.name === PROJECTION_UPDATES_QUEUE) {
        partitionKey = projectionQueuePartitionKey(service.service, partitionKey!);
      }
      options = {
        ...options,
        queueName: queue.name,
        ...(partitionKey !== undefined
          ? { enqueueOptions: { ...options?.enqueueOptions, queuePartitionKey: partitionKey } }
          : {}),
      };
    }
    const client = await this.client;

    const semanticInput =
      (idempotencyCtx.source === "content" || idempotencyCtx.source === "time-window") &&
      idempotencyCtx.content !== undefined
        ? idempotencyCtx.content
        : params;
    const recoverable = declaration.commandRecovery === "window";
    const namespace = declaration.commandAdmission?.clientKeyNamespace;
    if (recoverable && authorization) {
      const valid =
        idempotencyCtx.source === "client"
          ? !!namespace &&
            idempotencyCtx.apiKeyId === namespace &&
            !!idempotencyCtx.clientKey.trim() &&
            idempotencyCtx.clientKey === idempotencyCtx.clientKey.trim() &&
            idempotencyCtx.clientKey.length <= 200
          : idempotencyCtx.source === "time-window" &&
            qualifiedName === service.service + "." + idempotencyCtx.operation;
      if (!valid) {
        throw new Error("Workflow command identity mismatch");
      }
    }
    // A grant, session or admission time may change on retry. Only the original binding executes.
    let requestPayload: unknown = semanticInput;
    if (idempotencyCtx.source === "client") {
      requestPayload = recoverable ? undefined : (idempotencyCtx.requestHash ?? semanticInput);
    }
    const requestHash = hashContent({
      ...(recoverable ? { arguments: commandArguments(params) } : {}),
      operation: qualifiedName,
      ...commandPrincipal(execution),
      payload: requestPayload,
    });
    const accept = async (
      commandWorkflowID: string,
      original: unknown = execution,
      admitOccurrence?: () => Promise<void>,
    ): Promise<WorkflowHandle<TResult>> => {
      const accepted = normalizeWorkflowExecutionContext(
        original as WorkflowExecutionContext,
        this.instanceId,
      );
      if (
        accepted.commandId ||
        hashContent(commandPrincipal(accepted)) !== hashContent(commandPrincipal(execution))
      ) {
        throw new IdempotencyConflictError();
      }
      const context = declaration.commandRecovery
        ? Object.freeze({ ...accepted, commandId: commandWorkflowID, requestHash })
        : accepted;
      const requestTimestamp =
        idempotencyCtx.source === "time-window" ? idempotencyCtx.requestTimestamp : undefined;
      const restartFailed =
        (idempotencyCtx.source === "content" || idempotencyCtx.source === "time-window") &&
        idempotencyCtx.onFailed === "restart";
      const maxGenerations = restartFailed
        ? (this.config.maxRestartGenerations ?? DEFAULT_MAX_RESTART_GENERATIONS)
        : 1;
      // Each attempt generation of a failed command has its own ID; the first one that is free or
      // has not failed is the current attempt. The request hash is checked for every generation.
      let workflowID = commandWorkflowID;
      // DBOS records the start of a direct child in the parent. A recovering parent must take the
      // same path although the child already exists, or its next step does not match the record.
      const recordedChild = direct && DBOS.isInWorkflow();
      let joinsExisting = false;
      for (let generation = 1; ; generation++) {
        workflowID = restartGenerationWorkflowId(commandWorkflowID, generation);
        const existing = await client.retrieveWorkflow(workflowID).getStatus();
        if (!existing) {
          break;
        }
        assertMatchingRequestHash(existing.attributes, requestHash);
        if (!restartFailed || !RESTARTABLE_WORKFLOW_STATUSES.has(existing.status)) {
          if (!recordedChild) {
            return this.retrieve<TResult>(workflowID);
          }
          joinsExisting = true;
          break;
        }
        if (generation >= maxGenerations) {
          throw new WorkflowRestartBudgetExhaustedError(commandWorkflowID, maxGenerations);
        }
        this.logger.warn(
          { workflowId: workflowID, status: existing.status, nextGeneration: generation + 1 },
          `Restarting failed workflow ${qualifiedName}`,
        );
      }
      // Scope and request hash were already compared for an existing run.
      // Only a new occurrence needs a live admission decision.
      if (!joinsExisting) {
        await admitOccurrence?.();
      }
      const startParams = mapWorkflowStartOptions(workflowID, {
        ...options,
        ...(requestHash || requestTimestamp !== undefined
          ? {
              attributes: {
                ...options?.attributes,
                ...(requestHash ? { zaytraRequestHash: requestHash } : {}),
                ...(requestTimestamp !== undefined
                  ? { zaytraRequestTimestamp: requestTimestamp }
                  : {}),
              },
            }
          : {}),
      });

      const applicationName = direct
        ? this.config.workflowApplications[qualifiedName]
        : this.config.workflowQueueApplications[qualifiedName]?.[queueName!];
      if (!applicationName) {
        throw new Error(`Workflow ${qualifiedName} has no execution application`);
      }
      const proof = signWorkflowAdmission(
        this.config.admissionSecret,
        workflowID,
        qualifiedName,
        this.config.executionVersion,
        [params, context],
        { applicationName, ...(queueName !== undefined ? { queueName } : {}) },
      );
      const attributes = {
        ...startParams.workflowAttributes,
        zaytraOperation: qualifiedName,
        zaytraSourceService: callerService,
        zaytraInstanceId: scope.instanceId,
        zaytraScope: scope.kind,
        zaytraOrganizationId: tenant.organizationId,
        zaytraProjectId: tenant.projectId,
        zaytraAuthorization: authorization?.kind,
        zaytraSubject: authorization?.subject,
      };
      // The permit and the DBOS child live in the same system database, even
      // when the broker crosses runtimes. A cancelled dispatcher cannot race a late enqueue.
      const dispatcher = options?.attributes?.zaytraIntegrationDispatcher;
      type Child = (
        input: TParams,
        context: WorkflowExecutionContext | undefined,
        proof: string,
      ) => Promise<TResult>;
      const enqueue = (settings: Parameters<typeof client.enqueue>[0]) => {
        if (typeof dispatcher !== "string") {
          return client.enqueue<Child>(settings, params, context, proof);
        }
        if (
          queueName !== AGGREGATE_MUTATIONS_QUEUE ||
          callerService !== service.service ||
          authorization
        ) {
          throw new IdempotencyConflictError();
        }
        return this.integrationAdmission.enqueue(dispatcher, workflowID, (db) =>
          client.enqueueInTransaction<Child>(db, settings, params, context, proof),
        );
      };
      // A direct start cannot run inside a DBOS step. Use the API owner's internal recovery queue
      // there: the enclosing step checkpoints admission failures as well as successful acceptance,
      // and a retry joins the same workflowID without consuming child function IDs in the parent.
      // The signed route stays direct; the workflow decorator already accepts internal recovery.
      const handle =
        direct && !DBOS.isInStep()
          ? await DBOS.startWorkflow(
              descriptor.instance as ConfiguredInstance & {
                run(
                  input: TParams,
                  context: WorkflowExecutionContext | undefined,
                  proof: string,
                ): Promise<TResult>;
              },
              {
                workflowID,
                timeoutMS: startParams.timeoutMS,
                workflowAttributes: attributes,
              },
            ).run(params, context, proof)
          : await enqueue({
              workflowID,
              workflowName: "run",
              workflowClassName: declaration.className,
              workflowConfigName: declaration.configName ?? declaration.className,
              queueName: direct ? "_dbos_internal_queue" : queueName!,
              applicationName,
              appVersion:
                this.config.workflowApplicationVersions?.[applicationName] ??
                this.config.executionVersion,
              ...(startParams.timeoutMS != null
                ? { workflowTimeoutMS: startParams.timeoutMS }
                : {}),
              ...startParams.enqueueOptions,
              duplicationPolicy: startParams.duplicationPolicy,
              attributes,
            });

      // "return-existing" may hand back another caller's workflow, whose input differs by design.
      const attached =
        startParams.duplicationPolicy === "return-existing" && handle.workflowID !== workflowID;
      if (attached) {
        const status = await handle.getStatus();
        if (!status || !sameWorkflowPrincipal(status.attributes, attributes)) {
          throw new IdempotencyConflictError();
        }
      } else {
        const status = await handle.getStatus();
        // No row means the accepted workflow already finished and retention removed it; there is
        // nothing left to compare. A conflicting row is still rejected while it exists.
        if (status) {
          assertMatchingRequestHash(status.attributes, requestHash);
        }
      }

      const acceptedId = handle.workflowID ?? workflowID;
      return {
        workflowId: acceptedId,
        getResult: () =>
          awaitAcceptedWorkflowResult(acceptedId, () => handle.getResult({ failIfMissing: true })),
        getStatus: () => handle.getStatus(),
      };
    };
    if (recoverable && idempotencyCtx.source === "client" && authorization) {
      const operation = qualifiedName.slice(service.service.length + 1);
      return acceptWindow(
        this.lockDatabase,
        this.config.name ?? "default",
        qualifiedName,
        {
          ...idempotencyCtx,
          resourceId: tenant.organizationId ?? authorization.subject,
          operation,
        },
        requestHash,
        callerService,
        execution,
        accept,
        undefined,
        authorizeNew,
      );
    }
    if (idempotencyCtx.source === "time-window") {
      return acceptWindow(
        this.lockDatabase,
        this.config.name ?? "default",
        qualifiedName,
        idempotencyCtx,
        requestHash,
        callerService,
        execution,
        accept,
        undefined,
        authorizeNew,
      );
    }
    return accept(
      options?.workflowId ?? buildIdempotencyKey(qualifiedName, idempotencyCtx),
      execution,
      authorizeNew,
    );
  }

  /** Owner-side recovery only. No enqueue, no window selection, no client-provided arguments. */
  async acceptedCommand(
    workflow: string,
    commandId: string,
    source: string,
    confirmReservation?: (binding: {
      instanceId: string;
      organizationId?: string;
      projectId?: string;
      actorId: string;
      resourceId: string;
      commandId: string;
      inputHash: string;
    }) => Promise<boolean>,
  ) {
    const declaration = this.getDescriptor(workflow).declaration;
    if (
      declaration?.commandRecovery !== "window" ||
      !this.config.apiServices.includes(source) ||
      !workflow.startsWith(source + ".")
    ) {
      throw new IdempotencyConflictError();
    }
    const { rows } = await this.lockDatabase.query<{
      semantic_key: string;
      request_hash: string;
      scope: WorkflowExecutionContext;
      state: string;
    }>(
      `SELECT semantic_key,request_hash,scope,state FROM workflow_runtime.command_window
       WHERE application=$1 AND command_id=$2 AND source_service=$3`,
      [this.config.name ?? "default", commandId, source],
    );
    const row = rows[0];
    if (
      !row ||
      row.scope?.scope?.instanceId !== this.instanceId ||
      row.scope.callerService !== source ||
      !row.scope.authorization
    ) {
      throw new IdempotencyConflictError();
    }
    const original = normalizeWorkflowExecutionContext(row.scope, this.instanceId);
    const [operation, caller, instanceId, organizationId, projectId, actorId, resourceId, action] =
      JSON.parse(row.semantic_key);
    const target = original.scope.kind === "organization" ? original.scope : undefined;
    if (
      operation !== workflow ||
      operation !== source + "." + action ||
      original.commandId !== undefined ||
      caller !== source ||
      instanceId !== this.instanceId ||
      organizationId !== (target?.organizationId ?? null) ||
      projectId !== (target?.projectId ?? null) ||
      actorId !== original.authorization?.subject ||
      typeof resourceId !== "string" ||
      !resourceId ||
      !workflowAccessAllowed(declaration, original, this.config.declarations)
    ) {
      throw new IdempotencyConflictError();
    }
    const binding = {
      instanceId: this.instanceId,
      ...(target ? { organizationId: target.organizationId } : {}),
      ...(target?.projectId ? { projectId: target.projectId } : {}),
      actorId: original.authorization!.subject,
      resourceId,
      commandId,
      inputHash: row.request_hash,
    };
    // A DBOS enqueue can commit while the transaction recording its acknowledgement rolls back.
    // Ask the owner for durable evidence without holding a registry connection.
    if (row.state === "reserved" && !(await confirmReservation?.({ ...binding }))) {
      throw new IdempotencyConflictError();
    }

    const application = this.config.name ?? "default";
    const key = JSON.stringify([application, row.semantic_key]);
    const client = await this.client;
    return withWindowLock(this.lockDatabase, key, async (tx) => {
      // Read all retained generations in one query. Cleanup can remove an earlier attempt first.
      const attempts = await windowResponse(
        client.listWorkflows({
          workflowIDs: Array.from(
            { length: this.config.maxRestartGenerations ?? DEFAULT_MAX_RESTART_GENERATIONS },
            (_, index) => restartGenerationWorkflowId(commandId, index + 1),
          ),
          loadInput: false,
          loadOutput: false,
        }),
        "Workflow recovery status timed out",
      );
      for (const attempt of attempts) {
        assertMatchingRequestHash(attempt.attributes, row.request_hash);
        if (attempt.status !== "SUCCESS" && !RESTARTABLE_WORKFLOW_STATUSES.has(attempt.status)) {
          throw new Error("Command is active or suspended");
        }
      }
      if (row.state === "reserved") {
        const updated = await tx.query(
          `UPDATE workflow_runtime.command_window SET state='accepted'
           WHERE application=$1 AND command_id=$2 AND source_service=$3
             AND semantic_key=$4 AND request_hash=$5 AND scope=$6::jsonb
             AND state IN ('reserved','accepted')`,
          [
            application,
            commandId,
            source,
            row.semantic_key,
            row.request_hash,
            JSON.stringify(row.scope),
          ],
        );
        if (updated.rowCount !== 1) {
          throw new IdempotencyConflictError();
        }
      }
      return { ...binding, execution: original };
    });
  }

  /**
   * Execute workflow and wait for result.
   * Convenience method that starts workflow and awaits completion.
   */
  async run<TParams, TResult>(
    qualifiedName: string,
    params: TParams,
    idempotencyCtx: IdempotencyContext,
    options?: WorkflowStartOptions,
    context?: WorkflowExecutionContext,
  ): Promise<TResult> {
    const handle = await this.start<TParams, TResult>(
      qualifiedName,
      params,
      idempotencyCtx,
      options,
      context,
    );
    return handle.getResult();
  }

  /**
   * Get handle to an accepted workflow by ID.
   * `getResult` fails with `WorkflowResultUnavailableError` once the history row is gone: the
   * workflow finished and retention removed it, so the outcome must come from a domain table.
   */
  retrieve<TResult>(workflowId: string): WorkflowHandle<TResult> {
    return {
      workflowId,
      getResult: async () => {
        const client = await this.client;
        return awaitAcceptedWorkflowResult(workflowId, () =>
          client.retrieveWorkflow<TResult>(workflowId).getResult({ failIfMissing: true }),
        );
      },
      getStatus: async () => (await this.client).retrieveWorkflow(workflowId).getStatus(),
    };
  }
}

/** Failed terminal states that `onFailed: "restart"` retries; CANCELLED is an operator decision. */
const RESTARTABLE_WORKFLOW_STATUSES: ReadonlySet<string> = new Set([
  "ERROR",
  "MAX_RECOVERY_ATTEMPTS_EXCEEDED",
]);

interface WorkflowTenantIdentity {
  readonly organizationId?: string;
  readonly projectId?: string;
}

function workflowQueuePartitionKey(
  workflowName: string,
  scope: WorkflowPartitionScope | undefined,
  tenant: WorkflowTenantIdentity,
  discriminator?: string,
): string {
  if (!scope || !["global", "organization", "project", "event"].includes(scope)) {
    throw new Error(`Workflow ${workflowName} requires a partition scope`);
  }
  const suffix = discriminator === undefined ? [] : [discriminator];
  if (scope === "event") {
    if (!discriminator || !["events.deliver", "events.deliverAttempt"].includes(workflowName)) {
      throw new Error("Invalid event partition");
    }
    // Delivery verifies the ordering key against the signed scope and immutable references.
    return JSON.stringify([workflowName, "event", discriminator]);
  }
  if (scope === "global") {
    return JSON.stringify([workflowName, "global", ...suffix]);
  }
  if (scope === "organization") {
    if (!tenant.organizationId) {
      throw new Error(`Workflow ${workflowName} requires organizationId for partitioning`);
    }
    return JSON.stringify([
      workflowName,
      "organization",
      tenant.organizationId.toLowerCase(),
      ...suffix,
    ]);
  }
  if (!tenant.projectId) {
    throw new Error(`Workflow ${workflowName} requires projectId for partitioning`);
  }
  return JSON.stringify([workflowName, "project", tenant.projectId.toLowerCase(), ...suffix]);
}

function workflowPartitionDiscriminator(input: unknown, path: string): string {
  let value: unknown = input;
  for (const segment of path.split(".")) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error(`Workflow partition discriminator is missing at ${path}`);
    }
    value = (value as Record<string, unknown>)[segment];
  }
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`Workflow partition discriminator must be a non-empty string at ${path}`);
  }
  return value;
}

function commandPrincipal({ callerService, scope, authorization }: WorkflowExecutionContext) {
  return { callerService, scope, kind: authorization?.kind, subject: authorization?.subject };
}

function sameWorkflowPrincipal(
  actual: Record<string, unknown> | undefined,
  expected: Record<string, unknown>,
): boolean {
  return (
    !!actual &&
    [
      "zaytraOperation",
      "zaytraSourceService",
      "zaytraInstanceId",
      "zaytraScope",
      "zaytraOrganizationId",
      "zaytraProjectId",
      "zaytraAuthorization",
      "zaytraSubject",
    ].every((key) => actual[key] === expected[key])
  );
}

function assertMatchingRequestHash(
  attributes: Record<string, unknown> | undefined,
  requestHash: string,
): void {
  if (attributes?.zaytraRequestHash !== requestHash) {
    throw new IdempotencyConflictError();
  }
}

function mapWorkflowStartOptions(
  workflowID: string,
  options?: WorkflowStartOptions,
): DBOSStartWorkflowParams {
  const enqueueOptions = mapEnqueueOptions(options);

  if (options?.duplicationPolicy === "return-existing") {
    if (!options.queueName) {
      throw new Error('Workflow duplicationPolicy "return-existing" requires queueName');
    }

    if (!enqueueOptions?.deduplicationID) {
      throw new Error(
        'Workflow duplicationPolicy "return-existing" requires enqueueOptions.deduplicationID',
      );
    }
  }

  if (
    enqueueOptions?.releaseDeduplicationOnStart &&
    (!enqueueOptions.deduplicationID || !(enqueueOptions.delaySeconds! > 0))
  ) {
    throw new Error(
      "Workflow enqueueOptions.releaseDeduplicationOnStart requires deduplicationID and delaySeconds",
    );
  }

  return {
    workflowID,
    ...(options?.queueName !== undefined && { queueName: options.queueName }),
    ...(options?.timeoutMS !== undefined && { timeoutMS: options.timeoutMS }),
    ...(options?.queueName !== undefined && enqueueOptions !== undefined && { enqueueOptions }),
    ...(options?.duplicationPolicy !== undefined && {
      duplicationPolicy: options.duplicationPolicy,
    }),
    ...(options?.attributes !== undefined && {
      workflowAttributes: options.attributes,
    }),
  };
}

function mapEnqueueOptions(
  options?: WorkflowStartOptions,
): WorkflowQueueEnqueueOptions | undefined {
  const enqueueOptions = options?.enqueueOptions;
  if (!enqueueOptions) {
    return undefined;
  }

  const mapped: WorkflowQueueEnqueueOptions = {
    ...(enqueueOptions.queuePartitionKey !== undefined && {
      queuePartitionKey: enqueueOptions.queuePartitionKey,
    }),
    ...(enqueueOptions.deduplicationID !== undefined && {
      deduplicationID: enqueueOptions.deduplicationID,
    }),
    ...(enqueueOptions.priority !== undefined && {
      priority: enqueueOptions.priority,
    }),
    ...(enqueueOptions.delaySeconds !== undefined && {
      delaySeconds: enqueueOptions.delaySeconds,
    }),
    ...(enqueueOptions.releaseDeduplicationOnStart !== undefined && {
      releaseDeduplicationOnStart: enqueueOptions.releaseDeduplicationOnStart,
    }),
  };

  return Object.keys(mapped).length > 0 ? mapped : undefined;
}

// Bind the normalized arguments as well as the declared content. Transport fields vary on retries.
function commandArguments(value: unknown, context = false): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => commandArguments(item));
  }
  if (!value || typeof value !== "object") {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value)
      .filter(
        ([key]) =>
          !["requestId", "requestTimestamp"].includes(key) && !(context && key === "locale"),
      )
      .map(([key, v]) => [key, commandArguments(v, key === "context")]),
  );
}
