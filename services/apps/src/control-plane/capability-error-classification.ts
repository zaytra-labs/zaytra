import { AppsCapabilityErrorCodes, type CapabilityFailureDetails } from "@zaytra/broker-contracts";
import { AuthorizationError, KernelError } from "@zaytra/service-runtime";
import { AppOutboundAuthorizationError } from "../runtime/AppOutboundAuthorizationError.js";
import { findAppHttpHostError } from "../http-ingress/AppHttpHostError.js";
import { AppRuntimeInvocationError } from "../runtime/AppRuntimeInvocationError.js";
import type { ResolvedCapabilityRoute } from "./types.js";

function hasAuthorizationError(error: unknown, depth = 0): boolean {
  if (depth > 8 || !error || typeof error !== "object") {
    return false;
  }
  if (error instanceof AuthorizationError || error instanceof AppOutboundAuthorizationError) {
    return true;
  }
  return hasAuthorizationError((error as { cause?: unknown }).cause, depth + 1);
}

/**
 * Failure of a capability call as a broker-safe KernelError. Only the code, retryability and
 * effect leave Apps: App messages and causes may contain provider data.
 */
export function capabilityFailure(
  code: string,
  details: CapabilityFailureDetails,
  retryable: boolean,
  cause?: unknown,
): KernelError {
  return new KernelError("App capability invocation failed", code, details, {
    retryable,
    ...(cause === undefined ? {} : { cause }),
  });
}

/**
 * A capability without the `structured` mode gets the App error unchanged. The broker carries only
 * domain errors to another process, so an error that declares a code and details becomes one:
 * otherwise its owner could not tell a wrong configuration from an unknown outcome.
 */
export function passthroughAppFailure(error: unknown): unknown {
  if (!(error instanceof Error) || error instanceof KernelError || hasAuthorizationError(error)) {
    return error;
  }
  const { code, details, retryable } = error as Error & Record<string, unknown>;
  if (typeof code !== "string" || !APP_ERROR_CODE.test(code)) {
    return error;
  }
  if (!details || typeof details !== "object" || Array.isArray(details)) {
    return error;
  }
  return new KernelError(error.message, code, details, {
    retryable: retryable === true,
    cause: error,
  });
}

const APP_ERROR_CODE = /^[A-Z][A-Z0-9_]{2,127}$/;

/**
 * Normalizes an error thrown while an App handled an operation of a capability whose contract
 * declares `failures: "structured"`. A structured App error keeps its declared code; anything else
 * is an implementation exception with an unknown effect, because the handler may already have
 * reached the provider.
 */
export function structuredAppFailure(
  error: unknown,
  route: Pick<ResolvedCapabilityRoute, "installationId">,
): unknown {
  if (hasAuthorizationError(error)) {
    return error;
  }
  const hostError = findAppHttpHostError(error);
  if (hostError) {
    return capabilityFailure(
      hostError.code,
      { source: "PLATFORM", effect: "NOT_APPLIED", installationId: route.installationId },
      hostError.retryable,
      hostError,
    );
  }
  if (error instanceof AppRuntimeInvocationError) {
    return capabilityFailure(
      error.code === "APP_RUNTIME_UNAVAILABLE"
        ? AppsCapabilityErrorCodes.runtimeUnavailable
        : AppsCapabilityErrorCodes.routeUnavailable,
      { source: "PLATFORM", effect: "NOT_APPLIED", installationId: route.installationId },
      true,
      error,
    );
  }
  const record = error && typeof error === "object" ? (error as Record<string, unknown>) : {};
  if (typeof record.code === "string" && APP_ERROR_CODE.test(record.code)) {
    return capabilityFailure(
      record.code,
      {
        source: "APP",
        effect: record.effect === "NOT_APPLIED" ? "NOT_APPLIED" : "UNKNOWN",
        installationId: route.installationId,
      },
      record.retryable === true,
      error,
    );
  }
  return capabilityFailure(
    AppsCapabilityErrorCodes.implementationException,
    { source: "PLATFORM", effect: "UNKNOWN", installationId: route.installationId },
    false,
    error,
  );
}
