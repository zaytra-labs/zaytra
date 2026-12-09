import { isLive, runtimeHasRole } from "@zaytra/service-config";
import { DynamicModule, Global, Module } from "@nestjs/common";
import { WORKFLOW_REGISTRY, type WorkflowRegistry } from "@zaytra/workflow-runtime";
import { ActionRegistry } from "./ActionRegistry";
import { BrokerDirectory } from "./BrokerDirectory.js";
import { BrokerHttpClient } from "./BrokerHttpClient.js";
import { BrokerHttpServer } from "./BrokerHttpServer.js";
import { BrokerManifestStore } from "./BrokerManifestStore.js";
import { BrokerRuntimeRouter } from "./BrokerRuntimeRouter.js";
import type { BrokerRuntimeOptions } from "./BrokerRuntimeTypes.js";
import { BROKER_RUNTIME_OPTIONS } from "./tokens.js";

export type BrokerCoreModuleOptions = BrokerRuntimeOptions;

@Global()
@Module({})
export class BrokerCoreModule {
  static forRoot(options: BrokerCoreModuleOptions): DynamicModule {
    const hasRemoteServices = Object.keys(options.config.runtimes).some(
      (name) => name !== options.config.global.runtime,
    );
    if (
      (isLive(options.config.global) || hasRemoteServices) &&
      (!options.authToken || !options.authTokens)
    ) {
      throw new Error(
        "ZAYTRA_BROKER_TOKEN and ZAYTRA_BROKER_TOKENS are required for distributed runtimes",
      );
    }
    return {
      module: BrokerCoreModule,
      providers: [
        { provide: BROKER_RUNTIME_OPTIONS, useValue: options },
        ActionRegistry,
        BrokerDirectory,
        BrokerManifestStore,
        {
          provide: BrokerHttpClient,
          useFactory: () => new BrokerHttpClient(options),
        },
        {
          provide: BrokerRuntimeRouter,
          inject: [BrokerHttpClient, BrokerManifestStore],
          useFactory: (client: BrokerHttpClient, manifests: BrokerManifestStore) =>
            new BrokerRuntimeRouter(options, client, manifests),
        },
        ...(runtimeHasRole(options.config, "api")
          ? [
              {
                provide: BrokerHttpServer,
                inject: [
                  BrokerDirectory,
                  ActionRegistry,
                  { token: WORKFLOW_REGISTRY, optional: true },
                ],
                useFactory: (
                  directory: BrokerDirectory,
                  actions: ActionRegistry,
                  workflows: WorkflowRegistry | null,
                ) => new BrokerHttpServer(options, directory, actions, workflows ?? null),
              },
            ]
          : []),
      ],
      exports: [
        ActionRegistry,
        BrokerDirectory,
        BrokerRuntimeRouter,
        BrokerManifestStore,
        ...(runtimeHasRole(options.config, "api") ? [BrokerHttpServer] : []),
      ],
    };
  }
}
