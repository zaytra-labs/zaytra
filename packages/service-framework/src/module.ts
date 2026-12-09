import {
  Inject,
  Injectable,
  Module,
  type DynamicModule,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import {
  getConfig,
  getRuntimeAssignment,
  runtimeExecutesWorkflow,
  type ServiceDeclaration,
} from "@zaytra/service-config";
import {
  BrokerModule,
  DATABASE_CLIENT,
  DBOS_DATASOURCE,
  getBrokerToken,
  type DatabaseClient,
  type DrizzleDataSource,
  type ServiceBroker,
} from "@zaytra/service-runtime";
import type { ServiceDefinition } from "./definition.js";
import { serviceServerStarters } from "./http.js";
import { ServiceHost } from "./runtime.js";

const hosts = new Set<ServiceHost>();

/**
 * Nest module of a service on `defineService`: the service broker and the runtime that Nest creates and
 * closes within its lifecycle. Servers are started by bootstrap after `DBOS.launch`.
 */
export function createServiceModule(
  definition: ServiceDefinition,
  declaration: ServiceDeclaration<string>,
): DynamicModule {
  const hostToken = Symbol.for(`zaytra.service-host.${definition.name}`);

  @Injectable()
  class ServiceHostLifecycle implements OnModuleInit, OnModuleDestroy {
    constructor(@Inject(hostToken) private readonly host: ServiceHost) {}
    async onModuleInit(): Promise<void> {
      hosts.add(this.host);
      await this.host.initialize();
    }
    async onModuleDestroy(): Promise<void> {
      hosts.delete(this.host);
      await this.host.close();
    }
  }

  @Module({})
  class ServiceFeatureModule {}

  return {
    module: ServiceFeatureModule,
    imports: [BrokerModule.forFeature({ serviceName: definition.name })],
    providers: [
      {
        provide: hostToken,
        inject: [
          getBrokerToken(definition.name),
          { token: DATABASE_CLIENT, optional: true },
          { token: DBOS_DATASOURCE, optional: true },
        ],
        useFactory: (
          broker: ServiceBroker,
          databaseClient: DatabaseClient | undefined,
          dataSource: DrizzleDataSource | undefined,
        ) => {
          const config = getConfig();
          const assignment = getRuntimeAssignment(config);
          return new ServiceHost(
            definition,
            {
              broker,
              config,
              roles: assignment.roles,
              declaration,
              ...(databaseClient ? { databaseClient } : {}),
              ...(dataSource ? { dataSource } : {}),
              executesWorkflow: (workflow) =>
                runtimeExecutesWorkflow(assignment, definition.name, workflow),
            },
            serviceServerStarters(definition, {
              global: config.global,
              config: config.services[definition.name],
            }),
          );
        },
      },
      ServiceHostLifecycle,
    ],
  };
}

/** Startup order: servers after `DBOS.launch` and the broker listener, then ready. */
export async function startServiceServers(): Promise<void> {
  for (const host of hosts) {
    await host.startServers();
  }
}

export async function markServicesReady(): Promise<void> {
  for (const host of hosts) {
    await host.ready();
  }
}

/** First shutdown step: new ticks do not start, started ones finish before the broker and DBOS drain. */
export async function stopServiceSchedules(): Promise<void> {
  const results = await Promise.allSettled([...hosts].map((host) => host.stopSchedules()));
  const errors = results.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
  if (errors.length) {
    throw new AggregateError(errors, "Service schedules failed to stop");
  }
}

/** Shutdown order: after the broker and DBOS drain, servers are closed before `onStop` and services. */
export async function stopServiceServers(): Promise<void> {
  const errors: unknown[] = [];
  for (const host of [...hosts].reverse()) {
    try {
      await host.stopServers();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) {
    throw new AggregateError(errors, "Service servers failed to stop");
  }
}
