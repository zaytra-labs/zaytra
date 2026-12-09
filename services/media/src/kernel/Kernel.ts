import { Kernel as BaseKernel, consoleLogger } from "@zaytra/service-runtime";
import type {
  ServiceBroker,
  Logger,
  DatabaseClient,
  DrizzleDataSource,
} from "@zaytra/service-runtime";
import type { WorkflowRegistry } from "@zaytra/service-runtime";
import type { MediaKernelServices, RunScriptContext } from "./types";
import { Repository } from "../repositories/Repository.js";
import { BaseScript } from "./BaseScript.js";
import { createDatabase, type Database } from "../infrastructure/db/database.js";
import { getContextSafe, runWithContext, ServiceContext } from "../context/index.js";
import { Loader } from "../loaders/Loader.js";
import { UrlUploadActivity } from "../infrastructure/url-upload/UrlUploadActivity.js";

/**
 * Extended kernel for media microservice (singleton)
 */
export class Kernel extends BaseKernel<MediaKernelServices> {
  public readonly urlUploadActivity: UrlUploadActivity;
  private static instance: Kernel | null = null;

  public repository!: Repository;
  public db!: Database;
  public workflow!: WorkflowRegistry;

  private constructor(
    broker: ServiceBroker,
    logger: Logger,
    repository: Repository,
    workflow: WorkflowRegistry,
    db: Database,
  ) {
    super(broker, logger, { repository, workflow });
    this.repository = repository;
    this.workflow = workflow;
    this.db = db;
    this.urlUploadActivity = new UrlUploadActivity(db);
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
    const dbosDataSource = dataSource;
    const repository = await Repository.create({ db, dbosDataSource });

    this.instance = new Kernel(broker, consoleLogger, repository, workflow, db);
    return this.instance;
  }

  static getInstance(): Kernel {
    if (!this.instance) {
      throw new Error(
        "Kernel not initialized. Call Kernel.create(broker, workflow, dbClient) first.",
      );
    }
    return this.instance;
  }

  static isInitialized(): boolean {
    return this.instance !== null;
  }

  async close(): Promise<void> {
    await this.urlUploadActivity.close();
    Kernel.instance = null;
  }

  /**
   * Execute a class-based script.
   * Use @Transactional() decorator on execute() method for transaction support.
   */
  async runScript<TParams, TResult>(
    ScriptClass: new (services: MediaKernelServices) => BaseScript<TParams, TResult>,
    params: TParams,
    context?: RunScriptContext,
  ): Promise<TResult> {
    const script = new ScriptClass(this.services);
    if (context && !getContextSafe()) {
      return runWithContext(this.buildServiceContext(context), () =>
        this.observeScript(ScriptClass, context ?? {}, () => script.run(params)),
      );
    }
    return this.observeScript(ScriptClass, context ?? {}, () => script.run(params));
  }

  runWithWorkflowContext<T>(context: RunScriptContext, work: () => Promise<T>): Promise<T> {
    return runWithContext(this.buildServiceContext(context), work);
  }

  private buildServiceContext(context: RunScriptContext): ServiceContext {
    return new ServiceContext({
      requestId: context.requestId ?? "media-workflow",
      kernel: this,
      loaders: new Loader(this.repository, {
        projectId: context.projectId,
        organizationId: context.organizationId,
        userId: context.userId,
      }),
      locale: context.locale,
      project: {
        id: context.projectId,
        name: context.projectId,
        displayName: context.projectId,
        organizationId: context.organizationId,
        timezone: "UTC",
        email: null,
        defaultLocale: context.locale ?? "en",
        locales: [context.locale ?? "en"],
      },
      user: context.userId ? { id: context.userId, name: "workflow-user" } : undefined,
    });
  }
}

export type {
  MediaKernelServices,
  RunScriptContext,
  ScriptContext,
  TransactionScript,
} from "./types";
export { KernelError } from "./types";
export { BaseScript, type UserError } from "./BaseScript.js";
