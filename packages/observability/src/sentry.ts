import type { NodeOptions, Span } from "@sentry/node";
import { observeProcessErrors } from "./process-errors.js";
import { currentExecution, type ExecutionObserverOptions } from "@zaytra/workflow-runtime";
import {
  observabilityContext,
  executionCorrelation,
  type ObservabilityContext,
} from "./context.js";
import {
  createSentryPolicy,
  isExpectedError,
  originalError,
  safeCorrelation,
  validSentryDsn,
  type SentryIdentity,
} from "./sentry-policy.js";

export interface BackendSentryOptions extends SentryIdentity {
  dsn: string;
  sampleRate: number;
  tracesSampleRate: number;
  shutdownTimeoutMs: number;
  transport?: NodeOptions["transport"];
  isWorkflowActive?: () => boolean;
  context?: () => Readonly<ObservabilityContext>;
  diagnose?: () => void;
}
export async function initializeBackendSentry(options: BackendSentryOptions) {
  if (!options.environment?.trim()) {
    throw new Error("Invalid Sentry environment: required");
  }
  if (!options.release?.trim()) {
    throw new Error("Invalid Sentry release: required");
  }
  if (!validSentryDsn(options.dsn)) {
    throw new Error("Invalid Sentry DSN format");
  }
  if (
    !Number.isInteger(options.shutdownTimeoutMs) ||
    options.shutdownTimeoutMs < 1 ||
    options.shutdownTimeoutMs > 10000
  ) {
    throw new Error("Invalid Sentry shutdownTimeoutMs: expected integer in [1, 10000]");
  }
  if (!Number.isFinite(options.sampleRate) || options.sampleRate < 0 || options.sampleRate > 1) {
    throw new Error("Invalid Sentry sampleRate: expected number in [0, 1]");
  }
  if (
    !Number.isFinite(options.tracesSampleRate) ||
    options.tracesSampleRate < 0 ||
    options.tracesSampleRate > 1
  ) {
    throw new Error("Invalid Sentry tracesSampleRate: expected number in [0, 1]");
  }
  try {
    return await startBackendSentry(options);
  } catch {
    try {
      options.diagnose?.();
    } catch {
      /* SDK startup failure is isolated. */
    }
    return {
      capture(
        _error: unknown,
        _service: string,
        _operation?: string,
        _context?: Readonly<ObservabilityContext>,
      ) {},
      span(_operation: string, _startedAt?: number, correlation?: Readonly<ObservabilityContext>) {
        return Object.assign((_finishedAt?: number) => {}, {
          context: correlation ?? observabilityContext(),
        });
      },
      context: observabilityContext,
      execution(_service: string): ExecutionObserverOptions {
        return {};
      },
      async dispose() {},
    };
  }
}

