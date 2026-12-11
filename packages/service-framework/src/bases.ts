import {
  AggregateUpdateWorkflow,
  BrokerWorkflows,
  attachServiceBinding,
  createTransactionalStep,
  serviceBindingOf,
  type ContextualWorkflowInput,
  type Logger,
  type ServiceBroker,
  type TransactionConfig,
  type TransactionManager,
} from "@zaytra/service-runtime";
import type { ServiceContext } from "./context.js";
import type { ServiceRuntime } from "./runtime.js";

/** The runtime to which the platform bound the object at creation. */
export function runtimeOf(instance: object): ServiceRuntime {
  const binding = serviceBindingOf(instance) as ServiceRuntime | undefined;
  if (!binding) {
    throw new Error(
      `${instance.constructor.name} must be created by the service platform, not with new`,
    );
  }
  return binding;
}

/** Shared access to service dependencies for all base classes. */
abstract class ServiceMember {
  constructor() {
    attachServiceBinding(this);
  }
  protected get repos(): Record<string, any> {
    return runtimeOf(this).repos;
  }
  protected get services(): Record<string, any> {
    return runtimeOf(this).services;
  }
  protected get broker(): ServiceBroker {
    return runtimeOf(this).broker;
  }
  protected get logger(): Logger {
    return runtimeOf(this).logger;
  }
  protected get config(): Record<string, any> {
    return runtimeOf(this).config;
  }
  protected get ctx(): ServiceContext {
    return runtimeOf(this).contexts.require();
  }
  /** Executes the use case: transaction, observability and the error contract are in the platform. */
  protected useCase<TInput, TResult>(
    UseCaseClass: UseCaseClass<TInput, TResult>,
    input: TInput,
  ): Promise<TResult> {
    return runtimeOf(this).runUseCase(UseCaseClass, input);
  }
}

export type UseCaseErrors = "throw" | "result";

export interface UseCaseClass<TInput = any, TResult = any> {
  new (): UseCase<TInput, TResult>;
  /** Without a transaction, like `executeScriptReadOnly`. */
  readonly readOnly?: boolean;
  /**
   * `throw` — the error goes to the caller. `result` — the error is turned into the result of
   * `handleError()` inside the transaction, like `BaseScript.run()`.
   */
  readonly errors?: UseCaseErrors;
}

/** Use case: a single business operation. Runs in a transaction by default. */
export abstract class UseCase<TInput = unknown, TResult = unknown> extends ServiceMember {
  static readOnly = false;
  static errors: UseCaseErrors = "throw";

  abstract execute(input: TInput): Promise<TResult>;

  /** For `errors: "result"`: a result instead of the error. By default the error is rethrown. */
  protected handleError(error: unknown): TResult {
    throw error;
  }
}

/** Service repository: a transaction-aware connection, the context and `infra` phase services. */
export abstract class ServiceRepository extends ServiceMember {
  /** Needed by `@Transactional()` and `@ReadOnly()`. */
  get txManager(): TransactionManager<any, any> {
    return runtimeOf(this).txManager;
  }

  /** The active transaction or the pool; all queries go through it. */
  protected get connection(): any {
    return this.txManager.getConnection();
  }

  /** The service's Drizzle database without a transaction. */
  protected get db(): any {
    return runtimeOf(this).db;
  }
}

/** Service broker actions: methods with `@Action` are registered by the platform. */
export abstract class ServiceActions extends ServiceMember {}

/** Service event handlers: methods with `@EventHandler` are registered by the platform. */
export abstract class ServiceEventHandlers extends ServiceMember {}

/** Scheduled tasks: the context, the broker and dependencies are available on every tick. */
export abstract class ServiceSchedule extends ServiceMember {}

/** Service workflow. The body runs in the service context restored from the input. */
export abstract class ServiceWorkflow<TInput = unknown, TOutput = unknown> extends BrokerWorkflows<
  TInput,
  TOutput
> {
  constructor(configuredInstanceName?: string) {
    super(undefined, configuredInstanceName);
  }
  /** The `services.<name>` section of `zaytra.yml`, parsed by the `config` schema of the service. */
  protected get config(): Record<string, any> {
    return runtimeOf(this).config;
  }
  protected get repos(): Record<string, any> {
    return runtimeOf(this).repos;
  }
  protected get services(): Record<string, any> {
    return runtimeOf(this).services;
  }
  protected get ctx(): ServiceContext {
    return runtimeOf(this).contexts.require();
  }
  protected useCase<TUseCaseInput, TResult>(
    UseCaseClass: UseCaseClass<TUseCaseInput, TResult>,
    input: TUseCaseInput,
  ): Promise<TResult> {
    return runtimeOf(this).runUseCase(UseCaseClass, input);
  }
}

/** Service `AggregateUpdateWorkflow`: the same access as `ServiceWorkflow`. */
export abstract class ServiceAggregateUpdateWorkflow<
  TInput extends ContextualWorkflowInput,
  TOperation,
  TOperationResult,
  TChanges,
  TOutput,
> extends AggregateUpdateWorkflow<TInput, TOperation, TOperationResult, TChanges, TOutput> {
  constructor(configuredInstanceName?: string) {
    super(undefined, configuredInstanceName);
  }
  /** The `services.<name>` section of `zaytra.yml`, parsed by the `config` schema of the service. */
  protected get config(): Record<string, any> {
    return runtimeOf(this).config;
  }
  protected get repos(): Record<string, any> {
    return runtimeOf(this).repos;
  }
  protected get services(): Record<string, any> {
    return runtimeOf(this).services;
  }
  protected get ctx(): ServiceContext {
    return runtimeOf(this).contexts.require();
  }
  protected useCase<TUseCaseInput, TResult>(
    UseCaseClass: UseCaseClass<TUseCaseInput, TResult>,
    input: TUseCaseInput,
  ): Promise<TResult> {
    return runtimeOf(this).runUseCase(UseCaseClass, input);
  }
}

/**
 * A write to the service DB together with the DBOS checkpoint. The transaction and the datasource are taken from the workflow
 * runtime, so the service does not need its own `TransactionalStep`.
 */
export function TransactionalStep(
  options: { name?: string; isolationLevel?: TransactionConfig["isolationLevel"] } = {},
): MethodDecorator {
  return createTransactionalStep<object>({
    ...options,
    txManager: (self) => runtimeOf(self).txManager,
    dataSource: (self) => runtimeOf(self).dataSource,
  });
}
