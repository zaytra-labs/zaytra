import {
  Kernel as BaseKernel,
  consoleLogger,
  type DatabaseClient,
  type Logger,
  type ServiceBroker,
  type WorkflowRegistry,
} from "@zaytra/service-runtime";
import { getContextSafe, runWithContext, ServiceContext } from "../context/index.js";
import { createDatabase, type Database } from "../infrastructure/db/database.js";
import { DataProtectionService } from "../infrastructure/secrets/DataProtectionService.js";
import { NotificationTemplateRenderer } from "../infrastructure/templates/NotificationTemplateRenderer.js";
import { TemplateDefinitionRegistry } from "../infrastructure/templates/TemplateDefinitionRegistry.js";
import { Loader } from "../loaders/Loader.js";
import { Repository } from "../repositories/Repository.js";
import { BaseScript } from "./BaseScript.js";
import type { NotificationKernelServices, RunScriptContext } from "./types.js";

export class Kernel extends BaseKernel<NotificationKernelServices> {
  private static instance: Kernel | null = null;

  readonly repository: Repository;
  readonly workflow: WorkflowRegistry;
  readonly definitions: TemplateDefinitionRegistry;
  readonly renderer: NotificationTemplateRenderer;
  readonly db: Database;

  private constructor(
    broker: ServiceBroker,
    logger: Logger,
    repository: Repository,
    workflow: WorkflowRegistry,
    definitions: TemplateDefinitionRegistry,
    renderer: NotificationTemplateRenderer,
    db: Database,
  ) {
    super(broker, logger, {
      repository,
      workflow,
      definitions,
      renderer,
    });
    this.repository = repository;
    this.workflow = workflow;
    this.definitions = definitions;
    this.renderer = renderer;
    this.db = db;
  }

  static create(
    broker: ServiceBroker,
    workflow: WorkflowRegistry,
    dbClient: DatabaseClient,
    masterKey: string,
  ): Kernel {
    if (this.instance) {
      return this.instance;
    }
    const db = createDatabase(dbClient);
    const protection = new DataProtectionService(masterKey);
    const repository = Repository.create({ db, protection });
    const definitions = TemplateDefinitionRegistry.fromServiceDeclarations();
    const renderer = new NotificationTemplateRenderer(definitions, repository.templates);
    this.instance = new Kernel(
      broker,
      consoleLogger,
      repository,
      workflow,
      definitions,
      renderer,
      db,
    );
    return this.instance;
  }

  static getInstance(): Kernel {
    if (!this.instance) {
      throw new Error("Notifications kernel is not initialized");
    }
    return this.instance;
  }

  static isInitialized(): boolean {
    return this.instance !== null;
  }

  async close(): Promise<void> {
    Kernel.instance = null;
  }

  async runScript<TParams, TResult>(
    ScriptClass: new (services: NotificationKernelServices) => BaseScript<TParams, TResult>,
    params: TParams,
    context?: RunScriptContext,
  ): Promise<TResult> {
    const script = new ScriptClass(this.services);
    if (context && !getContextSafe()) {
      const serviceContext = new ServiceContext({
        requestId: context.requestId ?? `workflow-${Date.now()}`,
        kernel: this,
        loaders: new Loader(this.repository, this.renderer),
        locale: context.locale,
        project: {
          id: context.projectId,
          name: context.projectId,
          displayName: context.displayName ?? context.projectId,
          organizationId: context.organizationId,
          timezone: context.timezone ?? "UTC",
          email: context.email ?? null,
          defaultLocale: context.defaultLocale ?? context.locale ?? "en",
          locales: [context.defaultLocale ?? context.locale ?? "en"],
        },
        user: context.userId
          ? { id: context.userId, name: "notification-workflow-user" }
          : undefined,
      });
      return runWithContext(serviceContext, () =>
        this.observeScript(ScriptClass, context ?? {}, () => script.run(params)),
      );
    }
    return this.observeScript(ScriptClass, context ?? {}, () => script.run(params));
  }
}

export type { NotificationKernelServices, RunScriptContext } from "./types.js";
