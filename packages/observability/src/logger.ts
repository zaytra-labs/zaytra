import pino, { type Logger, type DestinationStream, type LoggerOptions } from "pino";
import { currentExecution } from "@zaytra/workflow-runtime";
import { safeCorrelation, classifyExecutionError } from "./sentry-policy.js";
import { observabilityContext, executionCorrelation } from "./context.js";
import { diagnosticLogFields, diagnosticMessage, type ObservabilityDetail } from "./diagnostics.js";

export interface ZaytraLoggerOptions {
  environment: string;
  service: string;
  runtime: string;
  version: string;
  level?: string;
  /** `diagnostic` keeps messages, fields and full errors; set explicitly, never in production. */
  detail?: ObservabilityDetail;
  context?: () => Readonly<Record<string, unknown>>;
  destination?: DestinationStream;
}
const descriptors = new Set([
  "context",
  "operation",
  "result_code",
  "workflow_name",
  "step",
  "outcome",
  "phase",
  "status",
  "provider",
  "method",
  "path",
]);
const numbers = new Set(["duration_ms", "attempt", "status_code"]);
/** Route templates are static server declarations (`/subgraphs/:appCode/graphql`). */
const route = /^\/[A-Za-z0-9_/:.*-]{0,255}$/;
const messages = new Set([
  "HTTP request completed",
  "Broker operation completed",
  "Runtime operation completed",
  "Operation failed",
  "Runtime event",
  "Telemetry export failed",
  "Closing database connection pool...",
  "Database connection pool closed",
  "Executing transaction script",
  "Transaction script completed",
  "Transaction script failed",
  "Starting application...",
  "Loading configuration...",
  "Initializing modules...",
  "Connecting to database...",
  "Database connected",
  "Starting HTTP server...",
  "Application started on port 3000",
  "Server started",
  "Server stopped",
  "Workflow started",
  "Workflow completed",
  "Workflow failed",
  "HTTP handler failed",
  "GraphQL operation failed",
  "Step attempt failed",
  "Observability configured",
  "Uncaught exception",
  "Unhandled promise rejection",
  "Provider request failed",
  "Broker request failed",
  "Admin context resolution failed",
]);
export function safeLogFields(value: unknown): Record<string, unknown> {
  try {
    if (!value || typeof value !== "object") {
      return {};
    }
    const fields: Record<string, unknown> = {
      ...safeCorrelation(value as Record<string, unknown>),
    };
    for (const [key, entry] of Object.entries(value)) {
      if (key === "error" || key === "err") {
        fields.error = normalizeError(entry);
      } else if (key === "service" && entry === currentExecution()?.service) {
        fields.service = entry;
      } else if (
        descriptors.has(key) &&
        typeof entry === "string" &&
        /^[A-Za-z_][A-Za-z0-9_.-]{0,127}$/.test(entry)
      ) {
        fields[key] = entry;
      } else if (key === "route" && typeof entry === "string" && route.test(entry)) {
        fields.route = entry;
      } else if (numbers.has(key) && typeof entry === "number" && Number.isFinite(entry)) {
        fields[key] = entry;
      }
    }
    return fields;
  } catch {
    return {};
  }
}
/** Free text cannot reliably distinguish an address, SQL or credential from a diagnostic. */
export function sanitizeLogMessage(value: unknown): string {
  return typeof value === "string" && messages.has(value) ? value : "Runtime event";
}
export function createJsonLogger(options: ZaytraLoggerOptions): Logger {
  const diagnostic = options.detail === "diagnostic";
  const project = diagnostic ? diagnosticLogFields : safeLogFields;
  const config: LoggerOptions = {
    level: options.level ?? "info",
    base: {
      environment: options.environment,
      service: options.service,
      runtime: options.runtime,
      version: options.version,
    },
    messageKey: "message",
    timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
    // The single projection point: logMethod passes raw fields and mixin output merges in here.
    formatters: { level: (level) => ({ level }), log: project },
    mixin: () => {
      const execution = currentExecution();
      const { traceparent: _traceparent, ...context } = {
        ...observabilityContext(),
        ...options.context?.(),
      } as Record<string, unknown>;
      return project({
        ...context,
        ...executionCorrelation(),
        ...(execution
          ? {
              service: execution.service,
              operation: execution.operation,
              workflow_name: execution.workflow,
              step: ["step", "transactional-step"].includes(execution.boundary)
                ? execution.operation
                : undefined,
              attempt: execution.attempt,
              result_code: "IN_PROGRESS",
            }
          : {}),
      });
    },
    hooks: {
      logMethod(args, method) {
        try {
          const first = args[0] as unknown;
          const context = first && typeof first === "object" ? first : {};
          const fields = first instanceof Error ? { error: first } : context;
          const text = typeof first === "string" ? first : args[1];
          const message = diagnostic
            ? (diagnosticMessage(text) ??
              (first instanceof Error ? diagnosticMessage(first) : undefined) ??
              "Runtime event")
            : sanitizeLogMessage(text);
          method.call(this, fields, message);
        } catch {
          /* A logging sink cannot change application results. */
        }
      },
    },
  };
  return options.destination ? pino(config, options.destination) : pino(config);
}
export function normalizeError(value: unknown): Record<string, unknown> {
  const types = new Set(["Error", "TypeError", "RangeError", "SyntaxError", "AggregateError"]);
  // Original messages and causes can contain inputs, SQL or credentials. Keep only code locations.
  const stack =
    value instanceof Error
      ? value.stack
          ?.split("\n")
          .slice(1, 13)
          .map((frame) => {
            const location = frame.match(/([A-Za-z0-9_.-]+\.[cm]?[jt]s):([0-9]+):([0-9]+)/);
            return location ? `at ${location[1]}:${location[2]}:${location[3]}` : "at [internal]";
          })
          .join("\n")
      : undefined;
  return {
    type: value instanceof Error && types.has(value.name) ? value.name : "Error",
    message: "Operation failed",
    code: classifyExecutionError(value).code,
    ...(stack ? { stack } : {}),
  };
}
const stackFrame = /\n\s+at /;
/**
 * Implements the Nest logger contract used by existing service Logger instances.
 *
 * Nest appends the logger context as the last string argument. Supported call shapes:
 * `log(message)`, `error(message, stack)`, `error(error)`, `error({ ...fields }, message)` and
 * `error(message, { ...fields })`.
 */
