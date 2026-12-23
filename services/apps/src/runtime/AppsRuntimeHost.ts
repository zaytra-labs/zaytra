import { KernelError } from "@zaytra/service-runtime";
import { AppHttpHostFactory } from "../http-ingress/AppHttpHostFactory.js";
import { AppsHttpIngress } from "../http-ingress/AppsHttpIngress.js";
import { isLive, serviceHasRole } from "@zaytra/service-config";
import { Inject, Injectable, Logger, OnModuleInit, OnApplicationShutdown } from "@nestjs/common";
import {
  AppManifestSchema,
  adminWritableSecretNames,
  type AppDeploymentConfig,
  type ZaytraAppDefinition,
} from "@zaytra/app-sdk";
import { AppSubgraphHost, type HostedAppDefinition } from "@zaytra/app-graphql-runtime";
import {
  runtimeServerExtensions,
  DATABASE_CLIENT,
  DBOS_DATASOURCE,
  type DrizzleDataSource,
  InjectBroker,
  type DatabaseClient,
  type ServiceBroker,
} from "@zaytra/service-runtime";
import { getServiceConfig } from "@zaytra/service-config";
import { AppBrokerFacadeFactory } from "./AppBrokerFacadeFactory.js";
import { AppConfigurationResolverFactory } from "./AppConfigurationResolverFactory.js";
import { AppContextRunner } from "./AppContextRunner.js";
import { AppRuntimeRegistry } from "./AppRuntimeRegistry.js";
import { Repository } from "../repositories/Repository.js";
import { admitApp, appInventory } from "./app-admission.js";
import { discoverApps, withdrawnApps } from "./app-discovery.js";
import { AppCapabilityContracts } from "./AppCapabilityContracts.js";
import {
  APP_INSTALLATION_CONTEXT_PROVIDER,
  type PlatformAppInstallationContextProvider,
} from "./AppInstallationContextProvider.js";
import { getExternallyRoutableActions } from "./AppManifestContracts.js";
import { AppSecretResolverFactory } from "./AppSecretResolverFactory.js";
import { AppScheduleOutcomeStore } from "./AppScheduleOutcomeStore.js";

interface AppsServiceConfig {
  readonly applications?: Record<string, Partial<AppDeploymentConfig>>;
}

