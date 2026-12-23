import {
  Cache,
  CacheSession,
  captureCacheEnvelope,
  consumeCacheEnvelope,
  type CacheEnvelope,
} from "@zaytra/cache";
import { DBOS, ExecutionObservers, type ExecutionObserverOptions } from "@zaytra/workflow-runtime";
import { assertWorkflowReadScope } from "./WorkflowReadAuthorization.js";
import {
  bindWorkflowExecution,
  workflowDenied,
  type WorkflowReadScope,
} from "./WorkflowAuthorization.js";
import { createWorkflowAdmissionTarget } from "./WorkflowAdmissionPolicy.js";
import { Inject, Injectable, Logger, OnModuleDestroy, Optional } from "@nestjs/common";
import { ActionHandler, ActionRegistry, type ActionMetadata } from "./ActionRegistry";
import type {
  BrokerAppContext,
  BrokerCallContext,
  BrokerCallOptions,
} from "./BrokerCallContext.js";
import {
  WORKFLOW_REGISTRY,
  assertWorkflowInputScope,
  WorkflowResultUnavailableError,
  type ScheduledTaskOptions,
  type ScheduledTaskRun,
  type WorkflowRegistry,
  type IdempotencyContext,
  type WorkflowExecutionContext,
  type DBOSWorkflowStatus,
  type WorkflowStartOptions,
} from "@zaytra/workflow-runtime";
import {
  AuthorizationError,
  authorizePoliciesWithAdminContext,
  authorizePoliciesWithIam,
} from "../decorators/Authorize.js";
import { ValidationError, type UserError } from "../decorators/ZodSchema.js";
import type { BrokerWorkflowStartOptions } from "./WorkflowAuthorization.js";
import {
  normalizeBrokerTransportContext,
  type BrokerTransportContext,
} from "./BrokerTransportContext.js";
import { randomUUID } from "node:crypto";
import type { BrokerRuntimeRouter } from "./BrokerRuntimeRouter.js";
import type { BrokerDirectory } from "./BrokerDirectory.js";
import { BrokerTransportError } from "./BrokerRuntimeTypes.js";
import {
  assertEventDeliveryWaitAllowed,
  currentBrokerCorrelationId,
  currentBrokerTransportContext,
  outgoingBrokerTransportContext,
  isEventHandlerContext,
  runWithBrokerContext,
} from "./BrokerInvocationContext.js";

const LOCAL_ACTIVE_WORKFLOW_STATUSES = new Set([
  "PENDING",
  "ENQUEUED",
  "RUNNING",
  "DELAYED",
  "UNKNOWN",
]);

function deadlineExceeded(outcome: "unknown" | "not-applied") {
  return new BrokerTransportError("Broker deadline exceeded", {
    code: "BROKER_DEADLINE_EXCEEDED",
    outcome,
  });
}

export interface ServiceBrokerOptions {
  serviceName: string;
  extensions?: { client?: ExecutionObserverOptions; server?: ExecutionObserverOptions };
}

@Injectable()
export class ServiceBroker implements OnModuleDestroy {
  get serviceName(): string {
    return this.options.serviceName;
  }
  private readonly logger = new Logger(ServiceBroker.name);
  private readonly localActions = new Set<string>();
  private inFlight = 0;
  private readonly clientObservers: ExecutionObservers;
  private readonly serverObservers: ExecutionObservers;

  constructor(
    private readonly registry: ActionRegistry,
    private readonly options: ServiceBrokerOptions,
    @Optional()
    @Inject(WORKFLOW_REGISTRY)
    private readonly workflowRegistry: WorkflowRegistry | null = null,
    private readonly runtimeRouter?: BrokerRuntimeRouter,
    private readonly directory?: BrokerDirectory,
  ) {
    this.clientObservers = new ExecutionObservers(options.extensions?.client);
    this.serverObservers = new ExecutionObservers(options.extensions?.server);
    this.directory?.register(this.options.serviceName, this);
  }

  /**
   * Registers a new action and keeps tracking for cleanup.
   */
  register<TParams = unknown, TResult = unknown>(
    action: string,
    handler: ActionHandler<TParams, TResult>,
    metadata?: ActionMetadata,
  ): void {
    const qualifiedAction = this.qualifyAction(action);
    this.registry.register(
      qualifiedAction,
      (params, context) =>
        this.serverObservers.run(
          {
            boundary: "broker.server",
            operation: qualifiedAction,
            service: this.options.serviceName,
            correlationId: context.correlationId,
          },
          async () => handler(params as TParams, context),
        ),
      metadata,
    );
    this.localActions.add(qualifiedAction);
    this.logger.debug(`Registered action: ${qualifiedAction}`);
  }

