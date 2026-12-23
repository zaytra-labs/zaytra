import type { Config, ServiceDeclaration } from "@zaytra/service-config";
import { getRuntimeAssignment } from "@zaytra/service-config";
import {
  configureRuntimeServerExtensions,
  configureRuntimeExecutionExtensions,
  configureRuntimeLogger,
  workflowMetadata,
  configureBrokerCorrelationSource,
  currentBrokerCorrelationId,
  currentBrokerTransportContext,
  type BrokerCoreModuleOptions,
  configureProviderObservers,
  configureSecuritySignals,
  createInfrastructureReader,
  type WorkflowModuleConfig,
  type ServiceDescriptor,
  type ServiceExtension,
} from "@zaytra/service-runtime";

import { createSecuritySignalAdapter } from "./securitySignals.js";

type ErrorReporter = ReturnType<typeof createExecutionErrorLogger>;
import {
  createObservabilityRuntime,
  initializeBackendSentry,
  startObservabilityServer,
  closeObservabilityServer,
  createFastifyAdapter,
  createApolloAdapter,
  createBrokerAdapter,
  createExecutionLogger,
  createExecutionErrorLogger,
  combineErrorReporters,
  observeProcessErrors,
  classifyExecutionError,
  createJsonLogger,
  createNestJsonLogger,
  observabilityContext,
  CollectorBudget,
  createDependencyAdapter,
  createWorkflowAdapter,
  startBackgroundCollector,
  publishQueueSnapshot,
} from "@zaytra/observability";

