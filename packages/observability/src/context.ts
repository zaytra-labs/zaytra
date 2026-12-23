import { AsyncLocalStorage } from "node:async_hooks";
import { currentExecution } from "@zaytra/workflow-runtime";
import { createHash, randomUUID } from "node:crypto";

export interface ObservabilityContext {
  request_id?: string;
  trace_id?: string;
  span_id?: string;
  traceparent?: string;
  workflow_id?: string;
  workflow_name?: string;
  step?: string;
  event_id?: string;
  diagnostic_id?: string;
  /** Name of the e2e test that sent the request; exported only in diagnostic detail. */
  e2e_test?: string;
}
export const E2E_TEST_HEADER = "x-zaytra-e2e-test";
const e2eTest = /^[^\p{Cc}\p{Cf}]{1,256}$/u;
/** The header carries `encodeURIComponent(title)` because test titles are not Latin-1. */
export function safeE2eTest(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 1024) {
    return undefined;
  }
  try {
    const decoded = decodeURIComponent(value);
    return e2eTest.test(decoded) ? decoded : undefined;
  } catch {
    return undefined;
  }
}
const storage = new AsyncLocalStorage<Readonly<ObservabilityContext>>();
import { isSafeCorrelationId } from "./sentry-policy.js";
export function contextFromHeaders(headers: Record<string, unknown>): ObservabilityContext {
  const sentry = headers["sentry-trace"];
  const sentryParent =
    typeof sentry === "string" &&
    /^(?!0{32}-)[a-f0-9]{32}-(?!0{16}(?:-|$))[a-f0-9]{16}(?:-[01])?$/.test(sentry)
      ? `00-${sentry.slice(0, 49)}-${sentry.endsWith("-1") ? "01" : "00"}`
      : undefined;
  const parent = headers.traceparent ?? sentryParent;
  const traceparent =
    typeof parent === "string" &&
    /^00-(?!0{32}-)[a-f0-9]{32}-(?!0{16}-)[a-f0-9]{16}-[a-f0-9]{2}$/.test(parent)
      ? parent
      : undefined;
  const request = headers["x-request-id"];
  const test = safeE2eTest(headers[E2E_TEST_HEADER]);
  return {
    ...(test ? { e2e_test: test } : {}),
    request_id: isSafeCorrelationId(request) ? request : randomUUID(),
    traceparent,
    trace_id: traceparent?.slice(3, 35),
    span_id: traceparent?.slice(36, 52),
  };
}
export function runWithObservabilityContext<T>(context: ObservabilityContext, fn: () => T): T {
  return storage.run(Object.freeze({ ...storage.getStore(), ...context }), fn);
}
export function observabilityContext(): Readonly<ObservabilityContext> {
  return storage.getStore() ?? {};
}

/** Workflow references may embed domain keys; expose only a stable opaque correlation token. */
export function executionCorrelation(): ObservabilityContext {
  const execution = currentExecution();
  const id = execution?.workflowId;
  return {
    ...(id ? { workflow_id: createHash("sha256").update(id).digest("hex").slice(0, 32) } : {}),
    ...(execution?.workflow ? { workflow_name: execution.workflow } : {}),
    ...(execution && ["step", "transactional-step"].includes(execution.boundary)
      ? { step: execution.operation }
      : {}),
  };
}
