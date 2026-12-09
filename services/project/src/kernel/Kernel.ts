import { observeAsyncClient } from "@zaytra/service-runtime";
import { Kernel as BaseKernel, consoleLogger } from "@zaytra/service-runtime";
import type {
  ServiceBroker,
  DatabaseClient,
  DrizzleDataSource,
  Logger,
} from "@zaytra/service-runtime";
import type { WorkflowRegistry } from "@zaytra/service-runtime";
import type { ProjectKernelServices, RunScriptContext } from "./types.js";
import { Repository } from "../repositories/Repository.js";
import { BaseScript } from "./BaseScript.js";
import { NameResolver } from "../cache/index.js";
import { createDatabase } from "../infrastructure/db/database.js";
import { getContextSafe, runWithContext, ServiceContext } from "../context/index.js";
import { Loader } from "../loaders/Loader.js";

/**
 * Extended kernel for project microservice (singleton)
 */
export class Kernel extends BaseKernel<ProjectKernelServices> {
  private static instance: Kernel | null = null;

  public repository!: Repository;

  public workflow!: WorkflowRegistry;

  public nameResolver!: NameResolver;

  private constructor(
    broker: ServiceBroker,
    logger: Logger,
    repository: Repository,
    workflow: WorkflowRegistry,
    nameResolver: NameResolver,
  ) {
    super(broker, logger, { repository, workflow, nameResolver });
    this.repository = repository;
    this.workflow = workflow;
    this.nameResolver = nameResolver;
  }

  static async create(
    broker: ServiceBroker,
    workflow: WorkflowRegistry,
    dbClient: DatabaseClient,
    dataSource: DrizzleDataSource,
  ): Promise<Kernel> {
    if (this.instance) {
      return this.instance;
    }

    const db = createDatabase(dbClient);
    const repository = await Repository.create({
      db,
      dbosDataSource: dataSource,
    });

    const nameResolver = new NameResolver();

    this.instance = new Kernel(broker, consoleLogger, repository, workflow, nameResolver);
    return this.instance;
  }

  static getInstance(): Kernel {
    if (!this.instance) {
      throw new Error("Kernel not initialized. Call Kernel.create(broker) first.");
    }
    return this.instance;
  }

  static isInitialized(): boolean {
    return this.instance !== null;
  }

  async close(): Promise<void> {
    if (this.repository) {
      await this.repository.close();
    }
    Kernel.instance = null;
  }

  /**
   * Execute a class-based script with automatic transaction management
   */
  async runScript<TParams, TResult>(
    ScriptClass: new (services: ProjectKernelServices) => BaseScript<TParams, TResult>,
    params: TParams,
    context?: RunScriptContext,
  ): Promise<TResult> {
    const txManager = this.services.repository?.txManager;

    const execute = async (): Promise<TResult> => {
      const script = new ScriptClass(this.services);
      return this.observeScript(ScriptClass, context ?? {}, () => script.run(params));
    };

    const readOnly = (ScriptClass as typeof ScriptClass & { readOnly?: boolean }).readOnly;
    const run = () => (txManager && !readOnly ? txManager.run(execute) : execute());
    if (context && !getContextSafe()) {
      return runWithContext(this.buildServiceContext(context), run);
    }
    return run();
  }

  runWithWorkflowContext<T>(context: RunScriptContext, work: () => Promise<T>): Promise<T> {
    return runWithContext(this.buildServiceContext(context), work);
  }

  private buildServiceContext(context: RunScriptContext): ServiceContext {
    return new ServiceContext({
      requestId: context.requestId,
      kernel: this,
      loaders: new Loader(this.repository),
      projectName: context.projectId,
      locale: context.locale,
      user: context.userId ? { id: context.userId } : undefined,
    });
  }
}

export type { ProjectKernelServices, ScriptContext, TransactionScript } from "./types.js";
export { KernelError } from "./types.js";
export { BaseScript } from "./BaseScript.js";
export { type UserError } from "@zaytra/service-runtime";
