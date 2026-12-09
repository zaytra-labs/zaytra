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
import { ProjectNestService } from "./project.nest-service.js";
import { ProjectBrokerActions } from "./actions/index.js";

import { Kernel } from "./kernel/Kernel.js";
import { FileEventHandlers } from "./handlers/FileEventHandlers.js";

@Module({
  imports: [BrokerModule.forFeature({ serviceName: "project" })],
  providers: [
    ...(await loadWorkerProviders()),
    ProjectBrokerActions,
    {
      provide: Kernel,
      inject: [getBrokerToken("project"), WORKFLOW_REGISTRY, DATABASE_CLIENT, DBOS_DATASOURCE],
      useFactory: (
        broker: ServiceBroker,
        workflow: WorkflowRegistry,
        dbClient: DatabaseClient,
        dataSource: DrizzleDataSource,
      ) => Kernel.create(broker, workflow, dbClient, dataSource),
    },
    ProjectNestService,
    FileEventHandlers,
  ],
})
export class ProjectModule {}
