import { AppScheduleDispatcher } from "./runtime/AppScheduleDispatcher.js";
import { ReceiverTokenMaintenanceScheduler } from "./http-ingress/ReceiverTokenMaintenanceScheduler.js";
import { AppsHttpIngress } from "./http-ingress/AppsHttpIngress.js";
import { AppHttpHostFactory } from "./http-ingress/AppHttpHostFactory.js";
import { AppInstallationReceiverTokenStore } from "./control-plane/AppInstallationReceiverTokenStore.js";
import { AppsWorkflowKernel } from "./workflows/AppsWorkflowKernel.js";
import { loadWorkerProviders } from "./worker-providers.js";
import { Module } from "@nestjs/common";
import {
  AppGraphQLServerFactory,
  AppsGraphQLIngress,
  AppSubgraphHost,
  AppSubgraphRegistry,
} from "@zaytra/app-graphql-runtime";
import {
  BrokerModule,
  DATABASE_CLIENT,
  DBOS_DATASOURCE,
  type DatabaseClient,
  type DrizzleDataSource,
} from "@zaytra/service-runtime";

import { AppsNestService } from "./apps.nest-service";
import { createDatabase } from "./infrastructure/db/database.js";
import { Repository } from "./repositories/Repository.js";
import { AppBrokerFacadeFactory } from "./runtime/AppBrokerFacadeFactory.js";
import { AppScheduleOutcomeStore } from "./runtime/AppScheduleOutcomeStore.js";
import { AppRuntimeRegistry } from "./runtime/AppRuntimeRegistry.js";
import { AppsRuntimeHost } from "./runtime/AppsRuntimeHost.js";
import { AppsRuntimeRouter } from "./runtime/AppsRuntimeRouter.js";
import { AppCapabilityContracts } from "./runtime/AppCapabilityContracts.js";
import {
  APP_INSTALLATION_CONTEXT_PROVIDER,
  DatabaseAppInstallationContextProvider,
} from "./runtime/AppInstallationContextProvider.js";
import { AppSecretResolverFactory } from "./runtime/AppSecretResolverFactory.js";
import { AppConfigurationResolverFactory } from "./runtime/AppConfigurationResolverFactory.js";
import { AppInstallationSecretStore } from "./control-plane/AppInstallationSecretStore.js";
import { AppInstallationStore } from "./control-plane/AppInstallationStore.js";

import { AppsPlatformActions } from "./control-plane/AppsPlatformActions.js";

@Module({
  imports: [BrokerModule.forFeature({ serviceName: "apps" })],
  providers: [
    ...(await loadWorkerProviders()),

    AppsNestService,
    AppsWorkflowKernel,
    AppBrokerFacadeFactory,
    AppRuntimeRegistry,
    AppCapabilityContracts,
    AppsRuntimeRouter,
    AppsRuntimeHost,
    {
      provide: Repository,
      inject: [DATABASE_CLIENT, DBOS_DATASOURCE],
      useFactory: (client: DatabaseClient, dataSource: DrizzleDataSource) =>
        Repository.create({
          db: createDatabase(client),
          dbosDataSource: dataSource,
        }),
    },
    AppInstallationStore,
    AppInstallationSecretStore,
    AppInstallationReceiverTokenStore,
    AppHttpHostFactory,
    AppsHttpIngress,
    ReceiverTokenMaintenanceScheduler,
    AppScheduleDispatcher,
    AppScheduleOutcomeStore,
    DatabaseAppInstallationContextProvider,
    AppSecretResolverFactory,
    AppConfigurationResolverFactory,

    AppsPlatformActions,
    AppGraphQLServerFactory,
    AppSubgraphHost,
    AppSubgraphRegistry,
    AppsGraphQLIngress,
    {
      provide: APP_INSTALLATION_CONTEXT_PROVIDER,
      useExisting: DatabaseAppInstallationContextProvider,
    },
  ],
  exports: [
    AppRuntimeRegistry,
    AppsRuntimeRouter,
    Repository,
    AppInstallationStore,
    AppSubgraphRegistry,
  ],
})
export class AppsModule {}
