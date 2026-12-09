import type * as Sentry from "@sentry/nextjs";
import {
  createSentryPolicy,
  isExpectedError,
  safeCorrelation,
} from "../../../packages/observability/src/sentry-policy";
import type { AdminSentryConfig } from "../runtime-config/types";

type SDK = typeof Sentry;
let active: SDK | undefined;
let initializing: Promise<void> | undefined;
export function initializeAdminSentry(
  config: AdminSentryConfig | undefined,
  runtime: "browser" | "node",
  graphqlEndpoint: string,
): Promise<void> {
  if (!config) {
    return Promise.resolve();
  }
  if (initializing) {
    return initializing;
  }
  initializing = import("@sentry/nextjs")
    .then((sdk) => {
      const { detail, captureExpectedErrors, ...options } = config;
      sdk.init({
        ...options,
        tracePropagationTargets: [/^\//, graphqlEndpoint],
        sendDefaultPii: false,
        sendClientReports: false,
        maxBreadcrumbs: 0,
        replaysSessionSampleRate: 0,
        replaysOnErrorSampleRate: 0,
        enableLogs: false,
        transportOptions: { bufferSize: 30 },
        ...createSentryPolicy(
          { ...options, runtime, service: "admin", detail, captureExpectedErrors },
          config.sampleRate > 0,
        ),
      });
      active = sdk;
    })
    .catch(() => {
      // Configuration was validated before this boundary; SDK faults cannot break rendering.
      active = undefined;
      console.warn("Telemetry initialization failed");
    });
  return initializing;
}
export function captureAdminError(error: unknown, operation = "unknown") {
  if (!active || isExpectedError(error)) {
    return;
  }
  try {
    active.captureException(error, { tags: { operation } });
  } catch {
    /* Fail-open. */
  }
}
export const onRequestError: typeof Sentry.captureRequestError = (...args) => {
  if (!active) {
    return;
  }
  try {
    const sdk = active;
    return sdk.withScope((scope) => {
      const headers = args[1].headers;
      scope.setContext("correlation", safeCorrelation({ request_id: headers["x-request-id"] }));
      return sdk.captureRequestError(...args);
    });
  } catch {
    /* Fail-open. */
  }
};
export const onRouterTransitionStart: typeof Sentry.captureRouterTransitionStart = (...args) => {
  if (!active) {
    return;
  }
  try {
    return active.captureRouterTransitionStart(...args);
  } catch {
    /* Fail-open. */
  }
};
