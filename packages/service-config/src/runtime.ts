import type { Config, RuntimeConfig, RuntimeRole } from "./schema.js";

export type ServiceRuntimeLocation = "local" | "remote";
export interface ResolvedServiceRuntime {
  readonly serviceName: string;
  readonly configuredServiceName: string;
  readonly currentRuntime: string;
  readonly targetRuntime: string;
  readonly location: ServiceRuntimeLocation;
  readonly brokerBaseUrl: string;
}

function configuredName(config: Config, name: string): string {
  const matches = Object.entries(config.services).filter(
    ([key, service]) => key === name || service.broker_name === name,
  );
  if (matches.length !== 1) {
    throw new Error(`Service "${name}" is unknown or ambiguous`);
  }
  return matches[0]![0];
}

export function getRuntimeAssignment(
  config: Config,
  runtime = config.global.runtime,
): RuntimeConfig {
  const assignment = config.runtimes[runtime];
  if (!assignment) {
    throw new Error(`Runtime "${runtime}" has no assignment`);
  }
  return assignment;
}

export function runtimeHasRole(config: Config, role: RuntimeRole, service?: string): boolean {
  const assignment = getRuntimeAssignment(config);
  return (
    assignment.roles.includes(role) &&
    (!service || assignment.services.includes(configuredName(config, service)))
  );
}

export function runtimeCanRepresent(config: Config, runtime: string, service: string): boolean {
  const assignment = config.runtimes[runtime];
  return Boolean(
    assignment?.roles.length && assignment.services.includes(configuredName(config, service)),
  );
}

export function resolveServiceRuntime(config: Config, serviceName: string): ResolvedServiceRuntime {
  const configuredServiceName = configuredName(config, serviceName);
  const owners = Object.entries(config.runtimes).filter(
    ([, assignment]) =>
      assignment.roles.includes("api") && assignment.services.includes(configuredServiceName),
  );
  if (owners.length !== 1 || !owners[0]![1].broker) {
    throw new Error(
      `Service "${serviceName}" must have exactly one API owner with a broker endpoint`,
    );
  }
  const [targetRuntime, assignment] = owners[0]!;
  return {
    serviceName,
    configuredServiceName,
    currentRuntime: config.global.runtime,
    targetRuntime,
    location: targetRuntime === config.global.runtime ? "local" : "remote",
    brokerBaseUrl: assignment.broker!.base_url,
  };
}

export function isLocalService(config: Config, serviceName: string): boolean {
  return resolveServiceRuntime(config, serviceName).location === "local";
}
export function getAssignedServiceNames(config: Config): string[] {
  return [...getRuntimeAssignment(config).services];
}
/** Local API services, never worker or scheduler assignments. */
export function getLocalServiceNames(config: Config): string[] {
  return Object.keys(config.services).filter((name) => isLocalService(config, name));
}
export function getRemoteServiceNames(config: Config): string[] {
  return Object.keys(config.services).filter((name) => !isLocalService(config, name));
}
export function getServiceBrokerEndpoint(runtime: RuntimeConfig): URL {
  if (!runtime.broker) {
    throw new Error("Runtime has no API endpoint");
  }
  return new URL(runtime.broker.base_url);
}
export interface RuntimeTopology {
  readonly currentRuntime: string;
  readonly localServices: readonly string[];
  readonly assignedServices: readonly string[];
  readonly remoteServices: readonly string[];
  readonly brokerEndpoints: ReadonlyMap<string, string>;
}
export function validateRuntimeTopology(config: Config): RuntimeTopology {
  const assignment = getRuntimeAssignment(config);
  const brokerNames = new Map<string, string>();
  const brokerEndpoints = new Map<string, string>();
  for (const [name, runtime] of Object.entries(config.runtimes)) {
    for (const service of runtime.services) {
      if (!config.services[service]) {
        throw new Error(`Runtime "${name}" references unknown service "${service}"`);
      }
    }
    if (runtime.broker) {
      brokerEndpoints.set(name, runtime.broker.base_url);
    }
  }
  for (const [name, service] of Object.entries(config.services)) {
    for (const identity of new Set([name, service.broker_name ?? name])) {
      const previous = brokerNames.get(identity);
      if (previous && previous !== name) {
        throw new Error(
          `Broker service name "${identity}" belongs to both "${previous}" and "${name}"`,
        );
      }
      brokerNames.set(identity, name);
    }
    resolveServiceRuntime(config, name);
  }
  return Object.freeze({
    currentRuntime: config.global.runtime,
    localServices: Object.freeze(getLocalServiceNames(config)),
    assignedServices: Object.freeze([...assignment.services]),
    remoteServices: Object.freeze(getRemoteServiceNames(config)),
    brokerEndpoints,
  });
}
