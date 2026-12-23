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
import { drizzle } from "drizzle-orm/node-postgres";
import { Kernel } from "./kernel/Kernel.js";
import { OperationsActions } from "./actions.js";

import { OperationsNestService } from "./operations.nest-service.js";

@Module({
  imports: [BrokerModule.forFeature({ serviceName: "operations" })],
  providers: [
    ...(await loadWorkerProviders()),
    OperationsActions,

    {
      provide: Kernel,
      inject: [getBrokerToken("operations"), WORKFLOW_REGISTRY, DATABASE_CLIENT, DBOS_DATASOURCE],
      useFactory: (
        broker: ServiceBroker,
        workflow: WorkflowRegistry,
        dbClient: DatabaseClient,
        dataSource: DrizzleDataSource,
      ) => new Kernel(broker, workflow, drizzle({ client: dbClient }), dataSource),
    },
    OperationsNestService,
  ],
})
export class OperationsModule {}
