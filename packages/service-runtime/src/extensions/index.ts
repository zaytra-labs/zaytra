import { Module, type DynamicModule, type Provider, type InjectionToken } from "@nestjs/common";
export * from "./execution.js";
export * from "./security-signals.js";
import { runtimeLogger } from "./execution.js";
import {
  createSqlCounterServerExtension,
  isSqlCountHeaderEnabled,
  isSqlCounterEnabled,
} from "../database/sqlCounter.js";
import {
  ExecutionObservers,
  type ExecutionObserverOptions,
  isolateObserver,
  settleObserver,
} from "@zaytra/workflow-runtime";

export interface ServiceDescriptor {
  readonly service: string;
  readonly runtime: string;
  readonly roles: readonly string[];
  readonly operations: readonly string[];
  readonly resources?: readonly string[];
  readonly dependencies?: readonly string[];
}
export interface ServiceExtension {
  attach?(descriptor: ServiceDescriptor): void;
  start?(): void | Promise<void>;
  stop?(): void | Promise<void>;
  dispose?(): void | Promise<void>;
}
export const SERVICE_DESCRIPTOR = Symbol("SERVICE_DESCRIPTOR");
export const SERVICE_EXTENSIONS = Symbol("SERVICE_EXTENSIONS");

/** One owner per service module; repeated Nest lifecycle calls are harmless. */
export class ServiceExtensionLifecycle {
  private started = false;
  private starting?: Promise<void>;
  private stopping?: Promise<void>;
  private stopped = false;
  private readonly descriptor: ServiceDescriptor;
  private readonly extensions: readonly ServiceExtension[];
  constructor(descriptor: ServiceDescriptor, extensions: readonly ServiceExtension[] = []) {
    this.descriptor = Object.freeze({
      ...descriptor,
      roles: Object.freeze([...descriptor.roles]),
      operations: Object.freeze([...descriptor.operations]),
      resources: Object.freeze([...(descriptor.resources ?? [])]),
    });
    this.extensions = [...new Set(extensions)];
  }
  onModuleInit(): Promise<void> {
    if (this.started || this.stopped) {
      return this.starting ?? Promise.resolve();
    }
    this.started = true;
    this.starting = Promise.all(
      this.extensions.map(async (extension) => {
        isolateObserver(() => extension.attach?.(this.descriptor));
        await settleObserver(() => extension.start?.());
      }),
    ).then(() => {});
    return this.starting;
  }
  onApplicationShutdown(): Promise<void> {
    if (this.stopping) {
      return this.stopping;
    }
    this.stopped = true;
    this.stopping = (async () => {
      await this.starting;
      if (!this.started) {
        return;
      }
      await Promise.all(
        [...this.extensions].reverse().map(async (extension) => {
          await settleObserver(() => extension.stop?.());
          await settleObserver(() => extension.dispose?.());
        }),
      );
    })();
    return this.stopping;
  }
}

@Module({})
export class ServiceExtensionsModule {
  static forFeature(
    descriptor: ServiceDescriptor,
    extensions: readonly ServiceExtension[] = [],
  ): DynamicModule {
    @Module({})
    class FeatureExtensions {}
    const lifecycle = new ServiceExtensionLifecycle(descriptor, extensions);
    return {
      module: FeatureExtensions,
      providers: [
        {
          provide: SERVICE_DESCRIPTOR,
          useValue: Object.freeze({
            ...descriptor,
            roles: Object.freeze([...descriptor.roles]),
            operations: Object.freeze([...descriptor.operations]),
            resources: Object.freeze([...(descriptor.resources ?? [])]),
          }),
        },
        { provide: SERVICE_EXTENSIONS, useValue: Object.freeze([...extensions]) },
        { provide: ServiceExtensionLifecycle, useValue: lifecycle },
      ],
      exports: [SERVICE_DESCRIPTOR, SERVICE_EXTENSIONS],
    };
  }
}

/** Explicit interface decoration in DI. No proxy or SDK method patching. */
export interface ProviderFactoryExtension<T> {
  decorate(client: T, descriptor: Readonly<{ service: string; dependency: string }>): T;
}
export function createExtendedProvider<T>(
  client: T,
  descriptor: { service: string; dependency: string },
  extensions: readonly ProviderFactoryExtension<T>[] = [],
): T {
  const metadata = Object.freeze({ ...descriptor });
  return [...new Set(extensions)].reduce(
    (current, extension) => extension.decorate(current, metadata),
    client,
  );
}
export function getProviderExtensionsToken(dependency: string): symbol {
  return Symbol.for(`zaytra.provider-extensions.${dependency}`);
}
export function providerFactory<T>(options: {
  provide: InjectionToken;
  inject?: InjectionToken[];
  create: (...dependencies: any[]) => T;
  descriptor: { service: string; dependency: string };
  extensions?: readonly ProviderFactoryExtension<T>[];
  operations?: readonly (keyof T & string)[];
}): Provider {
  return {
    provide: options.provide,
    inject: [
      ...(options.inject ?? []),
      {
        token: getProviderExtensionsToken(
          `${options.descriptor.service}.${options.descriptor.dependency}`,
        ),
        optional: true,
      },
    ],
    useFactory: (...dependencies: any[]) => {
      const registered = dependencies.pop() as readonly ProviderFactoryExtension<T>[] | undefined;
      const client = createExtendedProvider(options.create(...dependencies), options.descriptor, [
        ...(options.extensions ?? []),
        ...(registered ?? []),
      ]);
      if (!options.operations?.length || !providerObservers) {
        return client;
      }
      const extensions = providerObservers({
        ...options.descriptor,
        operations: options.operations,
      });
      if (!extensions) {
        return client;
      }
      const observers = new ExecutionObservers(extensions);
      // Explicit interface facade; original client and its internal calls are untouched.
      const facade = {} as T;
      for (const operation of options.operations) {
        const method = client[operation];
        if (typeof method !== "function") {
          throw new Error("Invalid provider operation descriptor");
        }
        Object.defineProperty(facade, operation, {
          value: (...args: unknown[]) =>
            observers.run(
              {
                boundary: "dependency",
                ...options.descriptor,
                operation,
              },
              () => method.apply(client, args),
            ),
          enumerable: true,
        });
      }
      return facade;
    },
  };
}

