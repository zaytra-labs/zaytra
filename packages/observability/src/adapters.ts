import type { BackendSentry } from "./sentry.js";
import type { Logger } from "pino";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ApolloServerPlugin, BaseContext } from "@apollo/server";
import type {
  ExecutionObserver,
  ExecutionObserverOptions,
  ExecutionStarted,
} from "@zaytra/workflow-runtime";
import type { Metrics } from "./metrics.js";
import type { Surface } from "./contracts.js";
import { graphqlErrorCode, graphqlOutcome, resolveOperation } from "./operations.js";
import {
  contextFromHeaders,
  observabilityContext,
  runWithObservabilityContext,
} from "./context.js";
import { classifyExecutionError } from "./sentry-policy.js";

type EventLogger = Pick<Logger, "info" | "warn" | "error">;
function statusOutcome(status: number) {
  if (status >= 500) {
    return "system_error";
  }
  return status >= 400 ? "business_error" : "success";
}

function executionOutcome({
  outcome,
  errorClassification,
}: Parameters<NonNullable<ExecutionObserver["onComplete"]>>[0]) {
  if (outcome === "success") {
    return "success";
  }
  return errorClassification?.kind === "expected" ? "business_error" : "system_error";
}

/** GraphQL responses fail with HTTP 200; Apollo marks the request so the access log reports it. */
const graphqlFailures = new Map<string, "BUSINESS_ERROR" | "SYSTEM_ERROR">();

export function createFastifyAdapter(options: {
  metrics?: Metrics;
  sentry?: BackendSentry;
  logger?: EventLogger;
  service: string;
  surface: Surface;
  routes?: Readonly<Record<string, string>>;
}) {
  const installed = new WeakSet<object>();
  return async (app: FastifyInstance) => {
    if (installed.has(app)) {
      return;
    }
    installed.add(app);
    const active = new Map<FastifyRequest, { start: number; finish: () => void }>();
    const base = { service: options.service, surface: options.surface };
    app.addHook("onRequest", (request, reply, done) => {
      const start = performance.now();
      let context = contextFromHeaders(request.headers);
      const endSpan = options.sentry?.span(
        options.surface === "public"
          ? "app_http"
          : (options.routes?.[request.routeOptions.url ?? ""] ?? "unknown"),
        undefined,
        context,
      );
      context = endSpan?.context ?? context;
      const finish = () => {
        if (!active.delete(request)) {
          return;
        }
        endSpan?.();
        request.raw.off("aborted", finish);
        reply.raw.off("close", finish);
        const status = reply.statusCode;
        const cancelled = request.raw.aborted || !reply.raw.writableFinished;
        const outcome = cancelled ? "cancelled" : statusOutcome(status);
        const labels = {
          ...base,
          operation:
            options.surface === "public"
              ? "app_http"
              : (options.routes?.[request.routeOptions.url ?? ""] ?? "unknown"),
          method: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"].includes(
            request.method,
          )
            ? request.method
            : "OTHER",
          outcome,
        };
        options.metrics?.httpRequests.inc({
          ...labels,
          status_class: status >= 100 && status < 600 ? `${Math.floor(status / 100)}xx` : "other",
        });
        options.metrics?.httpRequestDuration.observe(labels, (performance.now() - start) / 1000);
        options.metrics?.httpActiveRequests.dec(base);
        const graphqlFailure = context.request_id
          ? graphqlFailures.get(context.request_id)
          : undefined;
        if (context.request_id) {
          graphqlFailures.delete(context.request_id);
        }
        const resultCode = outcome === "success" ? (graphqlFailure ?? "OK") : outcome.toUpperCase();
        let level: "info" | "warn" | "error" = "info";
        if (outcome === "system_error" || graphqlFailure === "SYSTEM_ERROR") {
          level = "error";
        } else if (outcome === "business_error" || graphqlFailure) {
          level = "warn";
        }
        options.logger?.[level](
          {
            ...context,
            operation: labels.operation,
            method: labels.method,
            route: request.routeOptions.url,
            status_code: status,
            result_code: resultCode,
            duration_ms: performance.now() - start,
          },
          "HTTP request completed",
        );
      };
      active.set(request, { start, finish });
      options.metrics?.httpActiveRequests.inc(base);
      request.raw.once("aborted", finish);
      reply.raw.once("close", finish);
      reply.header("x-request-id", context.request_id);
      runWithObservabilityContext(context, done);
    });
    app.addHook("onError", async (request, reply, error) => {
      // Custom error handlers replace Fastify's default 5xx log; this hook runs before them.
      const failure = classifyExecutionError(error);
      options.logger?.[failure.kind === "system" ? "error" : "warn"](
        {
          operation:
            options.surface === "public"
              ? "app_http"
              : (options.routes?.[request.routeOptions.url ?? ""] ?? "unknown"),
          method: request.method,
          route: request.routeOptions.url,
          status_code: reply.statusCode,
          result_code: failure.code,
          error,
        },
        "HTTP handler failed",
      );
      options.sentry?.capture(
        options.surface === "public" ? new Error("APP_HTTP_HANDLER_FAILED") : error,
        options.service,
        options.surface === "public"
          ? "app_http"
          : (options.routes?.[request.routeOptions.url ?? ""] ?? "unknown"),
      );
    });
    app.addHook("onResponse", async (request) => {
      active.get(request)?.finish();
    });
    app.addHook("onClose", async () => {
      for (const entry of active.values()) {
        entry.finish();
      }
    });
  };
}