async function startBackendSentry(options: BackendSentryOptions) {
  const operations = new Set(["unknown", "process.uncaught"]);
  const operationName = (name: string) => {
    if (!/^[A-Za-z0-9_.-]{1,128}$/.test(name)) {
      return "unknown";
    }
    if (operations.size < 2000) {
      operations.add(name);
    }
    return operations.has(name) ? name : "unknown";
  };
  const Sentry = await import("@sentry/node");
  const client = Sentry.init({
    dsn: options.dsn,
    environment: options.environment,
    release: options.release,
    sampleRate: options.sampleRate,
    tracesSampleRate: options.tracesSampleRate,
    sendDefaultPii: false,
    sendClientReports: false,
    enableLogs: false,
    maxBreadcrumbs: 0,
    defaultIntegrations: false,
    integrations: [],
    transport: (transportOptions) => {
      const transport = (options.transport ?? Sentry.makeNodeTransport)(transportOptions);
      let lastDiagnostic = 0;
      const diagnose = () => {
        if (Date.now() - lastDiagnostic < 60000) {
          return;
        }
        lastDiagnostic = Date.now();
        try {
          options.diagnose?.();
        } catch {
          /* Local diagnostics are fail-open too. */
        }
      };
      return {
        send(envelope) {
          try {
            return Promise.resolve(transport.send(envelope)).then(
              (response) => {
                if (response.statusCode && response.statusCode >= 400) {
                  diagnose();
                }
                return response;
              },
              () => {
                diagnose();
                return {};
              },
            );
          } catch {
            diagnose();
            return Promise.resolve({});
          }
        },
        flush(timeout) {
          return transport.flush(timeout);
        },
      };
    },
    transportOptions: { bufferSize: 30 },
    ...createSentryPolicy(options, options.sampleRate > 0, operations),
  });
  if (!client) {
    throw new Error("Sentry initialization failed");
  }
  let disposed = false;
  const openSpans = new Set<(finishedAt?: number) => void>();
  const captured = new WeakSet<object>();
  const errorOwners = new WeakSet<object>();
  const spans = new WeakMap<object, Span>();
  const capture = (
    error: unknown,
    service: string,
    operation = "unknown",
    correlation?: Readonly<ObservabilityContext>,
  ) => {
    try {
      if (disposed || options.sampleRate === 0) {
        return;
      }
      if (isExpectedError(error) && !options.captureExpectedErrors) {
        return;
      }
      const original = originalError(error);
      if (original && typeof original === "object") {
        if (captured.has(original)) {
          return;
        }
        captured.add(original);
      }
      const execution = currentExecution();
      const activeSpan = execution ? spans.get(execution.execution) : undefined;
      Sentry.withActiveSpan(activeSpan ?? null, () =>
        Sentry.withScope((scope) => {
          scope.setTags({ service, runtime: options.runtime, operation: operationName(operation) });
          const test = (correlation ?? options.context?.() ?? observabilityContext()).e2e_test;
          if (options.detail === "diagnostic" && test) {
            scope.setTag("e2e_test", test);
          }
          scope.setContext(
            "correlation",
            safeCorrelation({
              ...(correlation ?? options.context?.() ?? observabilityContext()),
              ...executionCorrelation(),
            }),
          );
          Sentry.captureException(original);
        }),
      );
    } catch {
      /* Export failure must not change application errors. */
    }
  };
  const span = (
    operation: string,
    startedAt?: number,
    correlation?: Readonly<ObservabilityContext>,
    parent?: Span,
  ) => {
    const context = {
      ...(correlation ?? options.context?.() ?? observabilityContext()),
      ...executionCorrelation(),
    };
    if (disposed || options.tracesSampleRate === 0 || openSpans.size >= 4096) {
      return Object.assign(() => {}, { context, sdkSpan: undefined });
    }
    try {
      const create = () =>
        Sentry.withScope((scope) => {
          scope.setContext("correlation", safeCorrelation(context));
          return Sentry.startInactiveSpan({
            name: operationName(operation),
            op: "application",
            parentSpan: parent,
            startTime: startedAt === undefined ? undefined : startedAt / 1000,
          });
        });
      const parts = context.traceparent?.split("-");
      const current =
        parent || !parts
          ? create()
          : Sentry.continueTrace(
              {
                sentryTrace: `${parts[1]}-${parts[2]}-${parseInt(parts[3]!, 16) & 1 ? "1" : "0"}`,
                baggage: undefined,
              },
              create,
            );
      const traceparent = `00-${Sentry.spanToTraceHeader(current).replace(/-([01])$/, (_, sampled) => (sampled === "1" ? "-01" : "-00"))}`;
      const ids = current.spanContext();
      let finished = false;
      const finish = (finishedAt?: number) => {
        if (finished) {
          return;
        }
        finished = true;
        openSpans.delete(finish);
        try {
          current.end(finishedAt === undefined ? undefined : finishedAt / 1000);
        } catch {
          /* Fail-open. */
        }
      };
      openSpans.add(finish);
      return Object.assign(finish, {
        context: { ...context, traceparent, trace_id: ids.traceId, span_id: ids.spanId },
        sdkSpan: current,
      });
    } catch {
      return Object.assign(() => {}, { context, sdkSpan: undefined });
    }
  };
  const disposeProcessErrors = observeProcessErrors((error, operation) =>
    capture(error, options.service, operation),
  );
  return {
    capture,
    span,
    context(): Readonly<ObservabilityContext> {
      const execution = currentExecution();
      const active = execution ? spans.get(execution.execution) : undefined;
      const context = observabilityContext();
      if (!active) {
        return context;
      }
      const ids = active.spanContext();
      return {
        ...context,
        trace_id: ids.traceId,
        span_id: ids.spanId,
        traceparent: `00-${ids.traceId}-${ids.spanId}-${ids.traceFlags & 1 ? "01" : "00"}`,
      };
    },
    execution(service: string): ExecutionObserverOptions {
      const ending = new WeakMap<object, ReturnType<typeof span>>();
      return {
        observers: [
          {
            onStart(event) {
              if (!["step", "transactional-step"].includes(event.boundary)) {
                errorOwners.add(event.execution);
              }
              if (
                event.phase === "durable" &&
                ["workflow", "step", "transactional-step"].includes(event.boundary)
              ) {
                return;
              }
              const current = span(
                event.operation,
                event.startedAt,
                undefined,
                event.parentExecution ? spans.get(event.parentExecution) : undefined,
              );
              ending.set(event.execution, current);
              if (current.sdkSpan) {
                spans.set(event.execution, current.sdkSpan);
              }
            },
            onComplete(event) {
              ending.get(event.execution)?.(event.finishedAt);
              ending.delete(event.execution);
              spans.delete(event.execution);
              errorOwners.delete(event.execution);
            },
          },
        ],
        reportError(error, event) {
          // Step attempts can recover; the outer workflow body owns exhausted failures.
          if (["step", "transactional-step"].includes(event.boundary)) {
            return;
          }
          // The official DBOS adapter observes the body. It has no terminal commit callback.
          if (event.boundary === "workflow" && event.phase !== "body") {
            return;
          }
          if (event.parentExecution && errorOwners.has(event.parentExecution)) {
            return;
          }
          if (event.boundary !== "workflow" && options.isWorkflowActive?.()) {
            return;
          }
          capture(error, event.service ?? service, event.operation, {
            ...(options.context?.() ?? observabilityContext()),
            ...(event.correlationId ? { request_id: event.correlationId } : {}),
          });
        },
      };
    },
    async dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      for (const finish of openSpans) {
        finish();
      }
      disposeProcessErrors();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          Promise.resolve(client.close(options.shutdownTimeoutMs)).catch(() => false),
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, options.shutdownTimeoutMs);
          }),
        ]);
      } finally {
        if (timer) {
          clearTimeout(timer);
        }
      }
    },
  };
}
export type BackendSentry = Awaited<ReturnType<typeof initializeBackendSentry>>;
