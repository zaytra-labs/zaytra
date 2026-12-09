/**
 * Internal platform API: used by bootstrap and the monorepo CLI. The public package
 * `zaytra/service` re-exports from here only the service author API (`packages/zaytra/src/service.ts`).
 */
export {
  defineService,
  defineServiceOptions,
  isServiceDefinition,
  service,
  type DomainDependencies,
  type InfraDependencies,
  type LifecycleHook,
  type LoaderFactory,
  type RoleFilter,
  type ServiceDefinition,
  type ServiceFactory,
  type ServiceOptions,
  type ServicePhase,
  type WorkflowEntry,
} from "./definition.js";
export {
  env,
  EnvValidationError,
  resolveServiceEnv,
  type EnvRequirement,
  type EnvSpec,
} from "./env.js";
export {
  ContextStore,
  type BaseServiceContext,
  type ContextHooks,
  type ContextKind,
  type ContextScope,
  type ServiceContext,
  type WorkflowCallOptions,
  type WorkflowContextSource,
  type WorkflowLauncher,
} from "./context.js";
export {
  ServiceActions,
  ServiceAggregateUpdateWorkflow,
  ServiceEventHandlers,
  ServiceSchedule,
  ServiceRepository,
  ServiceWorkflow,
  TransactionalStep,
  UseCase,
  runtimeOf,
  type UseCaseClass,
  type UseCaseErrors,
} from "./bases.js";
export {
  ServiceHost,
  orderByDependencies,
  type ServerStarter,
  type ServiceHostDependencies,
  type ServiceRuntime,
  type ServiceServer,
} from "./runtime.js";
export {
  assertWorkflowMatchesDeclaration,
  buildServiceDeclaration,
  workflowDeclarationOf,
} from "./declaration.js";
export {
  platformContributionRegistries,
  registerPlatformContributions,
  type ContributionRegistry,
} from "./registries.js";
export {
  createServiceModule,
  markServicesReady,
  startServiceServers,
  stopServiceSchedules,
  stopServiceServers,
} from "./module.js";
export type { AdminGraphqlOptions, AdminGraphqlResolvers } from "./graphql/options.js";
export {
  AdminContextAuthProvider,
  ServiceResolver,
  createServiceResolverRegistry,
  runtimeOfContext,
} from "./graphql/resolver.js";
export { startAdminGraphqlServer, type AdminGraphqlServerOptions } from "./graphql/server.js";
export {
  Cron,
  Interval,
  startServiceSchedules,
  type CronOptions,
  type ScheduleOptions,
} from "./schedules.js";
export type { ServiceDatabaseOptions } from "./database.js";
export { serviceServerStarters, serviceListenerPorts, type ServiceHttpOptions } from "./http.js";
