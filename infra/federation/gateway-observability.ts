import { markSubgraphErrors, isSubgraphOwnedError } from "./subgraph-error-ownership.js";
import { Logger as HiveLogger, type GatewayPlugin } from "@graphql-hive/gateway-runtime";
import { gatewayRuntimeConfig } from "@zaytra/service-config";
import {
  createObservabilityRuntime,
  initializeBackendSentry,
  type BackendSentry,
  startObservabilityServer,
  closeObservabilityServer,
  resolveOperation,
  graphqlOutcome,
  graphqlErrorCode,
  contextFromHeaders,
  runWithObservabilityContext,
  createJsonLogger,
  observeProcessErrors,
  classifyExecutionError,
  type ObservabilityContext,
  type Outcome,
} from "@zaytra/observability";

export function createGatewayObservability(options: { surface: "admin" }) {
  const config = gatewayRuntimeConfig(process.env);
  const runtime = createObservabilityRuntime({
    config: config.observability,
    roles: ["api"],
    version: process.env.ZAYTRA_VERSION ?? "development",
    commit: process.env.ZAYTRA_COMMIT ?? "unknown",
  });
  const enabled = config.observability?.enabled === true ? config.observability : undefined;
  const tracksOperations = Boolean(enabled?.metrics?.enabled || enabled?.sentry?.enabled);
  const logger = enabled?.logging?.enabled
    ? createJsonLogger({
        environment: process.env.ZAYTRA_ENVIRONMENT ?? "development",
        service: "gateway",
        runtime: `gateway-${options.surface}`,
        version: process.env.ZAYTRA_VERSION ?? "development",
        level: enabled.logging.level,
        detail: enabled.detail,
      })
    : undefined;
  const stopProcessLogging = logger
    ? observeProcessErrors((error, operation) =>
        logger.fatal(
          { operation, error },
          operation === "process.uncaught" ? "Uncaught exception" : "Unhandled promise rejection",
        ),
      )
    : undefined;
  let sentry: BackendSentry | undefined;
  const requestSpans = new WeakMap<Request, () => void>();
  const requests = new Map<
    Request,
    { start: number; outcome?: Outcome; context: ObservabilityContext; abort: () => void }
  >();
  const contexts = new WeakMap<Request, ObservabilityContext>();
  const base = { service: "gateway", surface: options.surface };
  let starting: Promise<void> | undefined;
  let server: Awaited<ReturnType<typeof startObservabilityServer>> | undefined;
  let stopping: Promise<void> | undefined;
  const contextFor = (request: Request) => {
    let context = contexts.get(request);
    if (!context) {
      context = contextFromHeaders({
        traceparent: request.headers.get("traceparent"),
        "sentry-trace": request.headers.get("sentry-trace"),
        "x-request-id": request.headers.get("x-request-id"),
      });
      contexts.set(request, context);
    }
    return context;
  };
  const finish = (request: Request, status: number, cancelled = false) => {
    const state = requests.get(request);
    if (!state) {
      return;
    }
    requests.delete(request);
    requestSpans.get(request)?.();
    requestSpans.delete(request);
    request.signal.removeEventListener("abort", state.abort);
    let outcome: Outcome | "cancelled" =
      state.outcome ?? (status >= 400 ? "business_error" : "success");
    let level: "info" | "warn" | "error" = outcome === "business_error" ? "warn" : "info";
    if (cancelled) {
      outcome = "cancelled";
      level = "info";
    } else if (status >= 500 || outcome === "system_error") {
      outcome = "system_error";
      level = "error";
    }
    const labels = {
      ...base,
      operation: new URL(request.url).pathname === "/graphql" ? "graphql" : "unknown",
      method: ["GET", "POST"].includes(request.method) ? request.method : "OTHER",
      outcome,
    };
    runtime.metrics?.httpRequests.inc({
      ...labels,
      status_class: status >= 100 && status < 600 ? `${Math.floor(status / 100)}xx` : "other",
    });
    runtime.metrics?.httpRequestDuration.observe(labels, (performance.now() - state.start) / 1000);
    runtime.metrics?.httpActiveRequests.dec(base);
    logger?.[level](
      {
        ...state.context,
        operation: labels.operation,
        method: labels.method,
        status_code: status,
        result_code: outcome.toUpperCase(),
        duration_ms: performance.now() - state.start,
      },
      "HTTP request completed",
    );
  };
  const init = () =>
    (starting ??= (async () => {
      runtime.init();
      try {
        if (enabled?.sentry?.enabled) {
          const config = enabled.sentry;
          sentry = await initializeBackendSentry({
            dsn: config.dsn,
            environment: process.env.ZAYTRA_ENVIRONMENT ?? "",
            release: process.env.ZAYTRA_VERSION ?? "",
            runtime: `gateway-${options.surface}`,
            service: "gateway",
            sampleRate: config.errors?.enabled ? config.errors.sample_rate : 0,
            tracesSampleRate: config.traces?.enabled ? config.traces.sample_rate : 0,
            shutdownTimeoutMs: enabled.shutdown_timeout_ms,
            detail: enabled.detail,
            captureExpectedErrors: config.expected_errors,
            diagnose: () =>
              process.stderr.write(
                JSON.stringify({
                  timestamp: new Date().toISOString(),
                  level: "warn",
                  message: "Telemetry export failed",
                  environment: process.env.ZAYTRA_ENVIRONMENT,
                  service: "gateway",
                  runtime: `gateway-${options.surface}`,
                  version: process.env.ZAYTRA_VERSION,
                }) + "\n",
              ),
          });
        }
        server = await startObservabilityServer({
          port: config.ports[options.surface],
          host: config.host,
          isReady: () => runtime.ready,
          exposition: () => runtime.exposition(),
        });
      } catch (error) {
        await sentry?.dispose();
        runtime.dispose();
        throw error;
      }
    })());
  const dispose = () =>
    (stopping ??= (async () => {
      runtime.setReady(false);
      try {
        await starting;
        for (const request of requests.keys()) {
          finish(request, 503, true);
        }
        if (server) {
          await closeObservabilityServer(server);
        }
      } finally {
        stopProcessLogging?.();
        await sentry?.dispose();
        runtime.dispose();
      }
    })());
  const plugin: GatewayPlugin = {
    onSchemaChange() {
      runtime.setReady(true);
    },
    onDispose: dispose,
    ...(tracksOperations || logger
      ? ({
          onRequest({ request }) {
            const span = sentry?.span("http.request", undefined, contextFor(request));
            if (span) {
              contexts.set(request, span.context);
              requestSpans.set(request, span);
            }
            const abort = () => finish(request, 499, true);
            requests.set(request, {
              start: performance.now(),
              context: contextFor(request),
              abort,
            });
            runtime.metrics?.httpActiveRequests.inc(base);
            request.signal.addEventListener("abort", abort, { once: true });
            if (request.signal.aborted) {
              abort();
            }
          },
          instrumentation: {
            request({ request }, wrapped) {
              return runWithObservabilityContext(contextFor(request), wrapped);
            },
          },
          onSubgraphExecute() {
            return ({ result }) => {
              if ("errors" in result) {
                markSubgraphErrors(result);
              }
              return {
                onNext({ result }) {
                  markSubgraphErrors(result);
                },
              };
            };
          },
          onResultProcess({ request, result }) {
            const results = Array.isArray(result) ? result : [result];
            for (const entry of results) {
              if (entry && "errors" in entry) {
                for (const error of entry.errors ?? []) {
                  // Subgraph-owned errors are logged by the subgraph with the same request_id.
                  if (isSubgraphOwnedError(error)) {
                    continue;
                  }
                  const failure = classifyExecutionError(error);
                  runWithObservabilityContext(contextFor(request), () =>
                    logger?.[failure.kind === "system" ? "error" : "warn"](
                      {
                        operation: "graphql",
                        result_code: failure.code,
                        path: error.path?.join("."),
                        error: error.originalError ?? error,
                      },
                      "GraphQL operation failed",
                    ),
                  );
                  sentry?.capture(error, "gateway", "graphql");
                }
              }
            }
            const state = requests.get(request);
            if (state) {
              state.outcome = graphqlOutcome(result);
            }
          },
          onResponse({ request, response }) {
            response.headers.set("x-request-id", contextFor(request).request_id!);
            finish(request, response.status);
          },
          onExecute({ args }) {
            if (!tracksOperations) {
              return;
            }
            const started = performance.now();
            const descriptor = resolveOperation(args.operationName, args.document);
            const endSpan = sentry?.span(descriptor.operation);
            let completed = false;
            return {
              onExecuteDone({ result }) {
                if (completed) {
                  return;
                }
                completed = true;
                endSpan?.();
                const metrics = runtime.metrics;
                if (!metrics) {
                  return;
                }
                if (descriptor.operation === "unknown") {
                  metrics.graphqlUnknownOperations.inc({ surface: options.surface });
                }
                const labels = {
                  surface: options.surface,
                  ...descriptor,
                  outcome: graphqlOutcome(result),
                };
                metrics.graphqlOperations.inc(labels);
                metrics.graphqlOperationDuration.observe(
                  labels,
                  (performance.now() - started) / 1000,
                );
                if ("errors" in result) {
                  for (const error of result.errors ?? []) {
                    metrics.graphqlResolverErrors.inc({
                      ...base,
                      error_code: graphqlErrorCode(error),
                    });
                  }
                }
              },
            };
          },
        } satisfies Partial<GatewayPlugin>)
      : {}),
  };
  return {
    init,
    dispose,
    plugin,
    logger: logger
      ? new HiveLogger({
          level: "trace",
          writers: [
            {
              write(level, attrs, message) {
                logger[level](attrs ?? {}, message ?? "Gateway event");
              },
            },
          ],
        })
      : undefined,
    contextFor: (request: Request) =>
      tracksOperations || logger ? contextFor(request) : undefined,
  };
}
