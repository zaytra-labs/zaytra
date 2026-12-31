import { BrokerModule, businessPoolOptions } from "@zaytra/service-runtime";
import { InspectionActions } from "./api/InspectionActions.js";
import { Logger, Module, Inject, type OnModuleDestroy } from "@nestjs/common";
import { getConfig } from "@zaytra/service-config";
import { Pool } from "pg";
import { createDatabase, WORKFLOW_CONTROL_DATABASE } from "./infrastructure/db/database.js";

@Module({
  imports: [BrokerModule.forFeature({ serviceName: "workflow-control" })],
  providers: [
    InspectionActions,
    {
      provide: Pool,
      useFactory: () => {
        const workflows = getConfig().workflows;
        if (!workflows) {
          throw new Error("Workflow inspection requires a system database");
        }
        const pool = new Pool({
          ...businessPoolOptions,
          connectionString: workflows.dbos_database_url,
          max: workflows.workflow_control_database_pool_size,
          application_name: "zaytra-workflow-inspection",
        });
        const logger = new Logger("WorkflowInspection");
        pool.on("error", (error) => logger.error(error));
        return pool;
      },
    },
    { provide: WORKFLOW_CONTROL_DATABASE, inject: [Pool], useFactory: createDatabase },
  ],
})
export class WorkflowControlModule implements OnModuleDestroy {
  constructor(@Inject(Pool) private readonly pool: Pool) {}
  async onModuleDestroy() {
    await this.pool.end();
  }
}
