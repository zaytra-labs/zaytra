import "dotenv/config";
import "reflect-metadata";
import { prepareHistoryRetention } from "./history/historyRetention.js";
import { DATABASE_CLIENT, WorkflowModule } from "@zaytra/service-runtime";
import {
  markServicesReady,
  registerPlatformContributions,
  startServiceServers,
  stopServiceSchedules,
  stopServiceServers,
} from "@zaytra/service-framework";
import { initializeRuntimeObservability } from "./observability.js";

import { NestFactory } from "@nestjs/core";
import { Logger } from "@nestjs/common";
import { BootstrapLogger, BrokerHttpServer } from "@zaytra/service-runtime";
import { BootstrapModule, BootstrapModuleOptions } from "./bootstrap.module";
import {
  getConfig,
  validateRuntimeTopology,
  validateServiceDeclarations,
  setServiceDeclarations,
  getRuntimeAssignment,
  beginRuntimeShutdown,
  resolveWorkflowAdmissionSecret,
  resolveWorkflowControlConfig,
  resolveRuntimeQueues,
  resolveWorkflowApplications,
  resolveWorkflowQueueApplications,
  resolveQueueApplications,
  workflowApplicationName,
  workflowConductorKey,
  type Config,
  type DbConfig,
} from "@zaytra/service-config";
import {
  loadServiceModules,
  loadServiceDeclarations,
  loadServicePortDeclarations,
} from "./service-registry.js";
import { TestActionProxyModule } from "./test-action-proxy.module.js";

const logger = new Logger("Bootstrap");
const PROCESS_LISTENER_HEADROOM = 20;
let observability: Awaited<ReturnType<typeof initializeRuntimeObservability>> | undefined;