  /**
   * Calls a registered action using fully-qualified name.
   */
  async call<TResult = unknown, TParams = unknown>(
    action: string,
    params?: TParams,
    options?: BrokerCallOptions,
  ): Promise<TResult> {
    const context = this.createCallContext(
      {
        kind: "action",
        service: this.options.serviceName,
      },
      undefined,
      options?.adminContext,
      typeof options?.meta?.correlationId === "string" ? options.meta.correlationId : undefined,
      options?.transportContext,
    );
    const deadline = options?.deadline;
    if (deadline === undefined) {
      return this.invoke<TResult, TParams>(action, params, context);
    }
    const remaining = deadline - Date.now();
    if (!Number.isSafeInteger(deadline) || remaining <= 0 || remaining > 2_147_483_647) {
      throw deadlineExceeded("not-applied");
    }
    // Local calls have no HTTP abort timer. Keep tracking the actual handler
    // until it exits, even when the caller's wait has expired.
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        this.invoke<TResult, TParams>(action, params, { ...context, deadline }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(deadlineExceeded("unknown")), remaining);
          timer.unref();
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Calls an action with host-owned App provenance.
   * This API is intended for the apps-service facade, not App packages.
   */
  async callAsApp<TResult = unknown, TParams = unknown>(
    action: string,
    params: TParams | undefined,
    app: Readonly<BrokerAppContext>,
  ): Promise<TResult> {
    if (this.options.serviceName !== "apps") {
      throw new Error("Only apps service can create App broker calls");
    }
    this.runtimeRouter?.assertProvenance("apps");
    const context = this.createCallContext(
      {
        kind: "action",
        service: this.options.serviceName,
      },
      app,
    );
    return this.invoke<TResult, TParams>(action, params, context);
  }

  /**
   * Dispatch an event handler with the persisted event producer as caller.
   * Only the events service may create event caller contexts.
   */
  async callEvent<TResult = unknown, TParams = unknown>(
    action: string,
    params: TParams,
    producerService: string,
  ): Promise<TResult> {
    if (this.options.serviceName !== "events") {
      throw new Error("Only events service can dispatch event broker calls");
    }
    this.runtimeRouter?.assertProvenance("events");
    const service = producerService.trim();
    if (!service) {
      throw new Error("Event producer service is required");
    }
    return this.invoke<TResult, TParams>(
      action,
      params,
      this.createCallContext({ kind: "event", service }),
    );
  }

  private async invoke<TResult, TParams>(
    action: string,
    params: TParams | undefined,
    context: BrokerCallContext,
  ): Promise<TResult> {
    const qualifiedAction = this.assertFullyQualified(action);
    this.assertActionWaitAllowed(qualifiedAction, context);
    return this.clientObservers.run(
      {
        boundary: "broker.client",
        operation: qualifiedAction,
        service: this.options.serviceName,
        targetService: qualifiedAction.split(".")[0],
        correlationId: context.correlationId,
      },
      async () => {
        // ALS does not cross HTTP: the live read rule is passed explicitly.
        const live = Cache.liveReason();
        context = Object.freeze({
          ...context,
          transportContext: normalizeBrokerTransportContext(
            outgoingBrokerTransportContext() ?? context.transportContext,
          ),
          ...(live ? { cache: live } : {}),
        });
        if (this.runtimeRouter && !this.runtimeRouter.isLocal(qualifiedAction)) {
          return consumeCacheEnvelope<TResult>(
            await this.runtimeRouter.callAction<CacheEnvelope<TResult>>({
              operation: qualifiedAction,
              params,
              sourceService: this.options.serviceName,
              context,
              requestId: context.correlationId ?? randomUUID(),
              deadline: Math.min(this.runtimeRouter.createDeadline(), context.deadline ?? Infinity),
            }),
          );
        }
        return consumeCacheEnvelope<TResult>(
          await captureCacheEnvelope(() =>
            this.invokeLocalAction<TResult, TParams>(qualifiedAction, params, context),
          ),
        );
      },
    );
  }

  /** Execute a transport-authenticated action in the local registry. */
  async dispatchAction<TResult = unknown, TParams = unknown>(
    action: string,
    params: TParams | undefined,
    context: BrokerCallContext,
  ): Promise<TResult> {
    const qualifiedAction = this.assertOwnedOperation(action);
    if (this.runtimeRouter && !this.runtimeRouter.isLocal(qualifiedAction)) {
      throw new Error("Dispatch requires API ownership");
    }
    return this.invokeLocalAction<TResult, TParams>(qualifiedAction, params, context);
  }

  private async invokeLocalAction<TResult, TParams>(
    qualifiedAction: string,
    params: TParams | undefined,
    context: BrokerCallContext,
  ): Promise<TResult> {
    this.assertActionWaitAllowed(qualifiedAction, context);
    if (context.deadline !== undefined && context.deadline <= Date.now()) {
      throw deadlineExceeded("not-applied");
    }
    const gate = this.registry.getMetadata(qualifiedAction)?.allowCaller;
    if (gate && !gate(context)) {
      throw new AuthorizationError(
        [{ code: "FORBIDDEN", message: "Caller denied", field: null }],
        qualifiedAction,
        "call",
      );
    }
    const handler = this.registry.resolve<TParams, TResult>(qualifiedAction);

    this.inFlight++;
    try {
      return (await runWithBrokerContext(context, () => handler(params, context))) as TResult;
    } finally {
      this.inFlight--;
    }
  }

  private assertActionWaitAllowed(action: string, context: BrokerCallContext): void {
    if (action === "events.awaitDelivery") {
      assertEventDeliveryWaitAllowed(context);
    }
  }

  private createCallContext(
    caller: BrokerCallContext["caller"],
    app?: Readonly<BrokerAppContext>,
    adminContext?: BrokerCallContext["adminContext"],
    correlationId?: string,
    transportContext?: BrokerTransportContext,
  ): BrokerCallContext {
    const resolvedCorrelationId = correlationId ?? currentBrokerCorrelationId();
    return Object.freeze({
      caller: Object.freeze(caller),
      transportContext: normalizeBrokerTransportContext(
        transportContext ?? currentBrokerTransportContext(),
      ),
      ...(isEventHandlerContext() ? { eventHandler: true as const } : {}),
      ...(app ? { app: Object.freeze(app) } : {}),
      ...(adminContext ? { adminContext } : {}),
      ...(resolvedCorrelationId ? { correlationId: resolvedCorrelationId } : {}),
    });
  }

  /**
   * Deregisters one action owned by a hosted component.
   */
  deregister(action: string): void {
    const qualifiedAction = this.assertFullyQualified(action);
    if (!this.localActions.has(qualifiedAction)) {
      return;
    }
    this.registry.deregister(qualifiedAction);
    this.localActions.delete(qualifiedAction);
  }

  /**
   * Returns metadata for a registered action.
   */
  getActionMetadata(action: string): ActionMetadata | undefined {
    const qualifiedAction = this.assertFullyQualified(action);
    if (this.runtimeRouter && !this.runtimeRouter.isLocal(qualifiedAction)) {
      return this.runtimeRouter.getActionMetadata(qualifiedAction);
    }
    return this.registry.getMetadata(qualifiedAction);
  }

  /**
   * Returns true if an action is registered.
   */
  hasAction(action: string): boolean {
    const qualifiedAction = this.assertFullyQualified(action);
    if (this.runtimeRouter && !this.runtimeRouter.isLocal(qualifiedAction)) {
      return this.runtimeRouter.hasAction(qualifiedAction);
    }
    return this.registry.has(qualifiedAction);
  }

  /**
   * Execute workflow and wait for result.
   */
  async runWorkflow<TResult = unknown, TParams = unknown>(
    workflow: string,
    params: TParams,
    idempotencyCtx: IdempotencyContext,
    options?: BrokerWorkflowStartOptions,
  ): Promise<TResult> {
    const qualifiedWorkflow = this.assertFullyQualified(workflow);
    if (isEventDeliveryWorkflow(qualifiedWorkflow)) {
      assertEventDeliveryWaitAllowed();
    }
    const trustedParams = this.withTrustedWorkflowCaller(qualifiedWorkflow, params);
    if (this.runtimeRouter && !this.runtimeRouter.isLocal(qualifiedWorkflow)) {
      const started = await this.startRemoteWorkflow(
        qualifiedWorkflow,
        trustedParams,
        idempotencyCtx,
        options,
      );
      for (;;) {
        const response = await this.getWorkflowResult<TResult>(
          qualifiedWorkflow,
          started.workflowId,
          options,
        );
        if (!response.pending) {
          CacheSession.current()?.afterWrite();
          return response.result;
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }
    this.assertWorkflowRegistry();
    const prepared = await this.prepareWorkflowStart(
      qualifiedWorkflow,
      trustedParams,
      options,
      idempotencyCtx,
    );
    const handle = await this.workflowRegistry!.start<TParams, TResult>(
      qualifiedWorkflow,
      trustedParams,
      idempotencyCtx,
      {
        ...prepared.options,
        attributes: {
          ...prepared.options?.attributes,
          zaytraSourceService: this.options.serviceName,
        },
      },
      prepared.context,
      ...(prepared.authorizeNew ? ([prepared.authorizeNew] as const) : []),
    );
    try {
      const result = await handle.getResult();
      CacheSession.current()?.afterWrite();
      return result;
    } catch (error) {
      throw reviveWorkflowAuthorizationError(error);
    }
  }

  /**
   * Start workflow and return as soon as DBOS has durably accepted it.
   */
  async startWorkflow<TParams = unknown>(
    workflow: string,
    params: TParams,
    idempotencyCtx: IdempotencyContext,
    options?: BrokerWorkflowStartOptions,
  ): Promise<{ workflowId: string; status: "started" }> {
    const qualifiedWorkflow = this.assertFullyQualified(workflow);
    const trustedParams = this.withTrustedWorkflowCaller(qualifiedWorkflow, params);
    const start = () =>
      this.runtimeRouter && !this.runtimeRouter.isLocal(qualifiedWorkflow)
        ? this.startRemoteWorkflow(qualifiedWorkflow, trustedParams, idempotencyCtx, options)
        : this.startLocalWorkflow(qualifiedWorkflow, trustedParams, idempotencyCtx, options);
    // A start from a workflow body is checkpointed: queued and remote children are not linked to
    // the parent, and once a finished child's history is removed, a recovering parent would
    // otherwise accept the same child again under its old ID and execute it a second time.
    if (DBOS.isInWorkflow()) {
      return DBOS.runStep(start, { name: `broker.startWorkflow:${qualifiedWorkflow}` });
    }
    return start();
  }

  /**
   * Scheduled task tick: claims the bucket of the current period and starts its workflow attempt with
   * a deterministic ID. A bucket already claimed by a live attempt or completed is not started
   * again, even after the DBOS history is deleted; the result is `null`. The workflow must, as its last step,
   * call `completeScheduledTask(run)`. An unconfirmed start releases the lease, and the next tick
   * retries it with the same ID.
   */
  async startScheduledWorkflow<TParams = unknown>(
    workflow: string,
    options: ScheduledTaskOptions & { readonly input: (run: ScheduledTaskRun) => TParams },
  ): Promise<ScheduledTaskRun | null> {
    const qualifiedWorkflow = this.assertFullyQualified(workflow);
    this.assertWorkflowRegistry();
    // Claiming the bucket is not a step: on a replay of the workflow body it would yield a different attempt.
    if (DBOS.isInWorkflow()) {
      throw new Error(
        `Scheduled workflow ${qualifiedWorkflow} must be started by a scheduler tick, not from a workflow`,
      );
    }
    return this.workflowRegistry!.scheduledTasks.start(qualifiedWorkflow, options, (run) =>
      this.startWorkflow(qualifiedWorkflow, options.input(run), {
        source: "workflow",
        workflowId: run.workflowId,
        stepId: "scheduled",
      }),
    );
  }

  /** Marks the scheduled task bucket as completed; inside a workflow it runs as a durable step. */
  async completeScheduledTask(run: ScheduledTaskRun): Promise<void> {
    this.assertWorkflowRegistry();
    const complete = () => this.workflowRegistry!.scheduledTasks.complete(run);
    if (DBOS.isInWorkflow()) {
      await DBOS.runStep(complete, { name: "scheduledTask.complete" });
      return;
    }
    await complete();
  }

  /** Return the current state of a previously accepted workflow. */
  async getWorkflowStatus(
    workflow: string,
    workflowId: string,
    options?: BrokerWorkflowStartOptions,
  ): Promise<DBOSWorkflowStatus | null> {
    const qualifiedWorkflow = this.assertFullyQualified(workflow);
    if (this.runtimeRouter && !this.runtimeRouter.isLocal(qualifiedWorkflow)) {
      return this.runtimeRouter.getWorkflowStatus<DBOSWorkflowStatus | null>(
        qualifiedWorkflow,
        workflowId,
        this.runtimeRouter.createDeadline(),
        await this.workflowReadScope(qualifiedWorkflow, options),
      );
    }
    this.assertWorkflowRegistry();
    const status = await this.workflowRegistry!.retrieve(workflowId).getStatus();
    if (status) {
      assertWorkflowReadScope(
        status.attributes,
        await this.workflowReadScope(qualifiedWorkflow, options),
        this.workflowRegistry!.instanceId,
      );
    }
    return status;
  }

  /** Read a completed result without starting the workflow again. */
  async getWorkflowResult<TResult = unknown>(
    workflow: string,
    workflowId: string,
    options?: BrokerWorkflowStartOptions,
  ): Promise<{ pending: true } | { pending: false; result: TResult }> {
    const qualifiedWorkflow = this.assertFullyQualified(workflow);
    if (isEventDeliveryWorkflow(qualifiedWorkflow)) {
      assertEventDeliveryWaitAllowed();
    }
    if (this.runtimeRouter && !this.runtimeRouter.isLocal(qualifiedWorkflow)) {
      try {
        const response = await this.runtimeRouter.getWorkflowResult<TResult>(
          qualifiedWorkflow,
          workflowId,
          this.runtimeRouter.createDeadline(),
          await this.workflowReadScope(qualifiedWorkflow, options),
        );
        if (!response.pending) {
          CacheSession.current()?.afterWrite();
        }
        return response;
      } catch (error) {
        if (error instanceof BrokerTransportError) {
          throw new BrokerTransportError(error.message, {
            code: error.code,
            outcome: "unknown",
            workflowId,
            cause: error,
          });
        }
        throw error;
      }
    }
    this.assertWorkflowRegistry();
    const handle = this.workflowRegistry!.retrieve<TResult>(workflowId);
    const status = await handle.getStatus();
    if (!status) {
      // The ID was accepted earlier, so no row means retention removed the finished workflow.
      throw new WorkflowResultUnavailableError(workflowId);
    }
    assertWorkflowReadScope(
      status.attributes,
      await this.workflowReadScope(qualifiedWorkflow, options),
      this.workflowRegistry!.instanceId,
    );
    if (LOCAL_ACTIVE_WORKFLOW_STATUSES.has(String(status.status))) {
      return { pending: true };
    }
    const result = await handle.getResult();
    CacheSession.current()?.afterWrite();
    return { pending: false, result };
  }

  /** Durably accept a transport-authenticated workflow in its owning runtime. */
  async dispatchWorkflowStart<TParams = unknown>(
    workflow: string,
    params: TParams,
    idempotencyCtx: IdempotencyContext,
    options: BrokerWorkflowStartOptions | undefined,
    sourceService: string,
  ): Promise<{ workflowId: string; status: "started" }> {
    this.assertWorkflowRegistry();
    const qualifiedWorkflow = this.assertOwnedOperation(workflow);
    const trustedParams = this.withTrustedWorkflowCaller(qualifiedWorkflow, params, sourceService);
    return this.startLocalWorkflow(
      qualifiedWorkflow,
      trustedParams,
      idempotencyCtx,
      options,
      sourceService,
    );
  }

  private async startLocalWorkflow<TParams>(
    qualifiedWorkflow: string,
    trustedParams: TParams,
    idempotencyCtx: IdempotencyContext,
    options?: BrokerWorkflowStartOptions,
    sourceService = this.options.serviceName,
  ): Promise<{ workflowId: string; status: "started" }> {
    const prepared = await this.prepareWorkflowStart(
      qualifiedWorkflow,
      trustedParams,
      options,
      idempotencyCtx,
      sourceService,
    );
    const handle = await this.workflowRegistry!.start<TParams, unknown>(
      qualifiedWorkflow,
      trustedParams,
      idempotencyCtx,
      {
        ...prepared.options,
        attributes: { ...prepared.options?.attributes, zaytraSourceService: sourceService },
      },
      prepared.context,
      ...(prepared.authorizeNew ? ([prepared.authorizeNew] as const) : []),
    );

    return { workflowId: handle.workflowId, status: "started" };
  }

  /** @deprecated Use runWorkflow(). */
  async runSaga<TResult = unknown, TParams = unknown>(
    sagaName: string,
    params: TParams,
    idempotencyCtx: IdempotencyContext,
    options?: BrokerWorkflowStartOptions,
  ): Promise<TResult> {
    return this.runWorkflow<TResult, TParams>(sagaName, params, idempotencyCtx, options);
  }

  /**
   * Check if workflow is registered.
   * Returns false if WorkflowModule is not imported.
   */
  hasWorkflow(workflow: string): boolean {
    const qualifiedWorkflow = this.assertFullyQualified(workflow);
    if (this.runtimeRouter && !this.runtimeRouter.isLocal(qualifiedWorkflow)) {
      return this.runtimeRouter.hasWorkflow(qualifiedWorkflow);
    }
    if (!this.workflowRegistry) {
      return false;
    }
    return this.workflowRegistry.has(qualifiedWorkflow);
  }

  /**
   * Returns the workflow registry instance.
   * Throws if WorkflowModule is not imported.
   */
  getWorkflowRegistry(): WorkflowRegistry {
    if (!this.workflowRegistry) {
      throw new Error(
        "WorkflowRegistry not available. Import WorkflowModule.forRoot() in your app module.",
      );
    }
    return this.workflowRegistry;
  }

  /**
   * Returns true when broker is healthy.
   */
  isHealthy(): boolean {
    return true;
  }

  /**
   * Returns health snapshot for observability.
   */
  getHealth() {
    return {
      serviceName: this.options.serviceName,
      registeredActions: Array.from(this.localActions),
      inFlight: this.inFlight,
    };
  }

  /**
   * Deregisters all local actions after pending calls finish.
   */
  async onModuleDestroy(): Promise<void> {
    const start = Date.now();
    while (this.inFlight > 0 && Date.now() - start < 30_000) {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }

    for (const action of this.localActions) {
      this.registry.deregister(action);
    }
    this.localActions.clear();
    this.directory?.deregister(this.options.serviceName, this);
  }

  /**
   * Qualify action/workflow name with service prefix.
   */
  qualifyAction(action: string): string {
    return action.includes(".") ? action : `${this.options.serviceName}.${action}`;
  }

  private assertFullyQualified(action: string): string {
    if (!action.includes(".")) {
      throw new Error(`Action "${action}" must include service prefix`);
    }

    return action;
  }

  private assertOwnedOperation(operation: string): string {
    const qualified = this.assertFullyQualified(operation);
    if (!qualified.startsWith(`${this.options.serviceName}.`)) {
      throw new Error(
        `Service "${this.options.serviceName}" does not own operation "${qualified}"`,
      );
    }
    return qualified;
  }

  private withTrustedWorkflowCaller<TParams>(
    qualifiedWorkflow: string,
    params: TParams,
    sourceService = this.options.serviceName,
  ): TParams {
    if (
      qualifiedWorkflow === "iam.fileReferencesCleanup" &&
      typeof params === "object" &&
      params !== null
    ) {
      if (sourceService !== "iam") {
        throw new Error("IAM_CACHE_MUTATION_CALLER_FORBIDDEN");
      }
      return { ...params, callerService: sourceService } as TParams;
    }
    if (
      (qualifiedWorkflow === "events.deliver" ||
        qualifiedWorkflow === "events.dispatchPage" ||
        qualifiedWorkflow === "events.settlePage" ||
        qualifiedWorkflow === "events.deliverAttempt") &&
      typeof params === "object" &&
      params !== null &&
      !Array.isArray(params)
    ) {
      return { ...params, callerService: sourceService } as TParams;
    }
    if (
      qualifiedWorkflow !== "events.emit" ||
      typeof params !== "object" ||
      params === null ||
      Array.isArray(params)
    ) {
      return params;
    }

    return {
      ...params,
      source: sourceService,
    } as TParams;
  }

  private async prepareWorkflowStart<TParams>(
    qualifiedWorkflow: string,
    params: TParams,
    options: BrokerWorkflowStartOptions | undefined,
    idempotency: IdempotencyContext,
    sourceService = this.options.serviceName,
  ): Promise<{
    authorizeNew?: () => Promise<void>;
    options?: WorkflowStartOptions;
    context: WorkflowExecutionContext;
  }> {
    const registry = this.getWorkflowRegistry();
    const descriptor = registry.getDescriptor(qualifiedWorkflow);
    const declaration = descriptor.declaration;
    if (!declaration) {
      throw new Error("Missing workflow declaration");
    }
    const context = bindWorkflowExecution(registry.instanceId, sourceService, declaration, options);
    try {
      assertWorkflowInputScope(params, context, declaration);
    } catch {
      throw workflowDenied("FORBIDDEN", "Workflow input does not match the verified scope");
    }
    const admission = declaration.commandAdmission;
    if (admission && context.authorization) {
      const actor = context.authorization.subject;
      const { resource, windowMs, actorPartition, clientKeyNamespace } = admission;
      let target: unknown;
      if (resource === "actor") {
        target = actor;
      } else if (resource === "organization") {
        target = context.scope.kind === "organization" ? context.scope.organizationId : undefined;
      } else {
        target = (params as Record<string, unknown> | null)?.[resource.field];
      }
      const valid =
        idempotency.source === "client"
          ? !!clientKeyNamespace &&
            idempotency.apiKeyId === clientKeyNamespace &&
            !!idempotency.clientKey.trim() &&
            idempotency.clientKey === idempotency.clientKey.trim() &&
            idempotency.clientKey.length <= 200
          : idempotency.source === "time-window" &&
            idempotency.actorId === actor &&
            idempotency.windowMs === windowMs &&
            idempotency.resourceId === target;
      if (
        !actor ||
        !qualifiedWorkflow.startsWith(sourceService + ".") ||
        typeof target !== "string" ||
        !target.trim() ||
        !valid ||
        (actorPartition &&
          options?.enqueueOptions?.queuePartitionKey !==
            [registry.instanceId, actorPartition, actor].join(":"))
      ) {
        throw workflowDenied("FORBIDDEN", "Invalid command identity");
      }
    }
    const target = createWorkflowAdmissionTarget(declaration.policies);
    const admin = options?.adminContext;
    const recoverable =
      declaration.commandRecovery === "window" &&
      (idempotency.source === "time-window" ||
        (idempotency.source === "client" && !!admission?.clientKeyNamespace));
    // A receipt may outlive membership. Authenticate the requester before looking it up,
    // then require current tenant rights only when applying a new command.
    const verify = (checkMembership: boolean) =>
      this.checkWorkflowAccess("iam.verifyWorkflowAuthorization", {
        authorization: context.authorization,
        instanceId: registry.instanceId,
        checkMembership,
      });
    if (recoverable && context.authorization) {
      await verify(false);
    }
    // Only the deployment declaration classifies a continuation. A client
    // cannot label an ordinary start as cleanup in its input or attributes.
    const schedule = options?.scheduledFor ? { scheduledFor: options.scheduledFor } : {};
    const scopeOptions =
      !admin &&
      (declaration.serviceAccess?.scope === "event" || declaration.serviceAccess?.effect === true)
        ? { effect: true }
        : schedule;
    const authorize = async () => {
      if (admin) {
        await authorizePoliciesWithAdminContext(target, "run", params, admin);
      }
      // A declared service effect can finish an already committed command after revocation.
      if (
        context.authorization &&
        (admin || recoverable || !declaration.serviceAccess) &&
        (!recoverable || context.authorization.kind === "tenant")
      ) {
        await verify(true);
      } else if (context.scope.kind === "organization") {
        await this.checkWorkflowAccess("iam.verifyWorkflowScope", {
          ...context.scope,
          ...scopeOptions,
        });
      }
      // A project named by an organization command is a target, not a selected project.
      // Check the relationship only on fresh admission. A receipt can outlive the project.
      const projectId = (params as { projectId?: unknown } | null)?.projectId;
      if (
        context.scope.kind === "organization" &&
        !context.scope.projectId &&
        typeof projectId === "string"
      ) {
        await this.checkWorkflowAccess("iam.verifyWorkflowScope", {
          ...context.scope,
          ...scopeOptions,
          projectId,
        });
      }
      if (!admin || sourceService !== this.options.serviceName) {
        await authorizePoliciesWithIam(target, "run", params, context, this);
      }
    };
    // A lost launch acknowledgement can overlap a hold. Reattach to the
    // exact accepted occurrence before asking IAM to admit a fresh one.
    const occurrence =
      !!options?.scheduledFor &&
      !!options.workflowId &&
      !context.authorization &&
      declaration.serviceAccess?.scope === "project" &&
      qualifiedWorkflow.startsWith(sourceService + ".") &&
      idempotency.source === "content" &&
      idempotency.operation === "schedule";
    if (!recoverable && !occurrence) {
      await authorize();
    }
    return {
      ...(recoverable || occurrence ? { authorizeNew: authorize } : {}),
      options: this.toDbosWorkflowOptions(options),
      context,
    };
  }

  private async checkWorkflowAccess(
    action: "iam.verifyWorkflowScope" | "iam.verifyWorkflowAuthorization",
    params: unknown,
  ): Promise<void> {
    let decision: { status: "allowed" | "denied" | "suspended" | "unavailable" } | undefined;
    try {
      decision = await Cache.noStore(() =>
        this.call<{ status: "allowed" | "denied" | "suspended" | "unavailable" }>(action, params),
      );
    } catch (error) {
      if (error instanceof AuthorizationError) {
        throw error;
      }
      if (error instanceof ValidationError) {
        throw workflowDenied("FORBIDDEN", "Invalid workflow binding");
      }
      throw new BrokerTransportError("Workflow authorization unavailable", {
        code: "AUTH_UNAVAILABLE",
        outcome: "not-applied",
        cause: error instanceof Error ? error : undefined,
      });
    }
    if (decision?.status === "suspended") {
      throw workflowDenied("TENANT_SUSPENDED", "Tenant access is suspended");
    }
    if (decision?.status === "denied") {
      throw workflowDenied("FORBIDDEN", "Workflow authorization denied");
    }
    if (decision?.status !== "allowed") {
      throw new BrokerTransportError("Workflow authorization unavailable", {
        code: "AUTH_UNAVAILABLE",
        outcome: "not-applied",
      });
    }
  }

  private async workflowReadScope(
    operation: string,
    options?: BrokerWorkflowStartOptions,
  ): Promise<WorkflowReadScope> {
    const registry = this.getWorkflowRegistry();
    const { declaration } = registry.getDescriptor(operation);
    if (!declaration) {
      throw new Error("Missing workflow declaration");
    }
    const sourceService = this.options.serviceName;
    const { scope, authorization } = bindWorkflowExecution(
      registry.instanceId,
      sourceService,
      declaration,
      options,
    );
    // Historical results require the same live subject, even if a tenant write grant has
    // since been removed. Authorized service effects can still settle the original command.
    if (authorization && (options?.adminContext || !declaration.serviceAccess)) {
      await this.checkWorkflowAccess("iam.verifyWorkflowAuthorization", {
        authorization,
        instanceId: registry.instanceId,
        checkMembership: false,
      });
    }
    return {
      operation,
      sourceService,
      scope,
      ...(authorization
        ? { authorization: { kind: authorization.kind, subject: authorization.subject } }
        : {}),
    };
  }

  private toDbosWorkflowOptions(
    options?: BrokerWorkflowStartOptions,
  ): WorkflowStartOptions | undefined {
    if (!options) {
      return undefined;
    }
    const {
      adminContext: _adminContext,
      workflowContext: _workflowContext,
      scheduledFor: _scheduledFor,
      ...dbosOptions
    } = options;
    return Object.keys(dbosOptions).length > 0 ? dbosOptions : undefined;
  }

  private assertWorkflowRegistry(): void {
    if (!this.workflowRegistry) {
      throw new Error(
        "WorkflowRegistry not available. Import WorkflowModule.forRoot() in your app module.",
      );
    }
  }

  private startRemoteWorkflow<TParams>(
    workflow: string,
    params: TParams,
    idempotency: IdempotencyContext,
    options?: BrokerWorkflowStartOptions,
  ): Promise<{ workflowId: string; status: "started" }> {
    if (!this.runtimeRouter) {
      throw new Error("Broker runtime router is not configured");
    }
    const { adminContext, workflowContext, ...workflowOptions } = options ?? {};
    return this.runtimeRouter.startWorkflow({
      operation: workflow,
      instanceId: this.getWorkflowRegistry().instanceId,
      params,
      sourceService: this.options.serviceName,
      idempotency,
      ...(Object.keys(workflowOptions).length > 0 ? { options: workflowOptions } : {}),
      ...(adminContext ? { adminContext } : {}),
      ...(workflowContext ? { workflowContext } : {}),
      requestId: currentBrokerCorrelationId() ?? randomUUID(),
      deadline: this.runtimeRouter.createDeadline(),
    });
  }
}

function isEventDeliveryWorkflow(workflow: string): boolean {
  return [
    "events.dispatch",
    "events.dispatchPage",
    "events.dispatchFollowUp",
    "events.settlePage",
    "events.deliver",
    "events.deliverAttempt",
  ].includes(workflow);
}

/**
 * DBOS persists workflow errors and restores custom errors as plain Error instances.
 * Restore the prototype at the broker boundary so callers can handle a durable
 * authorization denial with the same contract as a first-start admission denial.
 */
export function reviveWorkflowAuthorizationError(error: unknown): unknown {
  if (
    error instanceof AuthorizationError ||
    !(error instanceof Error) ||
    error.name !== AuthorizationError.name
  ) {
    return error;
  }

  const serialized = error as Error & {
    errors?: unknown;
    resource?: unknown;
    action?: unknown;
  };
  if (
    !Array.isArray(serialized.errors) ||
    typeof serialized.resource !== "string" ||
    typeof serialized.action !== "string"
  ) {
    return error;
  }

  const errors = serialized.errors.map((candidate): UserError | null => {
    if (typeof candidate !== "object" || candidate === null) {
      return null;
    }
    const value = candidate as Record<string, unknown>;
    const field = value.field;
    if (
      (value.code !== null && typeof value.code !== "string") ||
      (field !== null &&
        (!Array.isArray(field) || field.some((segment) => typeof segment !== "string")))
    ) {
      return null;
    }
    return {
      code: value.code,
      message: typeof value.message === "string" ? value.message : error.message,
      field,
    } as UserError;
  });
  if (errors.some((candidate) => candidate === null)) {
    return error;
  }

  Object.defineProperty(serialized, "errors", {
    configurable: true,
    enumerable: true,
    value: errors,
  });
  Object.setPrototypeOf(serialized, AuthorizationError.prototype);
  return serialized;
}
