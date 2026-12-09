import type { DynamicModule, Type } from "@nestjs/common";
import { getConfig, getRuntimeAssignment } from "@zaytra/service-config";

import {
  getRegisteredService,
  type PlatformServiceDeclaration,
} from "@zaytra/service-config/platform";
import {
  buildServiceDeclaration,
  createServiceModule,
  isServiceDefinition,
  serviceListenerPorts,
  type ServiceDefinition,
} from "@zaytra/service-framework";
import { runtimeDeclaration as testDeclaration } from "./runtime-declaration.js";

/** A built-in service: a declaration and a Nest module with a single `*Module`. */
type NestRuntimeModule = {
  runtimeDeclaration: PlatformServiceDeclaration;
  loadServiceModule: () => Promise<Record<string, unknown>>;
};

/**
 * Bootstrap permanently supports two formats: the Nest entry of built-in services and
 * defineService of new services (a generated entry or an explicit ServiceDefinition).
 */
interface LoadedService {
  readonly definition?: ServiceDefinition;
  readonly loadDefinition?: () => Promise<ServiceDefinition>;
  readonly declaration: PlatformServiceDeclaration;
  readonly module: () => Promise<Type<unknown> | DynamicModule>;
}

/**
 * A service entry from the registry: the platform manifest and the project's
 * `.zaytra/build/project.json`. The test runtime `test` is built into bootstrap.
 */
async function loadRuntime(name: string): Promise<LoadedService> {
  if (name === "test") {
    return nestService(name, TEST_RUNTIME);
  }
  const unit = getRegisteredService(name);
  const loaded = (await import(unit.entryUrl)) as Partial<NestRuntimeModule> & {
    default?: unknown;
    loadGeneratedDeclaration?: (directory: string) => PlatformServiceDeclaration;
    loadServiceDefinition?: () => Promise<ServiceDefinition>;
    loadDynamicDeclaration?: ServiceDefinition["loadDynamicDeclaration"];
  };
  if (loaded.loadGeneratedDeclaration && loaded.loadServiceDefinition) {
    const staticDeclaration = loaded.loadGeneratedDeclaration(unit.assets);
    if (staticDeclaration.service !== name) {
      throw new Error(`Service "${name}" has a foreign generated declaration`);
    }
    // Only the lightweight dynamic declaration is imported before topology validation.
    const declaration = (await buildServiceDeclaration(
      {
        name,
        options: {},
        declaration: staticDeclaration,
        loadDynamicDeclaration: loaded.loadDynamicDeclaration,
      },
      getConfig(),
    )) as PlatformServiceDeclaration;
    let definition: Promise<ServiceDefinition> | undefined;
    const loadDefinition = () =>
      (definition ??= loaded.loadServiceDefinition!().then((value) => {
        if (!isServiceDefinition(value) || value.name !== name) {
          throw new Error(`Invalid generated service definition for ${name}`);
        }
        return { ...value, declaration };
      }));
    return {
      declaration,
      loadDefinition,
      module: async () => createServiceModule(await loadDefinition(), declaration),
    };
  }
  if (isServiceDefinition(loaded.default)) {
    return definedService(name, loaded.default);
  }
  if (!loaded.runtimeDeclaration || typeof loaded.loadServiceModule !== "function") {
    throw new Error(`Service "${name}" has an invalid bootstrap declaration`);
  }
  return nestService(name, loaded as NestRuntimeModule);
}

const TEST_RUNTIME: NestRuntimeModule = {
  runtimeDeclaration: testDeclaration,
  loadServiceModule: () => import("./test-action-proxy.module.js"),
};

function nestService(name: string, runtime: NestRuntimeModule): LoadedService {
  return {
    declaration: runtime.runtimeDeclaration,
    module: async () => {
      const loaded = await runtime.loadServiceModule();
      const modules = Object.entries(loaded).filter(([key]) => key.endsWith("Module"));
      if (modules.length !== 1) {
        throw new Error(`Service "${name}" has ambiguous module exports`);
      }
      return modules[0]![1] as Type<unknown>;
    },
  };
}

async function definedService(name: string, definition: ServiceDefinition): Promise<LoadedService> {
  if (definition.name !== name) {
    throw new Error(`Service "${name}" entry defines service "${definition.name}"`);
  }
  const declaration = (await buildServiceDeclaration(
    definition,
    getConfig(),
  )) as PlatformServiceDeclaration;
  return {
    definition,
    declaration,
    module: async () => createServiceModule(definition, declaration),
  };
}

const loaded = new Map<string, Promise<LoadedService>>();
function loadService(name: string): Promise<LoadedService> {
  let service = loaded.get(name);
  if (!service) {
    service = loadRuntime(name);
    loaded.set(name, service);
  }
  return service;
}

export async function loadServiceDeclarations(serviceNames: readonly string[]) {
  return Promise.all(serviceNames.map(async (name) => (await loadService(name)).declaration));
}

export async function loadServiceModules(
  serviceNames: readonly string[],
): Promise<(Type<unknown> | DynamicModule)[]> {
  return Promise.all(serviceNames.map(async (name) => (await loadService(name)).module()));
}

/** New services declare the listener explicitly; the others keep the previous port rules. */
export async function loadServicePortDeclarations(serviceNames: readonly string[]) {
  const config = getConfig();
  const roles = getRuntimeAssignment(config).roles;
  const ports = new Map<string, { name: string; port: number }[]>();
  for (const name of serviceNames) {
    const service = await loadService(name);
    const definition = service.definition ?? (await service.loadDefinition?.());
    if (definition) {
      ports.set(name, serviceListenerPorts(definition, config.services[name] ?? {}, roles));
    }
  }
  return ports;
}
