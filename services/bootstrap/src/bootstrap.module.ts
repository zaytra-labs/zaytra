import { runtimeHasRole, getRuntimeAssignment } from "@zaytra/service-config";
import type { WorkflowModuleConfig } from "@zaytra/service-runtime";
import { Module, type DynamicModule, type Type } from "@nestjs/common";
import { ScheduleModule } from "@nestjs/schedule";
import {
  ServiceExtensionsModule,
  type ServiceDescriptor,
  type ServiceExtension,
  BrokerCoreModule,
  BrokerCoreModuleOptions,
  DatabaseModule,
  CacheModule,
  WorkflowModule,
  type DatabaseModuleOptions,
} from "@zaytra/service-runtime";

export interface BootstrapModuleOptions {
  extensions?: readonly {
    descriptor: ServiceDescriptor;
    extensions?: readonly ServiceExtension[];
  }[];
  broker: BrokerCoreModuleOptions;
  /** DBOS workflows configuration */
  workflows?: WorkflowModuleConfig;
  /** Shared database pool configuration */
  database: DatabaseModuleOptions;
  services: readonly (Type<unknown> | DynamicModule)[];
}

/**
 * BootstrapModule is the composition root for the NestJS application.
 * It imports BrokerCoreModule.forRoot() with the resolved configuration
 * and all service modules.
 *
 * Configuration is resolved synchronously before NestFactory.createApplicationContext()
 * in main.ts, then passed to this module via forRoot().
 */
@Module({})
export class BootstrapModule {
  static forRoot(options: BootstrapModuleOptions): typeof BootstrapModule {
    const assignment = getRuntimeAssignment(options.broker.config);
    const configuredExtensions = new Map(
      (options.extensions ?? []).map((entry) => [entry.descriptor.service, entry]),
    );
    const descriptors = assignment.services.map(
      (service) =>
        configuredExtensions.get(service) ?? {
          descriptor: {
            service,
            runtime: options.broker.config.global.runtime,
            roles: assignment.roles,
            operations: [
              "kernel.script",
              "transaction",
              ...(options.workflows?.declarations
                .find((entry) => entry.service === service)
                ?.workflows.map((entry) => entry.name) ?? []),
            ],
            resources: ["application", "zaytra-transactions"],
          },
          extensions: [],
        },
    );
    const imports = [
      ...descriptors.map(({ descriptor, extensions }) =>
        ServiceExtensionsModule.forFeature(descriptor, extensions),
      ),
      // Shared database pool - available to all services
      DatabaseModule.forRoot(options.database),
      CacheModule.forRoot(
        options.broker.config.cache,
        runtimeHasRole(options.broker.config, "scheduler"),
        options.database.db,
      ),
      ...(runtimeHasRole(options.broker.config, "scheduler") ? [ScheduleModule.forRoot()] : []),
      ...options.services,
      // Start the shared broker listener after local service lifecycle hooks.
      BrokerCoreModule.forRoot(options.broker),
    ];

    // Add WorkflowModule if workflows config is provided
    if (options.workflows) {
      imports.unshift(WorkflowModule.forRoot(options.workflows));
    }

    @Module({ imports })
    class DynamicBootstrapModule {}

    return DynamicBootstrapModule as unknown as typeof BootstrapModule;
  }
}