/** Native plugins retain their framework lifecycle, including shutdown hooks. */
export interface ServerExtensions<TServer, TPlugin> {
  /** Native server logger implementation supplied by the composition root. */
  readonly logger?: any;
  readonly fastify?: readonly ((server: TServer) => void | Promise<unknown>)[];
  readonly graphql?: readonly TPlugin[];
}
const installedServerExtensions = new WeakMap<object, Map<Function, Promise<void>>>();
export async function installServerExtensions<TServer extends object>(
  server: TServer,
  plugins: readonly ((server: TServer) => void | Promise<unknown>)[] = [],
): Promise<void> {
  if (!plugins.length) {
    return;
  }
  let installed = installedServerExtensions.get(server);
  if (!installed) {
    installed = new Map();
    installedServerExtensions.set(server, installed);
  }
  for (const plugin of new Set(plugins)) {
    let installation = installed.get(plugin);
    if (!installation) {
      installation = Promise.resolve()
        .then(() => plugin(server))
        .then(() => {});
      installed.set(plugin, installation);
    }
    await installation;
  }
}

/** Explicit process composition. Factories consume these defaults only when no options are passed. */
export interface RuntimeServerDescriptor {
  service: string;
  surface: "admin" | "internal" | "public";
}
type RuntimeServerFactory = (descriptor: RuntimeServerDescriptor) => ServerExtensions<any, any>;
let runtimeServerFactory: RuntimeServerFactory | undefined;
const serviceServerFactories = new Map<string, RuntimeServerFactory>();
export function configureRuntimeServerExtensions(
  factory: RuntimeServerFactory,
  service?: string,
): () => void {
  if (service) {
    if (serviceServerFactories.has(service)) {
      throw new Error("Service server extensions already configured");
    }
    serviceServerFactories.set(service, factory);
    return () => {
      if (serviceServerFactories.get(service) === factory) {
        serviceServerFactories.delete(service);
      }
    };
  }
  if (runtimeServerFactory) {
    throw new Error("Runtime server extensions already configured");
  }
  runtimeServerFactory = factory;
  return () => {
    if (runtimeServerFactory === factory) {
      runtimeServerFactory = undefined;
    }
  };
}
export function runtimeServerExtensions<TServer, TPlugin>(
  descriptor: RuntimeServerDescriptor,
): ServerExtensions<TServer, TPlugin> {
  const extensions: ServerExtensions<TServer, TPlugin> =
    (serviceServerFactories.get(descriptor.service) ?? runtimeServerFactory)?.(
      Object.freeze({ ...descriptor }),
    ) ?? {};
  if (!isSqlCounterEnabled()) {
    return extensions;
  }
  // Diagnostic per-operation SQL counter: one counter per HTTP request of every server.
  return {
    ...extensions,
    fastify: [...(extensions.fastify ?? []), sqlCounterServerExtension(descriptor.service)],
  };
}

const sqlCounterServerExtensions = new Map<string, (server: any) => void>();
function sqlCounterServerExtension(service: string): (server: any) => void {
  let extension = sqlCounterServerExtensions.get(service);
  if (!extension) {
    extension = createSqlCounterServerExtension({
      service,
      // Production only logs the counts: the header would describe the backend to any client.
      header: isSqlCountHeaderEnabled(),
      log: (snapshot) =>
        (runtimeLogger() ?? console).info(
          { ...snapshot, sources: snapshot.sources.slice(0, 20) },
          "SQL statements per operation",
        ),
    });
    sqlCounterServerExtensions.set(service, extension);
  }
  return extension;
}

let providerObservers:
  | ((descriptor: {
      service: string;
      dependency: string;
      operations: readonly string[];
    }) => ExecutionObserverOptions | undefined)
  | undefined;
export function configureProviderObservers(
  factory: NonNullable<typeof providerObservers>,
): () => void {
  if (providerObservers) {
    throw new Error("Provider observers already configured");
  }
  providerObservers = factory;
  return () => {
    if (providerObservers === factory) {
      providerObservers = undefined;
    }
  };
}

export function providerExecutionExtensions(descriptor: {
  service: string;
  dependency: string;
  operations: readonly string[];
}): ExecutionObserverOptions | undefined {
  return providerObservers?.(
    Object.freeze({ ...descriptor, operations: Object.freeze([...descriptor.operations]) }),
  );
}

/** Explicit adapter for object-based async client interfaces, such as cache-manager. */
export function observeAsyncClient<T extends object>(
  client: T,
  descriptor: {
    service: string;
    dependency: string;
    operations: readonly (keyof T & string)[];
  },
): T {
  const extensions = providerExecutionExtensions(descriptor);
  if (!extensions) {
    return client;
  }
  const observers = new ExecutionObservers(extensions);
  const facade = { ...client };
  for (const operation of descriptor.operations) {
    const method = client[operation];
    if (typeof method !== "function") {
      throw new Error("Invalid async client operation descriptor");
    }
    Object.defineProperty(facade, operation, {
      enumerable: true,
      value: (...args: unknown[]) =>
        observers.run(
          {
            boundary: "dependency",
            service: descriptor.service,
            dependency: descriptor.dependency,
            operation,
          },
          () => method.apply(client, args),
        ),
    });
  }
  return facade;
}
