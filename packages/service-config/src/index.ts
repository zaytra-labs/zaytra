/**
 * @zaytra/service-config
 *
 * Centralized configuration management for Zaytra microservices.
 * Provides unified configuration loading from a single YAML file with:
 * - Zod runtime validation
 * - ENV variable substitution (${ENV_VAR} syntax)
 * - YAML anchors support for DRY configuration
 * - TypeScript type safety
 */

// Export types from schema
export type {
  Config,
  GlobalConfig,
  ServicesConfig,
  ServiceName,
  ServiceConfig,
  BaseService,
  DbConfig,
  S3Config,
  CasdoorConfig,
  WorkflowsConfig,
  PortsConfig,
  SecretsConfig,
  AdminConfig,
  AdminBrandingConfig,
  GatewayConfig,
  RuntimeName,
  BrokerEndpointConfig,
  RuntimeConfig,
  RuntimeRole,
  Environment,
  DeploymentMode,
} from "./schema.js";

// Export schemas for advanced use cases
export {
  ConfigSchema,
  ServiceConfigSchema,
  BaseServiceSchema,
  DbConfigSchema,
  S3ConfigSchema,
  CasdoorConfigSchema,
  WorkflowsConfigSchema,
  PortsConfigSchema,
  resolveIamHttpPort,
  SecretsConfigSchema,
  AdminConfigSchema,
  AdminBrandingSchema,
  GatewayConfigSchema,
  RuntimeNameSchema,
  BrokerEndpointConfigSchema,
  RuntimeConfigSchema,
  RuntimeRoleSchema,
  EnvironmentSchema,
  deploymentMode,
} from "./schema.js";

// Export the shared Zaytra YAML contract
export {
  parseConfigYaml,
  stringifyConfigYaml,
  collectPlaceholders,
  PLACEHOLDER_PATTERN,
} from "./yaml.js";

// Export configuration loader functions
export {
  getConfig,
  serviceHasRole,
  beginRuntimeShutdown,
  getGlobalConfig,
  getServiceConfig,
  resolveProjectRoot,
  resolveConfigPath,
  clearConfigCache,
} from "./configLoader.js";

export {
  resolveServiceRuntime,
  getRuntimeAssignment,
  runtimeHasRole,
  runtimeCanRepresent,
  getAssignedServiceNames,
  isLocalService,
  getLocalServiceNames,
  getRemoteServiceNames,
  getServiceBrokerEndpoint,
  validateRuntimeTopology,
} from "./runtime.js";

export type { ServiceRuntimeLocation, ResolvedServiceRuntime, RuntimeTopology } from "./runtime.js";

// Export helper functions
export { buildDbUrl, buildS3Config, isDevelopment, isLive, isSandbox } from "./helpers.js";

export * from "./declaration.js";
export * from "./aggregate-queue.js";
export * from "./workflow-execution.js";
export * from "./worker-groups.js";
export {
  resolveWorkflowAdmissionSecret,
  resolveWorkflowControlConfig,
  workflowConductorKey,
} from "./workflow-control.js";

export * from "./observability.js";
export {
  SANDBOX_ONLY_ENV_VARS,
  SANDBOX_ONLY_SERVICES,
  validateDeploymentMode,
} from "./deployment-mode.js";

export { CacheConfigSchema, type CacheConfig } from "./schema.js";
export {
  serviceSourceFiles,
  serviceSourceHash,
  declarationHash,
  readGeneratedServiceDeclaration,
  type GeneratedServiceMetadata,
} from "./generated-service.js";
export * from "./limits.js";
