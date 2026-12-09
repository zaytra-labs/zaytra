export const RATE_LIMIT_UNAVAILABLE = "RATE_LIMIT_UNAVAILABLE";

/** The counter store could not answer; the request must be refused, not admitted. */
export class RateLimitUnavailableError extends Error {
  readonly code = RATE_LIMIT_UNAVAILABLE;

  constructor(options?: { cause?: unknown }) {
    super(RATE_LIMIT_UNAVAILABLE, options);
    this.name = "RateLimitUnavailableError";
  }
}
