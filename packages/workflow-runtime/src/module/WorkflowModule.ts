import "../cache/TagChanges.js";
import { attachWorkflowObservers } from "../lifecycle/WorkflowObservers.js";
import {
  DynamicModule,
  Global,
  Module,
  OnApplicationBootstrap,
  OnModuleDestroy,
  Inject,
  Logger,
} from "@nestjs/common";
import { DBOS, type DLogger } from "@dbos-inc/dbos-sdk";
import { WorkflowRegistry } from "../registry/WorkflowRegistry.js";
import { WORKFLOW_CONFIG, WORKFLOW_REGISTRY } from "../registry/tokens.js";
import type { WorkflowModuleConfig } from "../core/types.js";
import { configureWorkflowExecution } from "../workflow/admission.js";
import { initializeWorkflowDatabase } from "./initializeWorkflowDatabase.js";

/**
 * Routes DBOS internal logs through the Nest logger, which the composition root overrides with the
 * runtime JSON logger; otherwise DBOS writes its own non-JSON console lines. DBOS passes entries as
 * strings and an error's stack (with its cause chain) in `metadata.stack`.
 */
function createDbosLogger(): DLogger {
  const logger = new Logger("DBOS");
  const text = (entry: unknown) => (typeof entry === "string" ? entry : String(entry));
  return {
    info: (entry) => logger.log(text(entry)),
    // DBOS debug output is internal chatter; keep it below the application debug level.
    debug: (entry) => logger.verbose(text(entry)),
    warn: (entry) => logger.warn(text(entry)),
    error: (entry, metadata) => {
      const error = entry instanceof Error ? entry : new Error(text(entry));
      if (!(entry instanceof Error) && metadata?.stack) error.stack = metadata.stack;
      logger.error({ error, operation: "dbos" }, error.message);
    },
  };
}

@Global()
@Module({})
export class WorkflowModule implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly detachObservers: () => void;
  constructor(
    @Inject(WORKFLOW_CONFIG) private readonly config: WorkflowModuleConfig,
    @Inject(WORKFLOW_REGISTRY) private readonly registry: WorkflowRegistry,
  ) {
    this.detachObservers = attachWorkflowObservers(config.extensions);
  }
  static forRoot(config: WorkflowModuleConfig): DynamicModule {
    configureWorkflowExecution(config);
    return {
      module: WorkflowModule,
      providers: [
        { provide: WORKFLOW_CONFIG, useValue: config },
        { provide: WORKFLOW_REGISTRY, useClass: WorkflowRegistry },
        { provide: WorkflowRegistry, useExisting: WORKFLOW_REGISTRY },
      ],
      exports: [WORKFLOW_REGISTRY, WorkflowRegistry],
    };
  }
  async onApplicationBootstrap(): Promise<void> {
    await initializeWorkflowDatabase(this.config);
    await this.registry.initializeQueues();
    if (!this.hasExecutors()) return;
    DBOS.setConfig({
      systemDatabaseUrl: this.config.dbosPooledDatabaseUrl ?? this.config.dbosDatabaseUrl,
      systemDatabaseListenerUrl: this.config.dbosPooledDatabaseUrl
        ? this.config.dbosDatabaseUrl
        : undefined,
      name: this.config.name!,
      systemDatabaseSchemaName: this.config.schema ?? "dbos",
      systemDatabasePoolSize: this.config.systemDatabasePoolSize,
      systemDatabasePollingConcurrency: this.config.systemDatabasePollingConcurrency,
      maxConcurrentQueueDispatches: this.config.maxConcurrentQueueDispatches,
      queuePollingBatchSize: this.config.queuePollingBatchSize,
      queuePollingCoalesceMs: this.config.queuePollingCoalesceMs,
      applicationVersion: this.config.applicationVersion ?? this.config.executionVersion,
      executorID: this.config.executorId,
      listenQueues: [...this.config.listenQueues],
      runAdminServer: false,
      runMigrations: false,
      logger: createDbosLogger(),
    });
    await DBOS.launch(
      this.config.conductor
        ? {
            conductorKey: this.config.conductor.key,
            conductorURL: this.config.conductor.url,
            conductorExecutorMetadata: {
              queues: this.config.listenQueues,
              executionVersion: this.config.applicationVersion ?? this.config.executionVersion,
              workflowDefinitions: this.config.declarations.flatMap((service) =>
                service.workflows
                  .filter((workflow) =>
                    workflow.execution === "direct"
                      ? this.config.apiServices.includes(service.service) ||
                        (this.config.worker &&
                          Object.entries(
                            this.config.workflowQueueApplications[workflow.name] ?? {},
                          ).some(
                            ([queue, application]) =>
                              application === this.config.name &&
                              this.config.listenQueues.includes(queue),
                          ))
                      : this.config.worker &&
                        this.config.listenQueues.includes(workflow.queue) &&
                        this.config.workflowQueueApplications[workflow.name]?.[workflow.queue] ===
                          this.config.name,
                  )
                  .map((workflow) => ({
                    service: service.service,
                    workflowName: "run",
                    workflowClassName: workflow.className,
                    configName: workflow.configName ?? workflow.className,
                    workerGroup: workflow.group,
                    queueName: workflow.queue,
                    execution: workflow.execution,
                    queueRoutes: this.config.workflowQueueApplications[workflow.name] ?? {},
                    operation: workflow.name,
                  })),
              ),
            },
          }
        : undefined,
    );
  }
  async onModuleDestroy(): Promise<void> {
    try {
      if (!this.hasExecutors() || !DBOS.isInitialized()) return;
      await DBOS.shutdown({ workflowCompletionTimeoutMS: this.config.drainTimeoutMs });
    } finally {
      this.detachObservers();
    }
  }
  private hasExecutors(): boolean {
    return (
      this.config.worker ||
      this.config.declarations.some(
        (service) =>
          this.config.apiServices.includes(service.service) &&
          service.workflows.some((w) => w.execution === "direct"),
      )
    );
  }
}
