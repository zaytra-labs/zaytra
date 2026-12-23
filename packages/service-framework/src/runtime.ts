import { LimitsService } from "@zaytra/service-config";
import type { DomainEvent } from "@zaytra/event-contracts";
import { randomUUID } from "node:crypto";
import { CacheSession } from "@zaytra/cache";
import type {
  Config,
  RuntimeRole,
  ServiceDeclaration,
  WorkflowDeclaration,
} from "@zaytra/service-config";
import {
  AuthorizationError,
  DBOS,
  ExecutionObservers,
  TransactionManager,
  ValidationError,
  inTransactionalStep,
  constructWithBinding,
  consoleLogger,
  registerActionMethods,
  registerEventHandlerMethods,
  runtimeExecutionExtensions,
  type BrokerCallContext,
  type DrizzleDataSource,
  type Logger,
  type ServiceBinding,
  type ServiceBroker,
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import type { Pool, PoolConfig } from "pg";
import { createServiceDatabase } from "./database.js";
import { startServiceSchedules } from "./schedules.js";
import type { UseCaseClass } from "./bases.js";
import {
  ContextStore,
  createWorkflowLaunchers,
  type BaseServiceContext,
  type ContextKind,
  type ContextScope,
  type ServiceContext,
} from "./context.js";
import {
  roleMatches,
  type DomainDependencies,
  type LifecycleHook,
  type ServiceDefinition,
  type ServiceFactory,
} from "./definition.js";
import { resolveServiceEnv } from "./env.js";
import { assertWorkflowMatchesDeclaration } from "./declaration.js";

/** What the service runtime provides to its objects. */
export interface ServiceRuntime extends ServiceBinding {
  readonly logger: Logger;
  readonly roles: readonly RuntimeRole[];
  readonly config: Record<string, any>;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly db: any;
  readonly txManager: TransactionManager<any, any>;
  readonly dataSource: DrizzleDataSource<any>;
  readonly repos: Record<string, any>;
  readonly services: Record<string, any>;
  readonly contexts: ContextStore;
  readonly definition: ServiceDefinition;
  runUseCase<TInput, TResult>(
    UseCaseClass: UseCaseClass<TInput, TResult>,
    input: TInput,
  ): Promise<TResult>;
  createContext(
    kind: ContextKind,
    fields: Partial<BaseServiceContext> & Record<string, unknown>,
  ): ServiceContext;
  construct<T>(Class: new () => T): T;
}

export interface ServiceHostDependencies {
  readonly broker: ServiceBroker;
  readonly config: Config;
  /** Roles of the current runtime; the service is assigned to this runtime. */
  readonly roles: readonly RuntimeRole[];
  readonly declaration: ServiceDeclaration<string>;
  readonly databaseClient?: Pool;
  readonly dataSource?: DrizzleDataSource<any>;
  /** Whether this runtime executes the workflow; by default all declared ones. */
  readonly executesWorkflow?: (workflow: WorkflowDeclaration) => boolean;
  readonly logger?: Logger;
  readonly createPool?: (config: PoolConfig) => Pool;
}

interface StartedService {
  readonly name: string;
  readonly factory: ServiceFactory<any>;
  readonly value: unknown;
}

/** An object that is closed on shutdown: a server or a registered workflow. */
export interface Closable {
  close(): Promise<unknown> | unknown;
}

/** Service server: starts after `DBOS.launch`, stops before services are closed. */
export interface ServiceServer extends Closable {}

export type ServerStarter = (runtime: ServiceRuntime) => Promise<ServiceServer | undefined>;

/**
 * Runtime of a service on `defineService`. Creates service objects in phase order, registers
 * actions, handlers and workflows before `DBOS.launch`, starts servers and closes everything in reverse
 * order.
 */
export class ServiceHost implements ServiceRuntime {
  readonly name: string;
  readonly broker: ServiceBroker;
  readonly logger: Logger;
  readonly roles: readonly RuntimeRole[];
  readonly contexts: ContextStore;
  readonly definition: ServiceDefinition;
  readonly repos: Record<string, any> = {};
  readonly services: Record<string, any> = {};
  config: Record<string, any> = {};
  env: Readonly<Record<string, string | undefined>> = {};

  private database: any;
  private transactions?: TransactionManager<any, any>;
  private closeDatabase?: () => Promise<void>;
  private schedules?: Closable;
  private schedulesStopped = false;
  private readonly started: StartedService[] = [];
  private readonly workflowInstances: { onModuleDestroy(): void }[] = [];
  private readonly servers: ServiceServer[] = [];
  private readonly observers: ExecutionObservers;
  private readonly operationNames: ReadonlyMap<Function, string>;
  private initialized = false;
  /** `onStop` is called only if `onStart` completed. */
  private hookStarted = false;
  private closed = false;

  constructor(
    definition: ServiceDefinition,
    private readonly dependencies: ServiceHostDependencies,
    private readonly serverStarters: readonly ServerStarter[] = [],
  ) {
    this.definition = definition;
    this.name = definition.name;
    this.broker = dependencies.broker;
    this.logger = dependencies.logger ?? consoleLogger;
    this.roles = dependencies.roles;
    this.contexts = new ContextStore(definition.name);
    const extensions = runtimeExecutionExtensions({ service: this.name, boundary: "kernel" });
    this.observers = new ExecutionObservers(extensions);
    this.operationNames = new Map(
      (extensions as { operations?: ReadonlyMap<Function, string> }).operations,
    );
  }

  get db(): any {
    if (!this.database) {
      throw new Error(`Service "${this.name}" has no database`);
    }
    return this.database;
  }

  get txManager(): TransactionManager<any, any> {
    if (!this.transactions) {
      throw new Error(`Service "${this.name}" has no database`);
    }
    return this.transactions;
  }

  get dataSource(): DrizzleDataSource<any> {
    if (this.definition.options.database && this.definition.options.database.ref === "workflows") {
      throw new Error(
        `Service "${this.name}" cannot use the business DBOS datasource with the workflows database`,
      );
    }
    if (!this.dependencies.dataSource) {
      throw new Error(`Service "${this.name}" has no DBOS datasource`);
    }
    return this.dependencies.dataSource;
  }

  construct<T>(Class: new () => T): T {
    return constructWithBinding(this, () => new Class());
  }

  /** Everything before `DBOS.launch`: services, repos, registration and `lifecycle.onStart`. */
  async initialize(): Promise<void> {
    if (this.initialized) {
      return;
    }
    this.initialized = true;
    try {
      await this.initializeResources();
    } catch (error) {
      try {
        await this.close();
      } catch (cleanupError) {
        this.logger.error({ error: cleanupError }, "Service startup cleanup failed");
      }
      throw error;
    }
  }

  private async initializeResources(): Promise<void> {
    const { options } = this.definition;
    const { config } = this.dependencies;
    const section = (config.services[this.name] ?? {}) as Record<string, unknown>;
    this.config = options.config ? options.config.parse(section) : section;
    this.env = resolveServiceEnv(this.name, options.env ?? {}, {
      environment: config.global.environment,
      roles: this.roles,
    });

    if (options.database !== false && (options.database || this.dependencies.databaseClient)) {
      const database = createServiceDatabase({
        name: this.name,
        config,
        options: options.database,
        models: this.definition.models,
        shared: this.dependencies.databaseClient,
        logger: this.logger,
        createPool: this.dependencies.createPool,
      });
      this.database = database.db;
      this.transactions = database.txManager;
      this.closeDatabase = database.close;
    }

    await this.createServices("infra");
    for (const [name, Repository] of Object.entries(this.definition.repositories ?? {})) {
      this.repos[name] = this.construct(Repository);
    }
    await this.createServices("domain");

    this.registerActions();
    this.registerHandlers();
    await this.registerWorkflows();
    await this.runHook(options.lifecycle?.onStart);
    this.hookStarted = true;
  }

  /** Servers start after `DBOS.launch` and the broker listener. */
  async startServers(): Promise<void> {
    try {
      for (const start of this.serverStarters) {
        const server = await start(this);
        if (server) {
          this.servers.push(server);
        }
      }
    } catch (error) {
      try {
        await this.close();
      } catch (cleanupError) {
        this.logger.error({ error: cleanupError }, "Server startup cleanup failed");
      }
      throw error;
    }
  }

  async ready(): Promise<void> {
    if (!this.schedulesStopped) {
      this.schedules ??= startServiceSchedules(this, this.definition.schedules ?? []);
    }
    await this.runHook(this.definition.options.lifecycle?.onReady);
  }

  /** Stops scheduled tasks and waits for started ticks; called before the broker and DBOS drain. */
  async stopSchedules(): Promise<void> {
    const schedules = this.schedules;
    this.schedules = undefined;
    this.schedulesStopped = true;
    await schedules?.close();
  }

  async stopServers(): Promise<void> {
    const servers = this.servers.splice(0).reverse();
    const errors: unknown[] = [];
    for (const server of servers) {
      try {
        await server.close();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) {
      throw new AggregateError(errors, `Service "${this.name}" server shutdown failed`);
    }
  }

  /** After servers stop: `onStop`, workflow deregistration and closing services in reverse order. */
  async close(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;
    const errors: unknown[] = [];
    const release = async (close: () => unknown | Promise<unknown>) => {
      try {
        await close();
      } catch (error) {
        errors.push(error);
      }
    };
    await release(() => this.stopSchedules());
    await release(() => this.stopServers());
    if (this.hookStarted) {
      await release(() => this.runHook(this.definition.options.lifecycle?.onStop));
    }
    for (const workflow of this.workflowInstances.splice(0).reverse()) {
      await release(() => workflow.onModuleDestroy());
    }
    for (const { factory, value } of this.started.splice(0).reverse()) {
      await release(() => factory.close?.(value));
    }
    await release(() => this.closeDatabase?.());
    if (errors.length) {
      throw new AggregateError(errors, `Service "${this.name}" shutdown failed`);
    }
  }

  async runUseCase<TInput, TResult>(
    UseCaseClass: UseCaseClass<TInput, TResult>,
    input: TInput,
  ): Promise<TResult> {
    const execute = () =>
      this.observers.run(
        {
          boundary: "kernel",
          operation: this.operationNames.get(UseCaseClass) ?? "kernel.script",
          service: this.name,
          phase: "body",
          correlationId: this.contexts.current()?.requestId,
        },
        async () => {
          const useCase = this.construct(UseCaseClass);
          if (UseCaseClass.errors !== "result") {
            return useCase.execute(input);
          }
          try {
            return await useCase.execute(input);
          } catch (error) {
            // An error in the `@TransactionalStep` body propagates out of it: DBOS rolls back the step transaction.
            if (inTransactionalStep()) {
              throw error;
            }
            if (!(error instanceof ValidationError) && !(error instanceof AuthorizationError)) {
              this.logger.error({ error }, `${UseCaseClass.name} failed`);
            }
            return (useCase as unknown as { handleError(error: unknown): TResult }).handleError(
              error,
            );
          }
        },
      );
    return UseCaseClass.readOnly || !this.transactions ? execute() : this.transactions.run(execute);
  }

  createContext(
    kind: ContextKind,
    fields: Partial<BaseServiceContext> & Record<string, unknown>,
  ): ServiceContext {
    const loaders: Record<string, unknown> = {};
    const context = {
      requestId: randomUUID(),
      requestTimestamp: Date.now(),
      scope: {} as ContextScope,
      ...fields,
      service: this.name,
      limits: new LimitsService(this.name),
      kind,
      loaders,
    } as ServiceContext;
    Object.defineProperty(context, "workflows", {
      enumerable: false,
      value: createWorkflowLaunchers(this.broker, this.name, () => context),
    });
    for (const [name, factory] of Object.entries(this.definition.loaders ?? {})) {
      let created: unknown;
      Object.defineProperty(loaders, name, {
        enumerable: true,
        get: () => {
          if (created === undefined) {
            created = factory({ repos: this.repos, services: this.services, ctx: context });
            trackLoader(created);
          }
          return created;
        },
      });
    }
    return context;
  }

  /** The workflow context is built from the input and the durable context on every start and recovery. */
  async workflowScope<T>(instance: object, args: unknown[], work: () => Promise<T>): Promise<T> {
    const input = args[0];
    const execution = args[1] as WorkflowExecutionContext | undefined;
    if (!execution?.scope) {
      throw new Error("Verified workflow execution context required");
    }
    const { scope, authorization } = execution;
    const metadata = (
      input as { context?: { requestId?: unknown; requestTimestamp?: unknown } } | null
    )?.context;
    const base = this.createContext("workflow", {
      requestId:
        typeof metadata?.requestId === "string"
          ? metadata.requestId
          : (DBOS.workflowID ?? randomUUID()),
      requestTimestamp:
        typeof metadata?.requestTimestamp === "number"
          ? metadata.requestTimestamp
          : (authorization?.admittedAt ?? (await DBOS.now())),
      scope: Object.freeze({
        instanceId: scope.instanceId,
        ...(scope.kind === "organization"
          ? { organizationId: scope.organizationId, projectId: scope.projectId }
          : {}),
      }),
      ...(authorization ? { user: Object.freeze({ id: authorization.subject }) } : {}),
      execution,
    });
    const context = await this.extend(base, (hooks) =>
      hooks.workflow?.(base, { input, execution, instance }),
    );
    return this.contexts.run(context, work);
  }

  /** Adds the hook fields to the base context; the context object stays the same. */
  async extend(
    base: ServiceContext,
    hook: (
      hooks: NonNullable<ServiceDefinition["options"]["context"]>,
    ) => Record<string, unknown> | Promise<Record<string, unknown>> | undefined,
  ): Promise<ServiceContext> {
    const hooks = this.definition.options.context;
    const extension = hooks ? await hook(hooks) : undefined;
    if (extension) {
      if (
        base.kind === "workflow" &&
        [
          "scope",
          "user",
          "adminContext",
          "operatorContext",
          "execution",
          "project",
          "call",
          "workflows",
        ].some((field) => Object.hasOwn(extension, field))
      ) {
        throw new Error("Workflow hooks cannot replace verified bindings");
      }
      Object.assign(base, extension);
    }
    return base;
  }

  private async callContext(
    kind: "action" | "event",
    params: unknown,
    call: BrokerCallContext,
  ): Promise<ServiceContext> {
    const admin = call.adminContext;
    const app = call.app;
    const delivery =
      kind === "event" ? (params as { event?: DomainEvent; events?: DomainEvent[] }) : undefined;
    const event = delivery?.event?.context ?? delivery?.events?.[0]?.context;
    if (
      delivery?.events?.some(
        ({ context }) =>
          context.instanceId !== event?.instanceId ||
          context.organizationId !== event?.organizationId,
      )
    ) {
      throw new Error("Mixed event scopes");
    }
    const scope: ContextScope = {
      ...(event?.instanceId ? { instanceId: event.instanceId } : {}),
      organizationId: app?.organizationId ?? admin?.organizationId ?? event?.organizationId,
      projectId: app?.projectId ?? admin?.project?.id ?? undefined,
    };
    const userId = admin?.user.id ?? delivery?.event?.context.userId;
    const base = this.createContext(kind, {
      requestId: call.correlationId ?? event?.correlationId ?? randomUUID(),
      scope,
      call,
      ...(userId ? { user: { id: userId } } : {}),
    });
    return this.extend(base, (hooks) => hooks.action?.(base, call));
  }

  private registerActions(): void {
    for (const Actions of this.definition.actions ?? []) {
      registerActionMethods(this.construct(Actions), this.broker, (method) => {
        return async (params, call) =>
          this.contexts.run(await this.callContext("action", params, call), () =>
            method(params, call),
          );
      });
    }
  }

  private registerHandlers(): void {
    for (const Handlers of this.definition.handlers ?? []) {
      registerEventHandlerMethods(this.construct(Handlers), this.broker, (method) => {
        return async (params, call) =>
          this.contexts.run(await this.callContext("event", params, call), () =>
            method(params, call),
          );
      });
    }
  }

  private async registerWorkflows(): Promise<void> {
    const declared = new Map(
      this.dependencies.declaration.workflows.map((workflow) => [workflow.name, workflow]),
    );
    const executes = this.dependencies.executesWorkflow ?? (() => true);
    for (const entry of this.definition.workflows ?? []) {
      const declaration = declared.get(entry.name);
      if (!declaration) {
        throw new Error(`Workflow ${entry.name} has no declaration`);
      }
      if (!executes(declaration)) {
        continue;
      }
      const loaded = await entry.load();
      assertWorkflowMatchesDeclaration(this.dependencies.declaration, loaded, declaration);
      const Workflow = loaded as unknown as new (configuredInstanceName?: string) => {
        onModuleInit(): void;
        onModuleDestroy(): void;
      };
      const instance = constructWithBinding(
        this,
        () => new Workflow(declaration.configName ?? declaration.className),
      );
      instance.onModuleInit();
      this.workflowInstances.push(instance);
    }
  }

  private async createServices(phase: "infra" | "domain"): Promise<void> {
    const factories = Object.entries(this.definition.options.services ?? {}).filter(
      ([, factory]) =>
        (factory.phase ?? "domain") === phase && roleMatches(factory.roles, this.roles),
    );
    for (const name of orderByDependencies(factories, this.name)) {
      const factory = this.definition.options.services![name]!;
      const missing = (factory.dependsOn ?? []).filter(
        (dependency) => !(dependency in this.services),
      );
      if (missing.length > 0) {
        throw new Error(
          `Service "${this.name}" factory "${name}" depends on ${missing.join(", ")}, ` +
            `which is not created in phase "${phase}" for roles ${this.roles.join(", ")}`,
        );
      }
      const value = await factory.create(this.dependenciesFor(phase));
      this.services[name] = value;
      this.started.push({ name, factory, value });
      await factory.start?.(value);
    }
  }

  private dependenciesFor(phase: "infra" | "domain"): DomainDependencies {
    return {
      name: this.name,
      config: this.config,
      env: this.env,
      environment: this.dependencies.config.global.environment,
      db: this.database,
      broker: this.broker,
      logger: this.logger,
      services: this.services,
      repos: phase === "domain" ? this.repos : {},
    };
  }

  private async runHook(hook: LifecycleHook | undefined): Promise<void> {
    if (!hook || !roleMatches(hook.roles, this.roles)) {
      return;
    }
    await this.contexts.run(this.createContext("lifecycle", {}), () =>
      Promise.resolve(hook.run(this.dependenciesFor("domain"))),
    );
  }
}

function trackLoader(loader: unknown): void {
  const session = CacheSession.current();
  if (!session || !loader || typeof loader !== "object") {
    return;
  }
  const candidates =
    typeof (loader as { clearAll?: unknown }).clearAll === "function"
      ? [loader]
      : Object.values(loader);
  for (const candidate of candidates) {
    if (
      candidate &&
      typeof candidate === "object" &&
      typeof (candidate as { clearAll?: unknown }).clearAll === "function"
    ) {
      session.loaders.add(candidate as { clearAll(): unknown });
    }
  }
}

/** Creation order within a phase by `dependsOn`; a cycle is a service configuration error. */
export function orderByDependencies(
  factories: readonly (readonly [string, ServiceFactory<any>])[],
  service: string,
): string[] {
  const byName = new Map(factories);
  const ordered: string[] = [];
  const state = new Map<string, "visiting" | "done">();
  const visit = (name: string, path: string[]) => {
    if (state.get(name) === "done") {
      return;
    }
    if (state.get(name) === "visiting") {
      throw new Error(`Service "${service}" has a service cycle: ${[...path, name].join(" -> ")}`);
    }
    state.set(name, "visiting");
    for (const dependency of byName.get(name)?.dependsOn ?? []) {
      if (byName.has(dependency)) {
        visit(dependency, [...path, name]);
      }
    }
    state.set(name, "done");
    ordered.push(name);
  };
  for (const [name] of factories) {
    visit(name, []);
  }
  return ordered;
}
