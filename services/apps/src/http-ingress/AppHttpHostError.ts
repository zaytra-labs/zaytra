import { AppsCapabilityErrorCodes } from "@zaytra/broker-contracts";

/**
 * A public URL the App asked for cannot be issued. It is raised before the App reaches the
 * provider, so the capability call fails with a platform code and effect NOT_APPLIED instead of
 * an implementation exception with an unknown effect.
 */
export class AppHttpHostError extends Error {
  readonly effect = "NOT_APPLIED" as const;
  readonly retryable: boolean;

  constructor(
    readonly code:
      | typeof AppsCapabilityErrorCodes.httpLeaseUnavailable
      | typeof AppsCapabilityErrorCodes.httpSurfaceNotActive,
  ) {
    super(code);
    this.name = "AppHttpHostError";
    // A surface that is not serving may come back; a lease beyond the ceiling never will.
    this.retryable = code === AppsCapabilityErrorCodes.httpSurfaceNotActive;
  }
}

/** Finds a host HTTP error the App may have wrapped in its own error. */
export function findAppHttpHostError(error: unknown, depth = 0): AppHttpHostError | null {
  if (error instanceof AppHttpHostError) {
    return error;
  }
  if (depth > 8 || !error || typeof error !== "object") {
    return null;
  }
  return findAppHttpHostError((error as { cause?: unknown }).cause, depth + 1);
}
