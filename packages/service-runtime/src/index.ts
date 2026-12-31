export { businessPoolOptions } from "./database/businessPoolOptions.js";
export {
  AdminContextAuthProvider,
  type AdminProviderContext,
} from "./broker/AdminContextAuthProvider.js";
export { Kernel } from "./Kernel";
export {
  attachServiceBinding,
  constructWithBinding,
  currentServiceBinding,
  serviceBindingOf,
  type ServiceBinding,
} from "./ServiceBinding.js";
export { NestLogger } from "./NestLogger";
export { BootstrapLogger } from "./BootstrapLogger";

// Re-export DBOS from @zaytra/workflow-runtime
export {
  DBOS,
  ConfiguredInstance,
  CommandResults,
  createCommandEffects,
  type CommandEffects,
  DBOSNonExistentWorkflowError,
  WorkflowResultUnavailableError,
} from "@zaytra/workflow-runtime";

export {
  TransactionManager,
  type TransactionalDatabase,
  Transactional,
  ReadOnly,
} from "./TransactionManager";
export {
  ActionRegistry,
  type ActionCallContext,
  type ActionHandler,
  type ActionMetadata,
} from "./broker/ActionRegistry";
export {
  type BrokerCaller,
  type BrokerAppContext,
  type BrokerCallContext,
  type BrokerCallOptions,
} from "./broker/BrokerCallContext";
export {
  eventWorkflowContext,
  type BrokerAdminContext,
  type BrokerWorkflowStartOptions,
} from "./broker/WorkflowAuthorization";
export {
  ServiceBroker,
  reviveWorkflowAuthorizationError,
  type ServiceBrokerOptions,
} from "./broker/ServiceBroker";
export { BrokerActions, registerActionMethods } from "./broker/BrokerActions";
export {
  throwIfBrokerAuthorizeDenied,
  type BrokerAuthorizeDeniedCode,
  type BrokerAuthorizeResult,
} from "./broker/BrokerAuthorizeResult";
export { EventHandlers, registerEventHandlerMethods } from "./broker/EventHandlers";
export { emitEvent } from "./broker/emitEvent";
export {
  BrokerWorkflows,
  type ContextualWorkflowInput,
  type DurableWorkflowContext,
} from "./broker/BrokerWorkflows";
export {
  AggregateUpdateWorkflow,
  type AggregateOperationPlanItem,
  type AggregateOperationRef,
  type AggregatePrevalidation,
} from "./workflows/AggregateUpdateWorkflow";
export { BrokerCoreModule, type BrokerCoreModuleOptions } from "./broker/BrokerCoreModule";
export { BrokerModule, type BrokerFeatureOptions } from "./broker/BrokerModule";
export {
  SERVICE_BROKER,
  SERVICE_NAME,
  BROKER_RUNTIME_OPTIONS,
  InjectBroker,
  getBrokerToken,
} from "./broker/tokens";
export { BrokerDirectory } from "./broker/BrokerDirectory";
export { BrokerHttpClient } from "./broker/BrokerHttpClient";
export { BrokerHttpServer } from "./broker/BrokerHttpServer";
export { BrokerManifestStore } from "./broker/BrokerManifestStore";
export { BrokerRuntimeRouter, operationService } from "./broker/BrokerRuntimeRouter";
export {
  BROKER_PROTOCOL_VERSION,
  BROKER_ACTION_PATH,
  BROKER_WORKFLOW_START_PATH,
  BROKER_MANIFEST_PATH,
  BROKER_READINESS_PATH,
  BrokerProtocolError,
  BrokerRouteError,
  BrokerTransportError,
  BrokerRemoteError,
  type BrokerRuntimeOptions,
  type BrokerActionInvocation,
  type BrokerWorkflowInvocation,
  type BrokerManifest,
  type BrokerWireError,
  type BrokerWireEnvelope,
  type BrokerWireResponse,
} from "./broker/BrokerRuntimeTypes";

// Workflow module - re-export from @zaytra/workflow-runtime
export {
  WorkflowModule,
  WorkflowRegistry,
  WORKFLOW_CONFIG,
  WORKFLOW_REGISTRY,
} from "@zaytra/workflow-runtime";

// Workflow types from @zaytra/workflow-runtime
export type {
  WorkflowHandle,
  WorkflowAuthorizationContext,
  WorkflowServiceScope,
  WorkflowExecutionContext,
  WorkflowTenantContext,
  WorkflowTenantInput,
  WorkflowStatusSimple,
  WorkflowQueueRateLimitOptions,
  WorkflowQueueConflictResolution,
  WorkflowQueueConfig,
  WorkflowQueueEnqueueOptions,
  WorkflowDuplicationPolicy,
  WorkflowStartOptions,
  WorkflowModuleConfig,
  DBOSWorkflowHandle,
  DBOSWorkflowStatus,
  WorkflowResult,
  WorkflowStatus,
  ScheduledTaskOptions,
  ScheduledTaskRun,
  ScheduledTaskSlot,
} from "@zaytra/workflow-runtime";

// Idempotency from @zaytra/workflow-runtime
export {
  buildIdempotencyKey,
  hashContent,
  type IdempotencyContext,
  type ClientIdempotencyContext,
  type WorkflowIdempotencyContext,
  type ContentIdempotencyContext,
} from "@zaytra/workflow-runtime";

// Kernel types
export {
  type Logger,
  type BaseKernelServices,
  type KernelServices,
  type TransactionScript,
  type ScriptContext,
  type ScriptResult,
  KernelError,
  consoleLogger,
} from "./types";