async function bootstrap() {
  // Load configuration synchronously before NestFactory
  const config = getConfig();
  const topology = validateRuntimeTopology(config);
  const services = [...topology.assignedServices];
  const assignment = getRuntimeAssignment(config);
  const dbConfig = resolveLocalDatabase(config, services);
  const startHistoryRetention = prepareHistoryRetention(config, dbConfig);
  const declarations = await loadServiceDeclarations(Object.keys(config.services));
  validateServiceDeclarations(config, declarations);
  setServiceDeclarations(declarations);
  registerPlatformContributions(declarations);
  validateLocalPorts(config, services, await loadServicePortDeclarations(services));
  observability = await initializeRuntimeObservability(config, declarations);
  if (observability.logger) {
    Logger.overrideLogger(observability.logger);
  }
  const serviceModules = await loadServiceModules(services);
  if (process.env.TEST_ACTION_PROXY_PORT && !services.includes("test")) {
    serviceModules.push(TestActionProxyModule);
  }

  // The modular monolith hosts multiple HTTP and GraphQL runtimes in one
  // process. Each runtime may install bounded SIGINT/SIGTERM cleanup hooks.
  process.setMaxListeners(
    Math.max(process.getMaxListeners(), services.length + PROCESS_LISTENER_HEADROOM),
  );

  // Build bootstrap options
  const bootstrapOptions: BootstrapModuleOptions = {
    extensions: observability.serviceExtensions,
    broker: {
      config,
      extensions: observability.brokerExtensions,
      authToken: process.env.ZAYTRA_BROKER_TOKEN,
      authTokens: parseRuntimeTokens(process.env.ZAYTRA_BROKER_TOKENS),
    },
    database: {
      db: dbConfig,
      pool: {
        min: config.database?.pool_min,
        max: config.database?.pool_size,
        transaction_max: config.database?.transaction_pool_size,
      },
    },
    services: serviceModules,
  };

  // DBOS workflows - read from config.workflows or environment
  const workflowsDbUrl = config.workflows?.dbos_database_url ?? process.env.DBOS_DATABASE_URL;
  if (workflowsDbUrl) {
    if (!config.workflows?.execution_version) {
      throw new Error("workflows.execution_version is required");
    }
    const secret = resolveWorkflowAdmissionSecret(config.workflows);
    const { queues, listenQueues } = resolveRuntimeQueues(declarations, assignment);
    const workflowApplications = resolveWorkflowApplications(config, declarations);
    const queueApplications = resolveQueueApplications(config, declarations);
    const workflowQueueApplications = resolveWorkflowQueueApplications(config, declarations);
    const workflowApplicationVersions = Object.fromEntries(
      Object.keys(config.runtimes).map((runtime) => [
        workflowApplicationName(config, runtime),
        `${config.workflows!.execution_version}--${runtime}`,
      ]),
    );
    const controlPlane = resolveWorkflowControlConfig(config);
    bootstrapOptions.workflows = {
      dbosDatabaseUrl: workflowsDbUrl,
      dbosPooledDatabaseUrl:
        config.workflows.dbos_pooled_database_url ??
        (process.env.DBOS_POOLED_DATABASE_URL || undefined),
      name: workflowApplicationName(config, config.global.runtime),
      workflowApplications,
      workflowQueueApplications,
      schema: config.workflows.schema,
      instanceId: config.workflows.instance_id,
      executionVersion: config.workflows.execution_version,
      applicationVersion:
        process.env.ZAYTRA_EXECUTION_VERSION ??
        workflowApplicationVersions[workflowApplicationName(config, config.global.runtime)],
      workflowApplicationVersions,
      executorId: `${config.global.runtime}:${config.global.instance}`,
      admissionSecret: secret,
      worker: assignment.roles.includes("worker"),
      conductor: {
        key: workflowConductorKey(
          controlPlane.conductorKey,
          workflowApplicationName(config, config.global.runtime),
        ),
        url: controlPlane.url,
      },
      apiServices: [...topology.localServices],
      declarations,
      listenQueues,
      drainTimeoutMs: config.workflows.drain_timeout_ms,
      systemDatabasePoolSize:
        assignment.system_database_pool_size ?? config.workflows.system_database_pool_size,
      systemDatabasePollingConcurrency: config.workflows.system_database_polling_concurrency,
      maxConcurrentQueueDispatches: config.workflows.max_concurrent_queue_dispatches,
      queuePollingBatchSize: config.workflows.queue_polling_batch_size,
      queuePollingCoalesceMs: config.workflows.queue_polling_coalesce_ms,
      clientDatabasePoolSize: config.workflows.client_database_pool_size,
      clientDatabasePollingConcurrency: config.workflows.client_database_polling_concurrency,
      advisoryLockPoolSize: config.workflows.advisory_lock_pool_size,
      integrationAdmission: config.integrationAdmission,
      queues: queues.map(
        ({
          group: _group,
          partitionKeyStrategy: _partitionKeyStrategy,
          applicationStrategy: _applicationStrategy,
          ...queue
        }) => ({
          ...queue,
          ...(queueApplications[queue.name]
            ? { applicationName: queueApplications[queue.name]! }
            : {}),
          minPollingIntervalMs: config.workflows!.queue_polling_interval_ms[queue.name] ?? 1000,
        }),
      ),
    };
  } else {
    throw new Error("A workflow system database is required");
  }

  bootstrapOptions.workflows = {
    ...bootstrapOptions.workflows,
    extensions: observability.workflowExtensions(bootstrapOptions.workflows),
  };

  // Create application context with filtered logger
  const app = await NestFactory.createApplicationContext(
    BootstrapModule.forRoot(bootstrapOptions),
    {
      logger: observability.logger ?? new BootstrapLogger(),
      abortOnError: false,
    },
  );

  const stopHistoryRetention = startHistoryRetention?.(app.get(DATABASE_CLIENT));
  let stopping = false;
  // A signal during server startup waits for it to finish, so as not to close a server that is
  // still starting.
  let serversStarting: Promise<void> | undefined;
  const stop = async () => {
    if (stopping) {
      return;
    }
    stopping = true;
    observability!.runtime.setReady(false);
    beginRuntimeShutdown();
    const deadline = setTimeout(() => process.exit(1), config.workflows!.drain_timeout_ms);
    deadline.unref();
    try {
      // Started schedule ticks finish while the broker and DBOS are still running.
      await stopHistoryRetention?.();
      await stopServiceSchedules().catch((error: unknown) => logger.error(error));
      const brokerClosed = assignment.roles.includes("api")
        ? app.get(BrokerHttpServer).onModuleDestroy()
        : Promise.resolve();
      await app.get(WorkflowModule).onModuleDestroy();
      await brokerClosed;
      await serversStarting?.catch(() => undefined);
      try {
        await stopServiceServers();
      } finally {
        try {
          await app.close();
        } finally {
          await observability!.dispose();
        }
      }
      clearTimeout(deadline);
    } catch (error) {
      logger.error(error);
      process.exitCode = 1;
    }
  };
  process.once("SIGTERM", () => void stop());
  process.once("SIGINT", () => void stop());

  // Servers of defineService services start after DBOS.launch and the broker listener. If startup
  // fails, the runtime stops completely: the broker, DBOS and the servers already started.
  serversStarting = startServiceServers();
  try {
    await serversStarting;
  } catch (error) {
    logger.error(
      "Service servers failed to start:",
      error instanceof Error ? error.stack : String(error),
    );
    await stop();
    process.exit(1);
  }
  if (stopping) {
    return;
  }

  // Success message
  if (assignment.roles.includes("api")) {
    app.get(BrokerHttpServer).markReady();
  }
  observability.runtime.setReady(true);
  await markServicesReady();
  logger.log(`✓ Ready (${services.length} services)`);

  // Keep the process alive
  await new Promise(() => {});
}