export async function initializeRuntimeObservability(
  config: Config,
  declarations: readonly ServiceDeclaration<string>[] = [],
) {
  const assignment = getRuntimeAssignment(config);
  const runtime = createObservabilityRuntime({
    config: config.observability,
    roles: assignment.roles,
    version: process.env.ZAYTRA_VERSION ?? "development",
    commit: process.env.ZAYTRA_COMMIT ?? "unknown",
  });
  const cleanup: (() => void | Promise<void>)[] = [];
  const serviceExtensions = assignment.services.map((service) => ({
    descriptor: Object.freeze({
      service,
      runtime: config.global.runtime,
      roles: Object.freeze([...assignment.roles]),
      operations: Object.freeze([
        "kernel.script",
        "transaction",
        ...(declarations
          .find((entry) => entry.service === service)
          ?.workflows.map((entry) => entry.name) ?? []),
      ]),
      resources: Object.freeze(["application", "zaytra-transactions"]),
      dependencies: Object.freeze([
        ...(declarations.find((entry) => entry.service === service)?.dependencies ?? []),
      ]),
    }) satisfies ServiceDescriptor,
    extensions: [] as ServiceExtension[],
  }));
  const installServices = (install: (descriptor: ServiceDescriptor) => () => void) => {
    for (const entry of serviceExtensions) {
      let release: (() => void) | undefined;
      const extension: ServiceExtension = {
        attach(descriptor) {
          release ??= install(descriptor);
        },
        dispose() {
          release?.();
          release = undefined;
        },
      };
      // Factories are evaluated while loading Nest modules, before onModuleInit.
      extension.attach!(entry.descriptor);
      entry.extensions.push(extension);
      cleanup.push(() => extension.dispose?.());
    }
  };
  let health: Awaited<ReturnType<typeof startObservabilityServer>> | undefined;
  let disposing: Promise<void> | undefined;
  const dispose = () =>
    (disposing ??= (async () => {
      runtime.setReady(false);
      try {
        if (health) {
          await closeObservabilityServer(health);
        }
      } finally {
        try {
          // Reverse acquisition order: collectors settle before their readers close.
          for (const release of cleanup.reverse()) {
            try {
              await release();
            } catch {
              /* Continue releasing independent resources. */
            }
          }
        } finally {
          runtime.dispose();
        }
      }
    })());
  try {
    runtime.init();
    const enabled = config.observability?.enabled === true ? config.observability : undefined;
    const sentryConfig = enabled?.sentry?.enabled === true ? enabled.sentry : undefined;
    const detail = enabled?.detail ?? "redacted";
    const sentry = sentryConfig
      ? await initializeBackendSentry({
          dsn: sentryConfig.dsn,
          diagnose: () =>
            process.stderr.write(
              JSON.stringify({
                timestamp: new Date().toISOString(),
                level: "warn",
                message: "Telemetry export failed",
                environment: config.global.environment,
                service: "bootstrap",
                runtime: config.global.runtime,
                version: process.env.ZAYTRA_VERSION ?? "development",
              }) + "\n",
            ),
          isWorkflowActive: () => Boolean(workflowMetadata().workflow),
          context: () => {
            const trace = currentBrokerTransportContext()?.traceparent;
            return {
              ...observabilityContext(),
              request_id: currentBrokerCorrelationId() ?? observabilityContext().request_id,
              ...(trace
                ? { traceparent: trace, trace_id: trace.slice(3, 35), span_id: trace.slice(36, 52) }
                : {}),
            };
          },
          environment: config.global.environment,
          release: process.env.ZAYTRA_VERSION ?? process.env.ZAYTRA_COMMIT ?? "",
          service: "bootstrap",
          runtime: config.global.runtime,
          sampleRate: sentryConfig.errors?.enabled ? sentryConfig.errors.sample_rate : 0,
          tracesSampleRate: sentryConfig.traces?.enabled ? sentryConfig.traces.sample_rate : 0,
          shutdownTimeoutMs: enabled!.shutdown_timeout_ms,
          detail,
          captureExpectedErrors: sentryConfig.expected_errors,
        })
      : undefined;
    if (sentry) {
      cleanup.push(() => sentry.dispose());
    }
    const logging = enabled?.logging?.enabled === true ? enabled.logging : undefined;
    const collectorConfig = enabled?.collectors;
    const intervalMs = collectorConfig?.interval_ms ?? 15000;
    const timeoutMs = collectorConfig?.timeout_ms ?? 5000;
    const budget = runtime.metrics
      ? new CollectorBudget(collectorConfig?.concurrency ?? 1)
      : undefined;
    if (runtime.metrics) {
      cleanup.push(
        configureSecuritySignals(createSecuritySignalAdapter(runtime.metrics, assignment.services)),
      );
    }
    if (runtime.metrics || sentry || logging) {
      cleanup.push(
        configureProviderObservers((descriptor) => {
          const reporting = sentry?.execution(descriptor.service);
          return {
            ...reporting,
            reportError: errorReporter(reporting, descriptor.service),
            classifyError: classifyExecutionError,
            observers: [
              ...(runtime.metrics ? [createDependencyAdapter(runtime.metrics, descriptor)] : []),
              ...(reporting?.observers ?? []),
            ],
          };
        }),
      );
    }
    // Resolved lazily: provider observers are configured before the JSON logger exists.
    function errorReporter(
      reporting: { reportError?: ErrorReporter } | undefined,
      service?: string,
    ) {
      return combineErrorReporters(reporting?.reportError, (error, event) => {
        if (!json) {
          return;
        }
        createExecutionErrorLogger(service ? json.child({ service }) : json)(error, event);
      });
    }
    let workflowsConfigured = false;
    const workflowExtensions = (
      options: WorkflowModuleConfig,
    ): WorkflowModuleConfig["extensions"] => {
      const sentryReporting = sentry?.execution("workflow");
      const reporting = {
        ...sentryReporting,
        reportError: errorReporter(sentryReporting),
        classifyError: classifyExecutionError,
        observers: [
          ...(sentryReporting?.observers ?? []),
          ...(json ? [createExecutionLogger(json)] : []),
        ],
      };
      if (!runtime.metrics || !budget) {
        return reporting;
      }
      if (workflowsConfigured) {
        throw new Error("Workflow observability already configured");
      }
      workflowsConfigured = true;
      const metrics = runtime.metrics;
      const observer = createWorkflowAdapter(
        metrics,
        options.declarations.flatMap((entry) =>
          entry.workflows.map((workflow) => ({ service: entry.service, workflow: workflow.name })),
        ),
      );
      const queues = [...new Set((options.queues ?? []).map((queue) => queue.name))];
      if (queues.length) {
        const reader = createInfrastructureReader(options.dbosDatabaseUrl, timeoutMs);
        cleanup.push(() => reader.close());
        const collector = startBackgroundCollector({
          metrics,
          service: "shared",
          operation: "workflow_queues",
          intervalMs,
          timeoutMs,
          budget,
          collect: (signal) => reader.queues(signal, options.schema ?? "dbos", queues),
          publish: (snapshot) => publishQueueSnapshot(metrics, queues, snapshot),
        });
        cleanup.push(() => collector.stop());
      }
      return { ...reporting, observers: [observer, ...(reporting?.observers ?? [])] };
    };
    const json = logging
      ? createJsonLogger({
          environment: config.global.environment,
          service: "bootstrap",
          runtime: config.global.runtime,
          version: process.env.ZAYTRA_VERSION ?? "development",
          level: logging.level,
          detail,
          context: () => {
            const trace = currentBrokerTransportContext()?.traceparent;
            return {
              request_id: currentBrokerCorrelationId() ?? observabilityContext().request_id,
              ...(trace ? { trace_id: trace.slice(3, 35), span_id: trace.slice(36, 52) } : {}),
              ...sentry?.context(),
            };
          },
        })
      : undefined;
    if (json) {
      cleanup.push(configureRuntimeLogger(json));
      // Sentry observes these channels too; logs must not depend on Sentry being enabled.
      cleanup.push(
        observeProcessErrors((error, operation) =>
          json.fatal(
            { operation, error },
            operation === "process.uncaught" ? "Uncaught exception" : "Unhandled promise rejection",
          ),
        ),
      );
      json.info(
        {
          phase: "startup",
          status: detail,
          outcome: sentry ? "sentry_enabled" : "sentry_disabled",
        },
        "Observability configured",
      );
    }
    if (runtime.metrics || json || sentry) {
      installServices((service) =>
        configureRuntimeExecutionExtensions((descriptor) => {
          const reporting = sentry?.execution(descriptor.service);
          return {
            ...reporting,
            reportError: errorReporter(reporting, descriptor.service),
            classifyError: classifyExecutionError,
            observers: [
              ...(reporting?.observers ?? []),
              ...(json ? [createExecutionLogger(json.child({ service: descriptor.service }))] : []),
            ],
          };
        }, service.service),
      );
    }
    if (runtime.metrics || logging || sentry) {
      cleanup.push(
        configureBrokerCorrelationSource(() => {
          const context = sentry?.context() ?? observabilityContext();
          return {
            correlationId: context.request_id,
            transportContext: context.traceparent
              ? { traceparent: context.traceparent }
              : undefined,
          };
        }),
      );
      installServices((service) =>
        configureRuntimeServerExtensions(
          (descriptor) => ({
            logger: json?.child({ service: descriptor.service }),
            fastify: [
              createFastifyAdapter({
                ...descriptor,
                metrics: runtime.metrics,
                sentry,
                logger: json?.child({ service: descriptor.service }),
                routes: {
                  "/graphql": "graphql",
                  "/health": "health",
                  "/healthz": "health",
                  "/subgraphs/:appCode/graphql": "app_graphql",
                },
              }),
            ],
            graphql:
              runtime.metrics || sentry || json
                ? [
                    createApolloAdapter({
                      ...descriptor,
                      metrics: runtime.metrics,
                      sentry,
                      logger: json?.child({ service: descriptor.service }),
                    }),
                  ]
                : [],
          }),
          service.service,
        ),
      );
    }
    const brokerExtensions: BrokerCoreModuleOptions["extensions"] =
      runtime.metrics || json || sentry
        ? (service, _registry) => ({
            server: {
              ...sentry?.execution(service),
              reportError: errorReporter(sentry?.execution(service), service),
              classifyError: classifyExecutionError,
            },
            client: {
              ...sentry?.execution(service),
              reportError: errorReporter(sentry?.execution(service), service),
              classifyError: classifyExecutionError,
              observers: [
                ...(runtime.metrics
                  ? [
                      createBrokerAdapter({
                        metrics: runtime.metrics!,
                        services: [
                          ...new Set(
                            Object.entries(config.services).flatMap(([name, value]) => [
                              name,
                              value.broker_name ?? name,
                            ]),
                          ),
                        ],
                        // ServiceBroker has already normalized against ActionRegistry / authenticated manifests.
                        hasOperation: (name) => name !== "unknown",
                      }),
                    ]
                  : []),
                ...(sentry?.execution(service).observers ?? []),
                ...(json ? [createExecutionLogger(json.child({ service }))] : []),
              ],
            },
          })
        : undefined;
    health = await startObservabilityServer({
      port: assignment.health_port,
      host: assignment.health_host,
      isReady: () => runtime.ready,
      exposition: () => runtime.exposition(),
    });
    return {
      runtime,
      dispose,
      brokerExtensions,
      workflowExtensions,
      serviceExtensions,
      logger: json ? createNestJsonLogger(json) : undefined,
    };
  } catch (error) {
    await dispose();
    throw error;
  }
}
