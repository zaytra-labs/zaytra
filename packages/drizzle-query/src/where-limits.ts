import { WhereLimitExceededError } from "./errors.js";
import { checkWhereLimits, formatWhereLimitViolation, type WhereLimits } from "./limits/index.js";

/**
 * Throws `WhereLimitExceededError` on the first violation of user `where` limits.
 * Lives outside `limits` so that the limits module stays free of runtime imports for Admin.
 */
export function assertWhereLimits(where: unknown, limits: Partial<WhereLimits> = {}): void {
  const violation = checkWhereLimits(where, limits);
  if (violation) {
    throw new WhereLimitExceededError(
      formatWhereLimitViolation(violation),
      violation.limit,
      violation.max,
      violation.actual,
      violation.path,
    );
  }
}
