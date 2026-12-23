import { BrokerModule } from "@zaytra/service-runtime";
import { InspectionActions } from "./api/InspectionActions.js";
import { Logger, Module } from "@nestjs/common";
import { getConfig } from "@zaytra/service-config";
import { Pool } from "pg";
import { WorkflowControlNestService } from "./workflow-control.nest-service.js";

import {
  createDatabase,
  WORKFLOW_CONTROL_DATABASE,
  type Database,
} from "./infrastructure/db/database.js";
import { Repository } from "./repositories/index.js";

export const WORKFLOW_CONTROL_DATABASE_CLIENT = Symbol("WORKFLOW_CONTROL_DATABASE_CLIENT");
export const WORKFLOW_CONTROL_LISTENER_CLIENT = Symbol("WORKFLOW_CONTROL_LISTENER_CLIENT");

function createWorkflowControlPool(applicationName: string, max: number, loggerName: string): Pool {
  const workflows = getConfig().workflows;
  if (!workflows) {
    throw new Error("Workflow configuration is required by workflow control");
  }
  const pool = new Pool({
    connectionString: workflows.dbos_database_url,
    max,
    application_name: applicationName,
  });
  const logger = new Logger(loggerName);
  pool.on("error", (error: Error) => {
    logger.error(
      { error, pool: applicationName },
      `PostgreSQL ${applicationName} pool connection failed`,
    );
  });
  return pool;
}

@Module({
  imports: [BrokerModule.forFeature({ serviceName: "workflow-control" })],
  providers: [
    InspectionActions,
    {
      provide: WORKFLOW_CONTROL_DATABASE,
      inject: [WORKFLOW_CONTROL_DATABASE_CLIENT],
      useFactory: (client: Pool) => createDatabase(client),
    },
    {
      provide: WORKFLOW_CONTROL_DATABASE_CLIENT,
      useFactory: (): Pool => {
        const workflows = getConfig().workflows;
        if (!workflows) {
          throw new Error("Workflow configuration is required by workflow control");
        }
        return createWorkflowControlPool(
          "zaytra-workflow-control",
          workflows.workflow_control_database_pool_size,
          "WorkflowControlDatabase",
        );
      },
    },
    {
      provide: WORKFLOW_CONTROL_LISTENER_CLIENT,
      useFactory: (): Pool =>
        createWorkflowControlPool(
          "zaytra-workflow-control-listeners",
          2,
          "WorkflowControlListenerDatabase",
        ),
    },
    {
      provide: Repository,
      inject: [
        WORKFLOW_CONTROL_DATABASE,
        WORKFLOW_CONTROL_DATABASE_CLIENT,
        WORKFLOW_CONTROL_LISTENER_CLIENT,
      ],
      useFactory: (db: Database, client: Pool, listenerClient: Pool) =>
        Repository.create(db, client, listenerClient),
    },
    WorkflowControlNestService,
  ],
  exports: [
    WORKFLOW_CONTROL_DATABASE_CLIENT,
    WORKFLOW_CONTROL_LISTENER_CLIENT,
    WORKFLOW_CONTROL_DATABASE,
    Repository,
  ],
})
export class WorkflowControlModule {}
