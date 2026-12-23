/** Shared by Node, Edge and browser. This module has no runtime SDK/Node dependencies. */
import type { ErrorEvent, EventHint, NodeOptions } from "@sentry/node";
type TransactionEvent = Parameters<NonNullable<NodeOptions["beforeSendTransaction"]>>[0];
type SpanJSON = Parameters<NonNullable<NodeOptions["beforeSendSpan"]>>[0];

export const expectedErrorCodes: ReadonlySet<string> = new Set([
  "BAD_USER_INPUT",
  "BAD_REQUEST",
  "GRAPHQL_PARSE_FAILED",
  "GRAPHQL_VALIDATION_FAILED",
  "UNAUTHENTICATED",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "NOT_FOUND",
  "VALIDATION_ERROR",
  "RATE_LIMITED",
  "RATE_LIMIT_EXCEEDED",
  "TOO_MANY_REQUESTS",
]);
export function originalError(error: unknown): unknown {
  const visited = new Set<unknown>();
  while (error && typeof error === "object" && !visited.has(error)) {
    visited.add(error);
    const original = (error as { originalError?: unknown }).originalError;
    if (!original) {
      break;
    }
    error = original;
  }
  return error;
}
export function isExpectedError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const value = error as {
    name?: unknown;
    code?: unknown;
    extensions?: { code?: unknown };
    statusCode?: unknown;
    status?: unknown;
  };
  if (["ValidationError", "AuthorizationError", "ZodError"].includes(String(value.name))) {
    return true;
  }
  if (expectedErrorCodes.has(String(value.extensions?.code ?? value.code ?? ""))) {
    return true;
  }
  if ([400, 401, 403, 404, 422, 429].includes(Number(value.statusCode ?? value.status))) {
    return true;
  }
  const original = originalError(error);
  return original !== error && isExpectedError(original);
}
export interface SentryIdentity {
  environment: string;
  release: string;
  runtime: string;
  service: string;
  /** `diagnostic` keeps exception messages, file names and functions. Never in production. */
  detail?: "redacted" | "diagnostic";
  /** Report expected (4xx/validation/auth) errors as warnings instead of dropping them. */
  captureExpectedErrors?: boolean;
}
/** Shared by diagnostic logs and Sentry, including errors raised before routing. */
export function maskCredentialText(text: string): string {
  return text
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 [REDACTED]")
    .replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s:/@]+:[^\s/@]+@/gi, "$1[REDACTED]@")
    .replace(
      /((?:\/|%2f)reset-password(?:\/|%2f))(?:[a-z0-9_.~-]|%(?!3f|26|23)[0-9a-f]{2})+/gi,
      "$1[REDACTED]",
    )
    .replace(
      /(^|[^a-z0-9_]|%(?:3f|26|3b|20|22|27|23))((?:(?:current|new)[_-]?)?password|passwd|secret|(?:client|code)[_-]?secret|(?:access|refresh|id|session)[_-]?token(?:[-_]?hint)?|token|ticket|otp|csrf(?:[-_]?token)?|code(?:[-_]?verifier)?|api[-_]?key|access[-_]?key)(=|%3d)(?:(?!%(?:26|23|3b|22|27))[^\s&#"',;])+/gi,
      "$1$2$3[REDACTED]",
    );
}
const tagKeys = new Set(["service", "runtime", "operation", "error_code", "provider"]);
const diagnosticTagKeys = new Set([...tagKeys, "e2e_test"]);
const token = /^[A-Za-z0-9_.-]{1,128}$/;
const hex = /^[a-f0-9]{16,32}$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function isSafeCorrelationId(value: unknown): value is string {
  return typeof value === "string" && (hex.test(value) || uuid.test(value));
}
export function classifyExecutionError(error: unknown): {
  kind: "expected" | "system";
  code: string;
} {
  if (!isExpectedError(error)) {
    return { kind: "system", code: "INTERNAL_ERROR" };
  }
  const value = originalError(error) as
    { code?: unknown; extensions?: { code?: unknown } } | undefined;
  const code = String(value?.extensions?.code ?? value?.code ?? "");
  return { kind: "expected", code: expectedErrorCodes.has(code) ? code : "EXPECTED_ERROR" };
}
export function safeCorrelation(input: Record<string, unknown> = {}) {
  const result: Record<string, string> = {};
  for (const key of [
    "request_id",
    "trace_id",
    "span_id",
    "workflow_id",
    "event_id",
    "diagnostic_id",
  ]) {
    const value = input[key];
    if (isSafeCorrelationId(value)) {
      result[key] = value;
    }
  }
  return result;
}
export function scrubSpan(span: SpanJSON): SpanJSON {
  return {
    trace_id: span.trace_id,
    span_id: span.span_id,
    parent_span_id: span.parent_span_id,
    start_timestamp: span.start_timestamp,
    timestamp: span.timestamp,
    op: "application",
    description: "application",
    status: span.status,
    data: {},
  };
}
export function createSentryPolicy(
  identity: SentryIdentity,
  errorsEnabled: boolean,
  operations: ReadonlySet<string> = new Set(["graphql.transport", "react.render", "application"]),
) {
  const captured = new WeakSet<object>();
  const diagnostic = identity.detail === "diagnostic";
  function base(event: ErrorEvent | TransactionEvent) {
    const tags: Record<string, string> = {
      environment: identity.environment,
      release: identity.release,
      runtime: identity.runtime,
      service: identity.service,
    };
    for (const [key, value] of Object.entries(event.tags ?? {})) {
      if (diagnostic && key === "e2e_test" && typeof value === "string") {
        tags[key] = value.slice(0, 200);
        continue;
      }
      if (
        (diagnostic ? diagnosticTagKeys : tagKeys).has(key) &&
        typeof value === "string" &&
        token.test(value) &&
        (key !== "operation" || operations.has(value))
      ) {
        tags[key] = value;
      }
    }
    const trace = event.contexts?.trace;
    const route = event.contexts?.nextjs?.router_path;
    return {
      event_id: event.event_id,
      timestamp: event.timestamp,
      platform: event.platform,
      environment: identity.environment,
      release: identity.release,
      tags,
      contexts: {
        ...(trace && typeof trace.trace_id === "string" && hex.test(trace.trace_id)
          ? {
              trace: {
                trace_id: trace.trace_id,
                span_id: trace.span_id,
                parent_span_id: trace.parent_span_id,
                op: "application",
              },
            }
          : {}),
        correlation: safeCorrelation(event.contexts?.correlation),
        ...(typeof route === "string" &&
        route.length <= 256 &&
        /^\/[A-Za-z0-9_/[\]().-]*$/.test(route)
          ? { route: { template: route } }
          : {}),
      },
    };
  }
  return {
    beforeSend(event: ErrorEvent, hint: EventHint): ErrorEvent | null {
      hint.attachments = [];
      const expected = isExpectedError(hint.originalException);
      if (!errorsEnabled || (expected && !identity.captureExpectedErrors)) {
        return null;
      }
      const error = originalError(hint.originalException);
      if (error && typeof error === "object") {
        if (captured.has(error)) {
          return null;
        }
        captured.add(error);
      }
      return {
        ...base(event),
        type: undefined,
        level: expected ? "warning" : "error",
        ...(diagnostic && event.fingerprint
          ? { fingerprint: event.fingerprint.map(maskCredentialText) }
          : {}),
        exception: {
          values: (event.exception?.values ?? [{}]).map((exception) => ({
            type: diagnostic ? (exception.type ?? "Error") : "SystemError",
            value: diagnostic
              ? maskCredentialText(exception.value ?? "").slice(0, 2048)
              : "Unexpected application error",
            stacktrace: exception.stacktrace
              ? {
                  frames: exception.stacktrace.frames?.map((frame) =>
                    diagnostic
                      ? {
                          filename: frame.filename,
                          abs_path: frame.abs_path,
                          module: frame.module,
                          function: frame.function,
                          lineno: frame.lineno,
                          colno: frame.colno,
                          in_app: frame.in_app,
                        }
                      : {
                          filename: frame.in_app ? "application" : "dependency",
                          lineno: frame.lineno,
                          colno: frame.colno,
                          in_app: frame.in_app,
                        },
                  ),
                }
              : undefined,
            mechanism: { type: "generic", handled: exception.mechanism?.handled ?? true },
          })),
        },
      };
    },
    beforeSendTransaction(event: TransactionEvent, hint?: EventHint): TransactionEvent {
      if (hint) {
        hint.attachments = [];
      }
      return {
        ...base(event),
        type: "transaction",
        transaction: operations.has(event.transaction ?? "") ? event.transaction : "application",
        start_timestamp: event.start_timestamp,
        timestamp: event.timestamp,
        spans: event.spans?.map((span) => ({
          ...scrubSpan(span),
          description: operations.has(span.description ?? "") ? span.description : "application",
        })),
      };
    },
    beforeSendSpan: (span: SpanJSON): SpanJSON => ({
      ...scrubSpan(span),
      description: operations.has(span.description ?? "") ? span.description : "application",
    }),
  };
}

export function validSentryDsn(value: string | undefined): boolean {
  try {
    const url = new URL(value ?? "");
    return (
      /^https?:$/.test(url.protocol) &&
      Boolean(url.username) &&
      !url.password &&
      /\/\d+$/.test(url.pathname) &&
      !url.search &&
      !url.hash
    );
  } catch {
    return false;
  }
}