export function createApolloAdapter<T extends BaseContext>(options: {
  metrics?: Metrics;
  sentry?: BackendSentry;
  logger?: EventLogger;
  service: string;
  surface: Surface;
}): ApolloServerPlugin<T> {
  return {
    async requestDidStart() {
      const start = performance.now();
      const endSpan = options.sentry?.span("graphql");
      let descriptor = { operation: "unknown", type: "operation" };
      return {
        async didResolveOperation(context) {
          descriptor = resolveOperation(context.request.operationName, context.document);
        },
        async didEncounterErrors(context) {
          let system = false;
          for (const error of context.errors) {
            const failure = classifyExecutionError(error);
            system ||= failure.kind === "system";
            // formatError masks unknown errors for clients; the original is logged here.
            options.logger?.[failure.kind === "system" ? "error" : "warn"](
              {
                operation: descriptor.operation,
                result_code: failure.code,
                path: error.path?.join("."),
                error: error.originalError ?? error,
              },
              "GraphQL operation failed",
            );
            options.sentry?.capture(error, options.service, descriptor.operation);
            options.metrics?.graphqlResolverErrors.inc({
              service: options.service,
              surface: options.surface,
              error_code: graphqlErrorCode(error),
            });
          }
          const requestId = observabilityContext().request_id;
          if (requestId && graphqlFailures.size < 10000) {
            graphqlFailures.set(requestId, system ? "SYSTEM_ERROR" : "BUSINESS_ERROR");
          }
        },
        async willSendResponse(context) {
          endSpan?.();
          const labels = {
            surface: options.surface,
            ...descriptor,
            outcome: graphqlOutcome({ errors: context.errors }),
          };
          if (descriptor.operation === "unknown") {
            options.metrics?.graphqlUnknownOperations.inc({ surface: options.surface });
          }
          options.metrics?.graphqlOperations.inc(labels);
          options.metrics?.graphqlOperationDuration.observe(
            labels,
            (performance.now() - start) / 1000,
          );
        },
      };
    },
  };
}

/** One client boundary per call, including local calls. Server observers do not duplicate totals. */
export function createBrokerAdapter(options: {
  metrics: Metrics;
  services: readonly string[];
  hasOperation: (name: string) => boolean;
}): ExecutionObserver {
  const services = new Set(options.services);
  const labels = (event: ExecutionStarted) => ({
    source_service: services.has(event.service ?? "") ? event.service! : "unknown",
    target_service: services.has(event.targetService ?? "") ? event.targetService! : "unknown",
  });
  return {
    onStart(event) {
      if (event.boundary === "broker.client") {
        options.metrics.brokerActiveRequests.inc(labels(event));
      }
    },
    onComplete(event) {
      if (event.boundary !== "broker.client") {
        return;
      }
      const base = labels(event);
      const operation = options.hasOperation(event.operation) ? event.operation : "unknown";
      const completed = {
        ...base,
        operation,
        outcome: executionOutcome(event),
      };
      options.metrics.brokerActiveRequests.dec(base);
      options.metrics.brokerRequests.inc(completed);
      options.metrics.brokerRequestDuration.observe(
        completed,
        Math.max(0, event.finishedAt - event.startedAt) / 1000,
      );
    },
  };
}

export function createExecutionLogger(logger: Pick<Logger, "info" | "warn">): ExecutionObserver {
  return {
    onComplete(event) {
      const system = event.outcome === "error" && event.errorClassification?.kind !== "expected";
      logger[system ? "warn" : "info"](
        {
          operation: event.operation,
          result_code:
            event.outcome === "success"
              ? "OK"
              : (event.errorClassification?.code ?? "INTERNAL_ERROR"),
          outcome: executionOutcome(event),
          duration_ms: Math.max(0, event.finishedAt - event.startedAt),
        },
        "Runtime operation completed",
      );
    },
  };
}

/**
 * Logs the original exception of every failed execution boundary (broker, kernel, provider,
 * workflow, step attempt). Sentry deduplicates issues; logs keep each attempt with its stack.
 */
export function createExecutionErrorLogger(
  logger: EventLogger,
): NonNullable<ExecutionObserverOptions["reportError"]> {
  return (error, event) => {
    const failure = event.errorClassification ?? classifyExecutionError(error);
    const step = ["step", "transactional-step"].includes(event.boundary);
    logger[failure.kind === "system" && !step ? "error" : "warn"](
      {
        operation: event.operation,
        result_code: failure.code,
        outcome: failure.kind === "expected" ? "business_error" : "system_error",
        phase: event.phase ?? event.boundary,
        provider: event.dependency,
        attempt: event.attempt,
        duration_ms: Math.max(0, event.finishedAt - event.startedAt),
        ...(event.correlationId ? { request_id: event.correlationId } : {}),
        error,
      },
      step ? "Step attempt failed" : "Operation failed",
    );
  };
}

/** Runs every reporter; one failing reporter cannot hide the error from the others. */
export function combineErrorReporters(
  ...reporters: ReadonlyArray<ExecutionObserverOptions["reportError"] | undefined>
): ExecutionObserverOptions["reportError"] {
  const active = reporters.filter((reporter): reporter is NonNullable<typeof reporter> =>
    Boolean(reporter),
  );
  if (!active.length) {
    return undefined;
  }
  return (error, event) => {
    for (const report of active) {
      try {
        void Promise.resolve(report(error, event)).catch(() => {});
      } catch {
        /* Reporting cannot change execution. */
      }
    }
  };
}