@Injectable()
export class AppsRuntimeHost implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(AppsRuntimeHost.name);
  private readonly contextRunners = new Map<string, AppContextRunner>();
  private started = false;
  private starting?: Promise<void>;

  constructor(
    @InjectBroker("apps") private readonly broker: ServiceBroker,
    @Inject(DATABASE_CLIENT)
    private readonly databaseClient: DatabaseClient,
    @Inject(AppBrokerFacadeFactory)
    private readonly brokerFactory: AppBrokerFacadeFactory,
    @Inject(AppRuntimeRegistry)
    private readonly registry: AppRuntimeRegistry,
    @Inject(AppSecretResolverFactory)
    private readonly secretResolverFactory: AppSecretResolverFactory,
    @Inject(AppConfigurationResolverFactory)
    private readonly configurationResolverFactory: AppConfigurationResolverFactory,
    @Inject(AppHttpHostFactory) private readonly httpFactory: AppHttpHostFactory,
    @Inject(AppsHttpIngress) private readonly httpIngress: AppsHttpIngress,
    @Inject(AppSubgraphHost)
    private readonly subgraphHost: AppSubgraphHost,
    @Inject(APP_INSTALLATION_CONTEXT_PROVIDER)
    private readonly installations: PlatformAppInstallationContextProvider,
    @Inject(DBOS_DATASOURCE)
    private readonly transactionDataSource: DrizzleDataSource,
    @Inject(AppCapabilityContracts)
    private readonly contracts: AppCapabilityContracts,
    @Inject(AppScheduleOutcomeStore)
    private readonly scheduleOutcomes: AppScheduleOutcomeStore,
    @Inject(Repository)
    private readonly repository: Repository,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.start();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.stop();
  }

  isReady(): boolean {
    return this.started;
  }

  start(): Promise<void> {
    if (!this.starting) {
      this.starting = this.startOnce();
    }
    return this.starting;
  }

  private async startOnce(): Promise<void> {
    if (this.started) {
      return;
    }

    const apps = await discoverApps();
    this.validateDefinitions(apps.map(({ definition }) => definition));
    await this.revokeWithdrawnApps();

    try {
      for (const hosted of apps) {
        const { definition } = hosted;
        const config = this.resolveConfig(definition);
        if (config.enabled && config.mode === "live" && definition.sandboxOnly) {
          throw new Error(
            `Sandbox-only App "${definition.manifest.code}" must be disabled in ${config.environment}`,
          );
        }
        if (!config.enabled) {
          this.logger.log(`Skipping disabled App "${definition.manifest.code}"`);
          continue;
        }

        try {
          const { manifest } = definition;
          const approval = admitApp(manifest, config.approval, config.mode === "live");
          await this.startDefinition(hosted, config);
          this.logger.log({ inventory: appInventory(manifest, approval) }, "App admitted");
        } catch (error) {
          await this.failDefinition(definition, error);
          if (config.required) {
            throw error;
          }
          this.logger.error(`Optional App "${definition.manifest.code}" failed to start`, error);
        }
      }
      this.started = true;
    } catch (error) {
      await this.rollback();
      throw error;
    }
  }

  /** Runs on every start, so a withdrawal is complete even after a failed attempt. */
  private async revokeWithdrawnApps(): Promise<void> {
    for (const appCode of withdrawnApps()) {
      const revoked = await this.repository.txManager.run(() =>
        this.repository.secret.revokeApp(appCode),
      );
      this.logger.log({ app: appCode, revoked }, "App withdrawn: its credentials are revoked");
    }
  }

  async stop(): Promise<void> {
    const runtimes = [...this.registry.list()].reverse();
    const errors: Error[] = [];
    for (const runtime of runtimes) {
      const appCode = runtime.definition.manifest.code;
      try {
        if (runtime.status === "READY" || runtime.status === "STARTING") {
          await this.subgraphHost.stop(appCode);
          await runtime.app.stop();
        }
      } catch (error) {
        const stopError = error instanceof Error ? error : new Error(String(error));
        errors.push(stopError);
        this.logger.error(`Failed to stop App "${appCode}"`, stopError);
      } finally {
        try {
          await this.brokerFactory.release(appCode, this.broker);
        } catch (error) {
          const releaseError = error instanceof Error ? error : new Error(String(error));
          errors.push(releaseError);
          this.logger.error(`Failed to release App "${appCode}" contracts`, releaseError);
        }
        runtime.status = "STOPPED";
        this.registry.remove(appCode);
        this.contextRunners.delete(appCode);
      }
    }
    this.started = false;
    if (errors.length > 0) {
      throw new AggregateError(errors, "One or more Apps failed to stop");
    }
  }

  private async startDefinition(
    hosted: HostedAppDefinition,
    config: AppDeploymentConfig,
  ): Promise<void> {
    const { definition } = hosted;
    const appCode = definition.manifest.code;
    const contextRunner = new AppContextRunner();
    const appBroker = this.brokerFactory.create({
      appCode,
      manifest: definition.manifest,
      broker: this.broker,
      contextRunner,
      installations: this.installations,
      scheduleOutcomes: this.scheduleOutcomes,
    });
    this.contextRunners.set(appCode, contextRunner);

    const hostContext = {
      http: this.httpFactory.create(definition.manifest, contextRunner),
      broker: appBroker,
      config,
      configuration: this.configurationResolverFactory.create(appCode, contextRunner),
      databaseClient: this.databaseClient,
      transactionDataSource: this.transactionDataSource,
      authorize: async (resource: string, action: "read" | "write") => {
        const context = contextRunner.current();
        if (context.actor?.type !== "USER" || !context.actor.id) {
          throw new KernelError("ACCESS_REVOKED", "ACCESS_REVOKED");
        }
        const result = await this.broker.call<{ allowed: boolean }>("iam.authorize", {
          subject: context.actor.id,
          organizationId: context.organizationId,
          domain: `project:${context.projectId}`,
          resource,
          action,
        });
        if (!result.allowed) {
          throw new KernelError("ACCESS_REVOKED", "ACCESS_REVOKED");
        }
      },
      logger: new Logger(`App:${appCode}`),
      installations: this.installations,
      executionContext: contextRunner,
      secrets: this.secretResolverFactory.create(
        appCode,
        contextRunner,
        adminWritableSecretNames(definition.manifest),
      ),
    } satisfies Parameters<ZaytraAppDefinition["create"]>[0];
    const app = definition.create(hostContext);
    const runtime = this.registry.register({
      definition,
      app,
      broker: appBroker,
      config,
    });

    runtime.status = "STARTING";
    await app.register();
    this.validateRegisteredContracts(definition);
    if (serviceHasRole("apps", "api")) {
      await app.start();
    }
    if (serviceHasRole("apps", "api")) {
      await this.subgraphHost.start(hosted, hostContext, app, (surface) =>
        runtimeServerExtensions({ service: "apps", surface }),
      );
    }
    if (serviceHasRole("apps", "api")) {
      await this.httpIngress.mount(definition, hostContext, contextRunner, app);
    }
    runtime.status = "READY";
  }

  private async failDefinition(definition: ZaytraAppDefinition, error: unknown): Promise<void> {
    const appCode = definition.manifest.code;
    const runtime = this.registry.get(appCode);
    if (runtime) {
      try {
        await this.subgraphHost.stop(appCode);
        await runtime.app.stop();
      } catch (stopError) {
        this.logger.error(`Failed to stop App "${appCode}"`, stopError);
      }
      runtime.status = "FAILED";
      runtime.error = error instanceof Error ? error : new Error(String(error));
    }
    await this.brokerFactory.release(appCode, this.broker);
    this.contextRunners.delete(appCode);
  }

  private resolveConfig(definition: ZaytraAppDefinition): AppDeploymentConfig {
    const { service: rawService, global } = getServiceConfig("apps");
    const service = rawService as AppsServiceConfig;
    const rawConfig = service.applications?.[definition.manifest.code];
    if (!rawConfig) {
      throw new Error(`Missing config services.apps.applications.${definition.manifest.code}`);
    }
    return Object.freeze({
      ...rawConfig,
      // App-local configuration cannot override the deployment environment.
      environment: global.environment,
      mode: isLive(global) ? "live" : "sandbox",
      enabled: rawConfig.enabled ?? true,
      required: rawConfig.required ?? true,
    });
  }

  private validateDefinitions(definitions: readonly ZaytraAppDefinition[]): void {
    const codes = new Set<string>();
    for (const definition of definitions) {
      AppManifestSchema.parse(definition.manifest);
      const appCode = definition.manifest.code;
      if (codes.has(appCode)) {
        throw new Error(`Duplicate App code "${appCode}"`);
      }
      codes.add(appCode);
      const violations = this.contracts.violations(definition.manifest);
      if (violations.length > 0) {
        throw new Error(`App "${appCode}" violates capability contracts: ${violations.join("; ")}`);
      }
      for (const capability of definition.manifest.capabilities) {
        if (!this.contracts.get(capability.key)) {
          this.logger.warn(
            `Capability "${capability.key}" of App "${appCode}" has no published contract`,
          );
        }
      }
    }
  }

  private validateRegisteredContracts(definition: ZaytraAppDefinition): void {
    const appCode = definition.manifest.code;
    const lifecycle = definition.manifest.lifecycle;
    if (
      !this.brokerFactory.hasReadOnlyAction(appCode, `apps.${appCode}.${lifecycle.readinessAction}`)
    ) {
      throw new Error(`App "${appCode}" readiness action must be read-only`);
    }
    const actionNames = [...getExternallyRoutableActions(definition.manifest)];
    // Lifecycle workflows are part of the declared workflows (checked by the manifest schema).
    const workflowNames = Object.keys(definition.manifest.workflows);

    for (const action of actionNames) {
      if (!this.brokerFactory.hasRegisteredAction(appCode, `apps.${appCode}.${action}`)) {
        throw new Error(`App "${appCode}" did not register manifest action "${action}"`);
      }
    }
    for (const workflow of workflowNames) {
      if (!this.brokerFactory.hasRegisteredWorkflow(appCode, `apps.${appCode}.${workflow}`)) {
        throw new Error(`App "${appCode}" did not register manifest workflow "${workflow}"`);
      }
    }
  }

  private async rollback(): Promise<void> {
    const appCodes = this.registry
      .list()
      .map((item) => item.definition.manifest.code)
      .reverse();
    for (const appCode of appCodes) {
      const runtime = this.registry.get(appCode);
      if (runtime && (runtime.status === "READY" || runtime.status === "STARTING")) {
        try {
          await this.subgraphHost.stop(appCode);
          await runtime.app.stop();
        } catch (error) {
          this.logger.error(`Failed to stop App "${appCode}"`, error);
        }
      }
      await this.brokerFactory.release(appCode, this.broker);
      this.registry.remove(appCode);
      this.contextRunners.delete(appCode);
    }
  }
}