// Decorators - broker-specific decorators stay here
export {
  ZodSchema,
  ValidationError,
  Policy,
  getPolicyDeclarations,
  isWorkflowPolicyDeclaration,
  AuthorizationError,
  ProtectedResource,
  Action,
  ACTION_METADATA_KEY,
  BatchEventHandler,
  BATCH_EVENT_HANDLER_METADATA_KEY,
  EventHandler,
  EVENT_HANDLER_METADATA_KEY,
  contributions,
  resolveEventHandlerTypes,
  type ContributedEventTypes,
  type UserError,
  type Authorizable,
  type Authorizer,
  type AuthProvider,
  type AuthorizeParams,
  type BrokerAuthorizeParams,
  type ProtectedResourceAuthorizeParams,
  type AuthorizeOptions,
  type ProtectedResourceResolver,
  type ActionDecoratorMetadata,
  type BatchEventHandlerMetadata,
  type BatchEventHandlerParams,
  type EventHandlerMetadata,
  type EventHandlerOptions,
  type EventHandlerParams,
  type TypedEventHandlerDecorator,
} from "./decorators";

// Workflow decorators and base class from @zaytra/workflow-runtime
export {
  Workflow,
  WorkflowStep,
  SideEffectStep,
  ChildWorkflowStep,
  createTransactionalStep,
  inTransactionalStep,
  WORKFLOW_METADATA_KEY,
  WORKFLOW_STEP_METADATA_KEY,
  SIDE_EFFECT_STEP_METADATA_KEY,
  CHILD_WORKFLOW_STEP_METADATA_KEY,
  TRANSACTIONAL_STEP_METADATA_KEY,
  WORKFLOW_EXECUTION_SCOPE,
  TransactionalStepConfigurationError,
  DrizzleDataSource,
  runTransactionalStep,
  type WorkflowMetadata,
  type WorkflowDeclarationOptions,
  type WorkflowStepMetadata,
  type SideEffectStepMetadata,
  type ChildWorkflowStepMetadata,
  type TransactionalStepMetadata,
  type RunTransactionalStepOptions,
  type TransactionManagerLike,
  type TransactionConfig,
  type DurableStepResult,
  // Base class (broker-independent)
  BaseWorkflow,
  type WorkflowDescriptor,
  type WorkflowRegistrar,
} from "@zaytra/workflow-runtime";

// Resource discovery types
export {
  type ResourceAction,
  type ResourceActionDefinition,
  type ResourceDefinition,
  type ServiceResourceDeclaration,
  type GetResourcesParams,
  type GetResourcesResult,
  type AggregatedResources,
  type FlatResourceDefinition,
} from "./resources/types";

// Database module
export {
  DatabaseModule,
  DATABASE_CLIENT,
  DATABASE_CONNECTION_OPTIONS,
  DBOS_DATASOURCE,
  DBOS_DATASOURCE_POOL_MAX,
  DBOS_TRANSACTION_SCHEMA,
  InjectDatabaseClient,
  InjectDatabaseConnectionOptions,
  type DatabaseModuleOptions,
  type DatabaseClient,
  type DatabaseConnectionOptions,
  isUniqueViolation,
  observePoolErrors,
  SqlCounter,
  SQL_COUNTER_ENV,
  SQL_COUNT_HEADER,
  createSqlCounterServerExtension,
  currentSqlCounter,
  graphqlOperationName,
  instrumentPgPool,
  instrumentSqlClient,
  isSqlCountHeaderEnabled,
  isSqlCounterEnabled,
  runInSqlCounter,
  sqlSourceLabel,
  withSqlCounter,
  type SqlCounterSnapshot,
  type SqlSourceStats,
} from "./database";

// Workflow compatibility aliases and compensation context
export {
  Saga,
  SagaStep,
  SAGA_STEP_KEY,
  SAGA_DEFINITION_KEY,
  BaseSaga,
  BrokerSaga,
  SagaExecutionContext,
  sagaContextStorage,
  getSagaContext,
  commitWorkflowCompensations,
  DEFAULT_COMPENSATION_RETRY,
  DEFAULT_STEP_TIMEOUT_MS,
  // Error classes (unified)
  OperationException,
  RetryableError,
  FatalError,
  SideEffectNotAppliedError,
  StepExecutionError,
  StepTimeoutError,
  WorkflowCompensationError,
  // Helpers
  isRetryableError,
  isSideEffectNotAppliedError,
  toOperationError,
  withTimeout,
} from "./saga/index";

export type {
  // Unified contracts
  OperationError,
  OperationResult,
  RetryPolicy,
  ExecutedStep,
  SagaStepConfig,
  OnCompensationExhausted,
  CompensationFailure,
} from "./saga/index";

export {
  workflowMetadata,
  ExecutionObservers,
  isolateObserver,
  type ExecutionMetadata,
  type ExecutionStarted,
  type ExecutionCompleted,
  type ExecutionObserver,
  type ExecutionObserverOptions,
} from "@zaytra/workflow-runtime";
export * from "./extensions/index.js";
export * from "./extensions/http-transport.js";

export * from "./broker/BrokerTransportContext.js";

export {
  configureBrokerCorrelationSource,
  currentBrokerCorrelationId,
  currentBrokerTransportContext,
} from "./broker/BrokerInvocationContext.js";

export { createInfrastructureReader } from "./database/diagnostics.js";
export { AuthenticatedCipher } from "./crypto/AuthenticatedCipher.js";

export { listenToPostgresChannel } from "./database/listen.js";
export { loaderScope } from "./LoaderScope.js";

export {
  retryDurableOperation,
  retryCheckpointedOperation,
  isTransientOperationFailure,
} from "@zaytra/workflow-runtime";
export { PolicyStore } from "./PolicyStore.js";
