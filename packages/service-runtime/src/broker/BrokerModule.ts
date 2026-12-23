import { LimitsService } from "@zaytra/service-config";
import { BROKER_RUNTIME_OPTIONS } from "./tokens.js";
import type { BrokerRuntimeOptions } from "./BrokerRuntimeTypes.js";
import { DynamicModule, Module } from "@nestjs/common";
import { ActionRegistry } from "./ActionRegistry";
import { ServiceBroker, type ServiceBrokerOptions } from "./ServiceBroker";
import { SERVICE_BROKER, SERVICE_NAME, getBrokerToken } from "./tokens";
import { WORKFLOW_REGISTRY, type WorkflowRegistry } from "@zaytra/workflow-runtime";
import { BrokerRuntimeRouter } from "./BrokerRuntimeRouter.js";
import { BrokerDirectory } from "./BrokerDirectory.js";

export interface BrokerFeatureOptions extends ServiceBrokerOptions {}

// Cache brokers per application registry so independent Nest contexts cannot leak state.
const brokerInstances = new WeakMap<ActionRegistry, Map<string, ServiceBroker>>();

@Module({})
export class BrokerModule {
  static forFeature(options: BrokerFeatureOptions): DynamicModule {
    const { serviceName } = options;

    // Unique token for this service
    const brokerToken = getBrokerToken(serviceName);

    // Create unique module class for each serviceName
    @Module({})
    class BrokerFeatureModule {}

    return {
      module: BrokerFeatureModule,
      providers: [
        { provide: LimitsService, useFactory: () => new LimitsService(serviceName) },
        {
          provide: SERVICE_NAME,
          useValue: serviceName,
        },
        {
          // Unique token - prevents conflicts between services
          provide: brokerToken,
          useFactory: (
            registry: ActionRegistry,
            workflowRegistry: WorkflowRegistry | null,
            runtimeRouter: BrokerRuntimeRouter | null,
            directory: BrokerDirectory | null,
            runtimeOptions: BrokerRuntimeOptions | null,
          ) => {
            let applicationBrokers = brokerInstances.get(registry);
            if (!applicationBrokers) {
              applicationBrokers = new Map();
              brokerInstances.set(registry, applicationBrokers);
            }
            let broker = applicationBrokers.get(serviceName);
            if (!broker) {
              broker = new ServiceBroker(
                registry,
                {
                  ...options,
                  extensions:
                    options.extensions ?? runtimeOptions?.extensions?.(serviceName, registry),
                },
                workflowRegistry ?? null,
                runtimeRouter ?? undefined,
                directory ?? undefined,
              );
              applicationBrokers.set(serviceName, broker);
            }
            return broker;
          },
          inject: [
            ActionRegistry,
            { token: WORKFLOW_REGISTRY, optional: true },
            { token: BrokerRuntimeRouter, optional: true },
            { token: BrokerDirectory, optional: true },
            { token: BROKER_RUNTIME_OPTIONS, optional: true },
          ],
        },
        {
          // Alias for backward compatibility (deprecated)
          provide: SERVICE_BROKER,
          useExisting: brokerToken,
        },
      ],
      exports: [brokerToken, SERVICE_BROKER, SERVICE_NAME, LimitsService],
    };
  }
}
