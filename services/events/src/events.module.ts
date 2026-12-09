import { loadWorkerProviders } from "./worker-providers.js";
import { Module } from "@nestjs/common";
import {
  BrokerModule,
  DATABASE_CLIENT,
  DBOS_DATASOURCE,
  getBrokerToken,
  WORKFLOW_REGISTRY,
  type DatabaseClient,
  type DrizzleDataSource,
  type ServiceBroker,
  type WorkflowRegistry,
} from "@zaytra/service-runtime";
import { Kernel } from "./kernel/Kernel.js";
import { EventsBrokerActions } from "./actions";
import { CleanupScheduler } from "./CleanupScheduler.js";
import { EventsNestService } from "./events.nest-service.js";

@Module({
  imports: [BrokerModule.forFeature({ serviceName: "events" })],
  providers: [
    ...(await loadWorkerProviders()),
    EventsBrokerActions,
    CleanupScheduler,
    {
      provide: Kernel,
      inject: [getBrokerToken("events"), WORKFLOW_REGISTRY, DATABASE_CLIENT, DBOS_DATASOURCE],
      useFactory: (
        broker: ServiceBroker,
        workflow: WorkflowRegistry,
        dbClient: DatabaseClient,
        dataSource: DrizzleDataSource,
      ) => Kernel.create(broker, workflow, dbClient, dataSource),
    },
    EventsNestService,
  ],
})
export class EventsModule {}