export function createNestJsonLogger(logger: Logger) {
  const write = (
    level: "info" | "warn" | "error" | "debug" | "trace" | "fatal",
    message: unknown,
    args: unknown[],
  ) => {
    const rest = [...args];
    const context =
      rest.length && typeof rest.at(-1) === "string" && !stackFrame.test(rest.at(-1) as string)
        ? (rest.pop() as string)
        : undefined;
    const fields: Record<string, unknown> = {};
    let text: string | undefined = typeof message === "string" ? message : undefined;
    let stack: string | undefined;
    let error: unknown = message instanceof Error ? message : undefined;
    if (message && typeof message === "object" && !(message instanceof Error)) {
      Object.assign(fields, message);
    }
    for (const arg of rest) {
      if (arg instanceof Error) {
        error ??= arg;
      } else if (typeof arg === "string") {
        if (stackFrame.test(arg)) {
          stack = arg;
        } else {
          text ??= arg;
        }
      } else if (arg && typeof arg === "object") {
        Object.assign(fields, arg);
      }
    }
    if (!error && fields.err !== undefined) {
      error = fields.err;
    }
    if (!error && fields.error !== undefined) {
      error = fields.error;
    }
    delete fields.err;
    if (!error && stack) {
      error = new Error(text ?? "Logged stack");
      (error as Error).stack = stack;
    }
    logger[level](
      { ...fields, ...(context ? { context } : {}), ...(error !== undefined ? { error } : {}) },
      text ?? (message instanceof Error ? message.message : undefined),
    );
  };
  return {
    log: (message: unknown, ...args: unknown[]) => write("info", message, args),
    warn: (message: unknown, ...args: unknown[]) => write("warn", message, args),
    error: (message: unknown, ...args: unknown[]) => write("error", message, args),
    debug: (message: unknown, ...args: unknown[]) => write("debug", message, args),
    verbose: (message: unknown, ...args: unknown[]) => write("trace", message, args),
    fatal: (message: unknown, ...args: unknown[]) => write("fatal", message, args),
  };
}
