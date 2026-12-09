import {
  Cache,
  CacheSession,
  captureCacheEnvelope,
  consumeCacheEnvelope,
  type CacheEnvelope,
} from "@zaytra/cache";
import { DBOS, ExecutionObservers, type ExecutionObserverOptions } from "@zaytra/workflow-runtime";
import { assertWorkflowReadScope } from "./WorkflowReadAuthorization.js";
import type { WorkflowReadScope } from "./WorkflowAuthorization.js";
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
  hasPolicies,
} from "../decorators/Authorize.js";
import type { UserError } from "../decorators/ZodSchema.js";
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
    return this.invoke<TResult, TParams>(action, params, context);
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
              deadline: this.runtimeRouter.createDeadline(),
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
    if (this.runtimeRouter && !this.runtimeRouter.isLocal(qualifiedAction))
      throw new Error("Dispatch requires API ownership");
    return this.invokeLocalAction<TResult, TParams>(qualifiedAction, params, context);
  }

  private async invokeLocalAction<TResult, TParams>(
    qualifiedAction: string,
    params: TParams | undefined,
    context: BrokerCallContext,
  ): Promise<TResult> {
    this.assertActionWaitAllowed(qualifiedAction, context);
    const handler = this.registry.resolve<TParams, TResult>(qualifiedAction);

    this.inFlight++;
    try {
      return (await runWithBrokerContext(context, () => handler(params, context))) as TResult;
    } finally {
      this.inFlight--;
    }
  }

  private assertActionWaitAllowed(action: string, context: BrokerCallContext): void {
    if (action === "events.awaitDelivery") assertEventDeliveryWaitAllowed(context);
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
    if (isEventDeliveryWorkflow(qualifiedWorkflow)) assertEventDeliveryWaitAllowed();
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
    const prepared = await this.prepareWorkflowStart(qualifiedWorkflow, trustedParams, options);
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
        this.workflowReadScope(qualifiedWorkflow, options),
      );
    }
    this.assertWorkflowRegistry();
    const status = await this.workflowRegistry!.retrieve(workflowId).getStatus();
    if (status)
      assertWorkflowReadScope(
        status.attributes,
        this.workflowReadScope(qualifiedWorkflow, options),
      );
    return status;
  }

  /** Read a completed result without starting the workflow again. */
  async getWorkflowResult<TResult = unknown>(
    workflow: string,
    workflowId: string,
    options?: BrokerWorkflowStartOptions,
  ): Promise<{ pending: true } | { pending: false; result: TResult }> {
    const qualifiedWorkflow = this.assertFullyQualified(workflow);
    if (isEventDeliveryWorkflow(qualifiedWorkflow)) assertEventDeliveryWaitAllowed();
    if (this.runtimeRouter && !this.runtimeRouter.isLocal(qualifiedWorkflow)) {
      try {
        const response = await this.runtimeRouter.getWorkflowResult<TResult>(
          qualifiedWorkflow,
          workflowId,
          this.runtimeRouter.createDeadline(),
          this.workflowReadScope(qualifiedWorkflow, options),
        );
        if (!response.pending) CacheSession.current()?.afterWrite();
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
    assertWorkflowReadScope(status.attributes, this.workflowReadScope(qualifiedWorkflow, options));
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
    const prepared = await this.prepareWorkflowStart(qualifiedWorkflow, trustedParams, options);
    const handle = await this.workflowRegistry!.start<TParams, unknown>(
      qualifiedWorkflow,
      trustedParams,
      idempotencyCtx,
      {
        ...prepared.options,
        attributes: { ...prepared.options?.attributes, zaytraSourceService: sourceService },
      },
      prepared.context,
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
    if (!this.workflowRegistry) return false;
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
      [
        "iam.projectAccessProvision",
        "iam.projectAccessRemove",
        "iam.sessionRevoke",
        "iam.userSetAdmin",
        "iam.fileReferencesCleanup",
      ].includes(qualifiedWorkflow) &&
      typeof params === "object" &&
      params !== null
    ) {
      const expected = qualifiedWorkflow.startsWith("iam.projectAccess") ? "project" : "iam";
      if (sourceService !== expected) throw new Error("IAM_CACHE_MUTATION_CALLER_FORBIDDEN");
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
    options?: BrokerWorkflowStartOptions,
  ): Promise<{
    options?: WorkflowStartOptions;
    context?: WorkflowExecutionContext;
  }> {
    if (!this.workflowRegistry) {
      return {};
    }
    if (options?.adminContext && options.workflowContext) {
      throw new Error("Workflow start accepts either adminContext or workflowContext, not both");
    }

    const descriptor = this.workflowRegistry.getDescriptor(qualifiedWorkflow);
    const instance = descriptor.declaration
      ? createWorkflowAdmissionTarget(descriptor.declaration.policies)
      : (descriptor.instance as object);
    let context: WorkflowExecutionContext | undefined;

    if (options?.adminContext) {
      await authorizePoliciesWithAdminContext(instance, "run", params, options.adminContext);
      context = this.createWorkflowContext(options.adminContext);
    } else if (options?.workflowContext) {
      context = this.normalizeWorkflowContext(options.workflowContext);
      await authorizePoliciesWithIam(instance, "run", params, context, this);
    } else if (hasPolicies(instance, "run")) {
      throw new AuthorizationError(
        [
          {
            code: "UNAUTHENTICATED",
            message: "Verified admin workflow context is required",
            field: null,
          },
        ],
        "workflow",
        "run",
      );
    }

    const dbosOptions = this.toDbosWorkflowOptions(options);
    return {
      ...(dbosOptions ? { options: dbosOptions } : {}),
      ...(context ? { context } : {}),
    };
  }

  private createWorkflowContext(
    adminContext: NonNullable<BrokerWorkflowStartOptions["adminContext"]>,
  ): WorkflowExecutionContext {
    const organizationId = adminContext.organizationId;
    if (
      !adminContext.user.id.trim() ||
      typeof organizationId !== "string" ||
      !organizationId.trim() ||
      (adminContext.project !== null && !adminContext.project.id.trim())
    ) {
      throw new AuthorizationError(
        [
          {
            code: "UNAUTHENTICATED",
            message: "Admin organization context is required",
            field: null,
          },
        ],
        "workflow",
        "run",
      );
    }
    if (adminContext.project && adminContext.project.organizationId !== organizationId) {
      throw new Error("Admin project does not belong to its organization context");
    }
    return Object.freeze({
      authorization: Object.freeze({
        kind: "admin",
        subject: adminContext.user.id,
        organizationId,
        ...(adminContext.project ? { projectId: adminContext.project.id } : {}),
      }),
    });
  }

  private normalizeWorkflowContext(context: WorkflowExecutionContext): WorkflowExecutionContext {
    if (context.service && !context.authorization) {
      const { organizationId, projectId } = context.service;
      if (
        typeof organizationId !== "string" ||
        !organizationId.trim() ||
        (projectId !== undefined && (typeof projectId !== "string" || !projectId.trim()))
      ) {
        throw new AuthorizationError(
          [{ code: "UNAUTHENTICATED", message: "Invalid service workflow context", field: null }],
          "workflow",
          "run",
        );
      }
      return Object.freeze({
        service: Object.freeze({ organizationId, ...(projectId ? { projectId } : {}) }),
      });
    }
    const authorization = context.authorization;
    if (
      context.service ||
      !authorization ||
      authorization.kind !== "admin" ||
      !authorization.subject.trim() ||
      !authorization.organizationId.trim() ||
      (authorization.projectId !== undefined && !authorization.projectId.trim())
    ) {
      throw new AuthorizationError(
        [
          {
            code: "UNAUTHENTICATED",
            message: "Invalid nested workflow authorization context",
            field: null,
          },
        ],
        "workflow",
        "run",
      );
    }
    return Object.freeze({
      authorization: Object.freeze({
        kind: "admin",
        subject: authorization.subject,
        organizationId: authorization.organizationId,
        ...(authorization.projectId ? { projectId: authorization.projectId } : {}),
      }),
    });
  }

  private workflowReadScope(
    operation: string,
    options?: BrokerWorkflowStartOptions,
  ): WorkflowReadScope {
    return {
      operation,
      sourceService: this.options.serviceName,
      authorization: options?.adminContext
        ? this.createWorkflowContext(options.adminContext).authorization
        : options?.workflowContext?.authorization,
      service: options?.workflowContext?.service,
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
    if (!this.runtimeRouter) throw new Error("Broker runtime router is not configured");
    const { adminContext, workflowContext, ...workflowOptions } = options ?? {};
    return this.runtimeRouter.startWorkflow({
      operation: workflow,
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