bootstrap().catch(async (error) => {
  await observability?.dispose();
  logger.error("Failed to start bootstrap:", error instanceof Error ? error.stack : String(error));
  process.exit(1);
});

function resolveLocalDatabase(config: Config, services: readonly string[]): DbConfig {
  const entries = services.flatMap((name) => {
    const db = config.services[name]?.db;
    return db ? [{ name, db }] : [];
  });
  const first = entries[0];
  if (!first) {
    throw new Error("No database configuration found for local services");
  }
  const identity = databaseIdentity(first.db);
  for (const entry of entries.slice(1)) {
    if (databaseIdentity(entry.db) !== identity) {
      throw new Error(
        `Services "${first.name}" and "${entry.name}" require incompatible shared databases`,
      );
    }
  }
  return first.db;
}

function databaseIdentity(db: DbConfig): string {
  return JSON.stringify([db.host, db.port, db.user, db.password, db.database]);
}

function validateLocalPorts(
  config: Config,
  services: readonly string[],
  declared: ReadonlyMap<string, { name: string; port: number }[]>,
): void {
  const owners = new Map<number, string>();
  const assignment = getRuntimeAssignment(config);
  owners.set(assignment.health_port, `${config.global.runtime}.health`);
  if (assignment.broker) {
    const endpoint = new URL(assignment.broker.base_url);
    const port = Number(
      process.env.ZAYTRA_BROKER_PORT ||
        endpoint.port ||
        (endpoint.protocol === "https:" ? 443 : 80),
    );
    if (owners.has(port)) {
      throw new Error(`Broker conflicts with health port ${port}`);
    }
    owners.set(port, `${config.global.runtime}.broker`);
  }
  if (assignment.roles.includes("api") && services.includes("apps")) {
    const applications = config.services.apps?.applications as
      Record<string, { enabled?: boolean; internal?: { port?: number } }> | undefined;
    for (const [name, app] of Object.entries(applications ?? {})) {
      if (app.enabled === false || !app.internal?.port) {
        continue;
      }
      const port = app.internal.port;
      if (owners.has(port)) {
        throw new Error(`App ${name} conflicts on port ${port}`);
      }
      owners.set(port, `apps.${name}.internal`);
    }
  }
  for (const serviceName of services) {
    const legacy = Object.entries(config.services[serviceName]?.ports ?? {})
      .filter(([name]) => assignment.roles.includes("api") || name === "metrics")
      .map(([name, port]) => ({ name, port }));
    const publicHttp = config.services[serviceName]?.public_http as { port?: number } | undefined;
    if (assignment.roles.includes("api") && publicHttp?.port) {
      legacy.push({ name: "public_http", port: publicHttp.port });
    }
    for (const { name: portName, port } of declared.get(serviceName) ?? legacy) {
      if (port === 0) {
        continue;
      }
      const previous = owners.get(port);
      if (previous) {
        throw new Error(
          `Local port ${port} is used by both "${previous}" and "${serviceName}.${portName}"`,
        );
      }
      owners.set(port, `${serviceName}.${portName}`);
    }
  }
}

function parseRuntimeTokens(
  value: string | undefined,
): Readonly<Record<string, string>> | undefined {
  if (!value) {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error("ZAYTRA_BROKER_TOKENS must be a JSON object");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("ZAYTRA_BROKER_TOKENS must be a JSON object");
  }
  for (const [runtime, token] of Object.entries(parsed)) {
    if (!runtime || typeof token !== "string" || !token) {
      throw new Error("ZAYTRA_BROKER_TOKENS must map runtime names to non-empty tokens");
    }
  }
  return parsed as Record<string, string>;
}
